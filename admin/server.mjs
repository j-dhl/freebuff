import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID, randomBytes, scryptSync, createHash, timingSafeEqual } from 'node:crypto'

const root=path.dirname(fileURLToPath(import.meta.url))
const env=process.env
const host=env.ADMIN_HOST||'127.0.0.1'
const port=Number(env.ADMIN_PORT||4173)
const secure=env.ADMIN_COOKIE_SECURE==='1'
const dbFile=env.ADMIN_DB_PATH||path.join(root,'data','admin.sqlite')
const cookieName='freebuff_admin_session'
const sessionLife=8*60*60*1000
const equal=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y)}
const digest=x=>createHash('sha256').update(x).digest('hex')
const passwordHash=(x,s)=>scryptSync(x,s,64).toString('hex')
const validString=(x,n=128)=>typeof x==='string'&&x.trim().length>0&&x.trim().length<=n
const validCount=x=>Number.isSafeInteger(x)&&x>=0&&x<=1_000_000_000
function reply(res,status,data,headers={}){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers})
  res.end(JSON.stringify(data))
}
const error=(res,status,msg)=>reply(res,status,{error:msg})
async function json(req){
  const chunks=[];let size=0
  for await(const chunk of req){size+=chunk.length;if(size>32768)throw Object.assign(Error('Body too large'),{status:413});chunks.push(chunk)}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
  catch{throw Object.assign(Error('Invalid JSON'),{status:400})}
}
function database(){
  mkdirSync(path.dirname(dbFile),{recursive:true,mode:0o700})
  const db=new DatabaseSync(dbFile)
  db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;"+
    "CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','viewer')),active INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL);"+
    "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires_at INTEGER NOT NULL);"+
    "CREATE TABLE IF NOT EXISTS providers(id TEXT PRIMARY KEY,name TEXT NOT NULL,base_url TEXT NOT NULL,model TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL);"+
    "CREATE TABLE IF NOT EXISTS usage_events(event_id TEXT PRIMARY KEY,app TEXT NOT NULL,provider TEXT NOT NULL,model TEXT NOT NULL,input_tokens INTEGER NOT NULL,output_tokens INTEGER NOT NULL,cached_input_tokens INTEGER NOT NULL,created_at INTEGER NOT NULL);"+
    "CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,created_at INTEGER NOT NULL);")
  if(!db.prepare('SELECT COUNT(*) n FROM users').get().n){
    const email=env.ADMIN_EMAIL?.toLowerCase().trim(),password=env.ADMIN_PASSWORD
    if(!validString(email,254)||!password||password.length<12)throw Error('ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters) required on first start')
    const salt=randomBytes(16).toString('hex')
    db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?)').run(randomUUID(),email,salt,passwordHash(password,salt),'admin',1,Date.now())
  }
  if(!env.ADMIN_INGEST_KEY||env.ADMIN_INGEST_KEY.length<24)throw Error('ADMIN_INGEST_KEY must be 24+ characters')
  return db
}
function audit(db,actor,action,target){db.prepare('INSERT INTO audit(actor,action,target,created_at) VALUES(?,?,?,?)').run(actor,action,target,Date.now())}
function getUser(db,req){
  const val=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)
  if(!val||!/^[0-9a-f]{64}$/.test(val))return null
  return db.prepare('SELECT u.id,u.email,u.role FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires_at>? AND u.active=1').get(digest(val),Date.now())||null
}
function cookie(value,age){return cookieName+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(secure?'; Secure':'')}
function originOk(req){
  const expected=env.ADMIN_ORIGIN||(secure?'https://':'http://')+req.headers.host
  return !!req.headers.origin&&equal(req.headers.origin,expected)
}
const attempts=new Map()
function rateLimit(req){
  const ip=req.socket.remoteAddress||'',now=Date.now(),v=attempts.get(ip)||{started:now,count:0}
  if(now-v.started>60000){v.started=now;v.count=0}
  v.count++;attempts.set(ip,v);return v.count>10
}

/**
 * A model probe uses an explicitly approved HTTPS origin and a server-only key.
 * It does not connect to Freebuff's private hosted backend.
 * ADMIN_PROVIDER_ALLOWED_ORIGINS is a comma-separated list of allowed origins.
 * ADMIN_PROVIDER_KEYS_JSON maps those exact origins to credentials in server env.
 */
async function probeProvider(db, provider, user) {
  if (!provider.enabled) return {status: 409, body:{error:'Provider is disabled'}}
  let base
  try {base=new URL(provider.base_url)} catch {return {status:400,body:{error:'Invalid provider URL'}}}
  if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash) return {status:400,body:{error:'Only credential-free HTTPS URLs are supported'}}
  const allowed=new Set((env.ADMIN_PROVIDER_ALLOWED_ORIGINS||'').split(',').map(x=>x.trim()).filter(Boolean))
  if(!allowed.has(base.origin)) return {status:503,body:{error:'Provider origin not configured. Add '+base.origin+' to ADMIN_PROVIDER_ALLOWED_ORIGINS on the server.'}}
  let keys
  try {keys=JSON.parse(env.ADMIN_PROVIDER_KEYS_JSON||'{}');if(!keys||Array.isArray(keys)||typeof keys!=='object') throw Error('Invalid keys')} 
  catch {return {status:503,body:{error:'ADMIN_PROVIDER_KEYS_JSON must be a JSON object keyed by approved HTTPS origin'}}}
  const key=keys[base.origin]
  if(key!==undefined && (typeof key!=='string'||!key.trim())) return {status:503,body:{error:'Invalid provider credential configuration'}}
  const url=provider.base_url.replace(/\/+$/,'')+'/chat/completions'
  const controller=new AbortController()
  const timeout=setTimeout(()=>controller.abort(),12000)
  try{
    const response=await fetch(url,{
      method:'POST',
      headers:{'content-type':'application/json','accept':'application/json',...(key?{'authorization':'Bearer '+key}:{})},
      body:JSON.stringify({model:provider.model,messages:[{role:'user',content:'Reply OK'}],max_tokens:16,stream:false}),
      redirect:'error',signal:controller.signal
    })
    let size=0,parts=[]
    for await (const chunk of response.body||[]) {
      size+=chunk.length
      if(size>65536) return {status:502,body:{error:'Provider response exceeds safety limit'}}
      parts.push(chunk)
    }
    let payload
    try {payload=JSON.parse(Buffer.concat(parts).toString('utf8'))}
    catch{return {status:502,body:{error:'Provider did not return JSON',upstreamStatus:response.status}}}
    if(!response.ok){
      const upstreamError=typeof payload?.error?.message==='string'?payload.error.message.slice(0,240):'Upstream rejected the request'
      audit(db,user.id,'provider.test.failed',provider.id)
      return {status:502,body:{error:upstreamError,upstreamStatus:response.status}}
    }
    if(!Array.isArray(payload?.choices)||!payload.choices.length){
      return {status:502,body:{error:'Provider returned JSON without chat choices',upstreamStatus:response.status}}
    }
    const usage=payload?.usage
    let reported=null
    if(usage && validCount(usage.prompt_tokens) && validCount(usage.completion_tokens)){
      const cached=usage.prompt_tokens_details?.cached_tokens??0
      if(validCount(cached)&&cached<=usage.prompt_tokens){
        db.prepare('INSERT INTO usage_events VALUES(?,?,?,?,?,?,?,?)').run(
          randomUUID(),'admin-connection-test',provider.name,provider.model,
          usage.prompt_tokens,usage.completion_tokens,cached,Date.now()
        )
        reported={inputTokens:usage.prompt_tokens,outputTokens:usage.completion_tokens,cachedInputTokens:cached}
      }
    }
    audit(db,user.id,'provider.test.success',provider.id)
    return {status:200,body:{connected:true,provider:provider.name,model:provider.model,
      message:typeof payload.choices[0]?.message?.content==='string'?payload.choices[0].message.content.slice(0,240):'Response received',
      usage:reported}}
  }catch(e){
    audit(db,user.id,'provider.test.failed',provider.id)
    const msg=e?.name==='AbortError'?'Provider timed out after 12 seconds':'Unable to reach provider (DNS, TLS or network error)'
    return {status:502,body:{error:msg}}
  }finally{clearTimeout(timeout)}
}

export function startServer(){
  const db=database()
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Referrer-Policy','no-referrer')
    const method=req.method||'GET',pathname=new URL(req.url||'/','http://localhost').pathname
    const files={'/':'index.html','/app.js':'app.js','/style.css':'style.css'}
    if(method==='GET'&&Object.hasOwn(files,pathname)){
      const mime=pathname==='/'?'text/html':pathname.endsWith('.js')?'text/javascript':'text/css'
      res.writeHead(200,{'Content-Type':mime+'; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'"})
      res.end(readFileSync(path.join(root,'public',files[pathname])));return
    }
    if(method==='GET'&&pathname==='/api/health'){reply(res,200,{status:'ok'});return}
    try{
      if(method==='POST'&&pathname==='/api/usage/ingest'){
        if(!equal(req.headers['x-ingest-key']||'',env.ADMIN_INGEST_KEY)){error(res,401,'Unauthorized');return}
        const x=await json(req)
        if(!validString(x.eventId)||!validString(x.app)||!validString(x.provider)||!validString(x.model,256)||!validCount(x.inputTokens)||!validCount(x.outputTokens)||!validCount(x.cachedInputTokens??0)||(x.cachedInputTokens??0)>x.inputTokens){error(res,400,'Invalid usage event');return}
        const r=db.prepare('INSERT OR IGNORE INTO usage_events VALUES(?,?,?,?,?,?,?,?)').run(x.eventId,x.app,x.provider,x.model,x.inputTokens,x.outputTokens,x.cachedInputTokens??0,Date.now())
        reply(res,r.changes?201:200,{accepted:!!r.changes,duplicate:!r.changes});return
      }
      if(['POST','PATCH','DELETE'].includes(method)&&!originOk(req)){error(res,403,'Invalid request origin');return}
      if(method==='POST'&&pathname==='/api/login'){
        if(rateLimit(req)){error(res,429,'Too many attempts');return}
        const x=await json(req)
        const user=validString(x.email,254)?db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(x.email.toLowerCase().trim()):null
        const hash=passwordHash(String(x.password||''),user?.salt||'00000000000000000000000000000000')
        if(!user||!equal(hash,user.hash)){error(res,401,'Invalid credentials');return}
        const token=randomBytes(32).toString('hex')
        db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),user.id,Date.now()+sessionLife)
        audit(db,user.id,'auth.login',user.id)
        reply(res,200,{user:{id:user.id,email:user.email,role:user.role}},{'Set-Cookie':cookie(token,sessionLife/1000)});return
      }
      const user=getUser(db,req)
      if(!user){error(res,401,'Login required');return}
      if(method==='GET'&&pathname==='/api/session'){reply(res,200,{user});return}
      if(method==='POST'&&pathname==='/api/logout'){
        const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1)
        if(token)db.prepare('DELETE FROM sessions WHERE token=?').run(digest(token))
        audit(db,user.id,'auth.logout',user.id)
        reply(res,200,{ok:true},{'Set-Cookie':cookie('',0)});return
      }
      if(method==='GET'&&pathname==='/api/providers'){
        reply(res,200,{providers:db.prepare('SELECT id,name,base_url AS baseUrl,model,enabled FROM providers ORDER BY name').all()});return
      }
      if(method==='GET'&&pathname==='/api/usage'){
        const days=Number(new URL(req.url,'http://localhost').searchParams.get('days')||30)
        if(!Number.isInteger(days)||days<1||days>365){error(res,400,'Invalid days');return}
        const rows=db.prepare('SELECT app,provider,model,COUNT(*) requests,SUM(input_tokens) inputTokens,SUM(output_tokens) outputTokens,SUM(cached_input_tokens) cachedInputTokens FROM usage_events WHERE created_at>=? GROUP BY app,provider,model ORDER BY requests DESC').all(Date.now()-days*86400000)
        reply(res,200,{days,rows});return
      }
      if(user.role!=='admin'){error(res,403,'Administrator role required');return}
      if(method==='GET'&&pathname==='/api/users'){
        reply(res,200,{users:db.prepare('SELECT id,email,role,active,created_at AS createdAt FROM users ORDER BY created_at').all()});return
      }
      if(method==='GET'&&pathname==='/api/audit'){
        reply(res,200,{events:db.prepare('SELECT id,actor,action,target,created_at AS createdAt FROM audit ORDER BY id DESC LIMIT 100').all()});return
      }
      if(method==='POST'&&pathname==='/api/users'){
        const x=await json(req),email=String(x.email||'').trim().toLowerCase()
        if(!validString(email,254)||!email.includes('@')||typeof x.password!=='string'||x.password.length<12||!['viewer','admin'].includes(x.role)){error(res,400,'Invalid user');return}
        const salt=randomBytes(16).toString('hex'),id=randomUUID()
        try{db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?)').run(id,email,salt,passwordHash(x.password,salt),x.role,1,Date.now())}catch(e){if(String(e).includes('UNIQUE')){error(res,409,'Email exists');return}throw e}
        audit(db,user.id,'user.create',id);reply(res,201,{id,email,role:x.role});return
      }
      if(method==='POST'&&pathname==='/api/providers'){
        const x=await json(req)
        if(!validString(x.name)||!validString(x.model,256)||!validString(x.baseUrl,2048)||!x.baseUrl.startsWith('https://')){error(res,400,'Name, model and HTTPS URL required');return}
        const id=randomUUID()
        db.prepare('INSERT INTO providers VALUES(?,?,?,?,?,?)').run(id,x.name.trim(),x.baseUrl.trim(),x.model.trim(),1,Date.now())
        audit(db,user.id,'provider.create',id);reply(res,201,{id,name:x.name,model:x.model,baseUrl:x.baseUrl,enabled:1});return
      }

      const probeMatch=pathname.match(/^\/api\/providers\/([0-9a-f-]{36})\/test$/)
      if(method==='POST'&&probeMatch){
        const provider=db.prepare('SELECT * FROM providers WHERE id=?').get(probeMatch[1])
        if(!provider){error(res,404,'Provider not found');return}
        const result=await probeProvider(db,provider,user)
        reply(res,result.status,result.body);return
      }
      const providerPath=pathname.match(/^\/api\/providers\/([0-9a-f-]{36})$/)
      if(method==='PATCH'&&providerPath){
        const x=await json(req)
        if(typeof x.enabled!=='boolean'){error(res,400,'enabled must be boolean');return}
        const r=db.prepare('UPDATE providers SET enabled=? WHERE id=?').run(x.enabled?1:0,providerPath[1])
        if(!r.changes){error(res,404,'Provider not found');return}
        audit(db,user.id,'provider.update',providerPath[1]);reply(res,200,{ok:true});return
      }
      error(res,404,'Not found')
    }catch(e){if(!res.headersSent)error(res,e.status||500,e.status?e.message:'Internal error');if(!e.status)console.error(e)}
  })
  server.listen(port,host,()=>console.log('Freebuff Admin: http://'+host+':'+port))
  return {server,db}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))startServer()

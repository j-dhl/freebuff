import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import net from 'node:net'
import {fileURLToPath} from 'node:url'

async function freePort(){
  return new Promise((resolve,reject)=>{
    const server=net.createServer()
    server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>resolve(port))})
    server.on('error',reject)
  })
}
async function start(){
  const port=await freePort(),dir=mkdtempSync(path.join(tmpdir(),'freebuff-admin-test-'))
  const env={...process.env,ADMIN_DB_PATH:path.join(dir,'admin.sqlite'),ADMIN_PORT:String(port),
    ADMIN_HOST:'127.0.0.1',ADMIN_EMAIL:'admin@example.com',
    ADMIN_PASSWORD:'test-admin-very-long-password',
    ADMIN_INGEST_KEY:'test-only-secret-key-at-least-24-characters'}
  const child=spawn(process.execPath,['server.mjs'],{cwd:path.dirname(fileURLToPath(import.meta.url)),env,stdio:'ignore'})
  const base='http://127.0.0.1:'+port
  for(let attempt=0;attempt<80;attempt++){
    if(child.exitCode!==null)throw Error('Server exited before becoming ready')
    try{const result=await fetch(base+'/api/health');if(result.ok)return {base,child,dir,env}}catch{}
    await new Promise(resolve=>setTimeout(resolve,75))
  }
  child.kill()
  throw Error('Server not ready')
}
async function request(base,url,method='GET',body,headers={}){
  const response=await fetch(base+url,{method,headers:{Origin:base,'Content-Type':'application/json',...headers},
    body:body===undefined?undefined:JSON.stringify(body)})
  return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]}
}
test('authentication, RBAC, providers, usage, idempotency and CSRF',async()=>{
  const {base,child,dir,env}=await start()
  try{
    assert.equal((await request(base,'/api/providers')).status,401)
    assert.equal((await request(base,'/api/login','POST',{email:env.ADMIN_EMAIL,password:'incorrect'})).status,401)
    const login=await request(base,'/api/login','POST',{email:env.ADMIN_EMAIL,password:env.ADMIN_PASSWORD})
    assert.equal(login.status,200)
    assert.equal(login.body.user.role,'admin')
    const auth={Cookie:login.cookie}
    const p=await request(base,'/api/providers','POST',{name:'Cherry Bridge',baseUrl:'https://gateway.example.com/v1',model:'coder'},auth)
    assert.equal(p.status,201)
    assert.equal((await request(base,'/api/providers/'+p.body.id,'PATCH',{enabled:false},auth)).status,200)
    assert.equal((await request(base,'/api/providers','GET',undefined,auth)).body.providers[0].enabled,0)
    // Disabled providers never make outbound requests.
    const disabledProbe=await request(base,'/api/providers/'+p.body.id+'/test','POST',{},auth)
    assert.equal(disabledProbe.status,409)
    const p2=await request(base,'/api/providers','POST',{name:'Unconfigured Gateway',baseUrl:'https://gateway.example.com/v1',model:'coder'},auth)
    assert.equal(p2.status,201)
    const blockedProbe=await request(base,'/api/providers/'+p2.body.id+'/test','POST',{},auth)
    assert.equal(blockedProbe.status,503)
    assert.match(blockedProbe.body.error,/ADMIN_PROVIDER_ALLOWED_ORIGINS/)
    const u={eventId:'request-1',app:'anzgo',provider:'cherry',model:'coder',inputTokens:100,outputTokens:25,cachedInputTokens:10}
    const key={'x-ingest-key':env.ADMIN_INGEST_KEY}
    assert.equal((await request(base,'/api/usage/ingest','POST',u,key)).status,201)
    assert.equal((await request(base,'/api/usage/ingest','POST',u,key)).body.duplicate,true)
    assert.equal((await request(base,'/api/usage/ingest','POST',{...u,eventId:'bad',cachedInputTokens:101},key)).status,400)
    const summary=(await request(base,'/api/usage','GET',undefined,auth)).body.rows
    assert.equal(summary.length,1)
    assert.equal(summary[0].requests,1)
    assert.equal(summary[0].inputTokens,100)
    const v=await request(base,'/api/users','POST',{email:'viewer@example.com',password:'viewer-strong-password',role:'viewer'},auth)
    assert.equal(v.status,201)
    const viewer=await request(base,'/api/login','POST',{email:'viewer@example.com',password:'viewer-strong-password'})
    const viewAuth={Cookie:viewer.cookie}
    assert.equal((await request(base,'/api/audit','GET',undefined,viewAuth)).status,403)
    assert.equal((await request(base,'/api/providers/'+p2.body.id+'/test','POST',{},viewAuth)).status,403)
    assert.equal((await request(base,'/api/usage','GET',undefined,viewAuth)).status,200)
    const badOrigin=await fetch(base+'/api/login',{method:'POST',headers:{Origin:'https://evil.invalid','Content-Type':'application/json'},body:'{}'})
    assert.equal(badOrigin.status,403)
    assert.equal((await request(base,'/api/logout','POST',{},auth)).status,200)
    assert.equal((await request(base,'/api/users','GET',undefined,auth)).status,401)
  } finally{child.kill();rmSync(dir,{recursive:true,force:true})}
})

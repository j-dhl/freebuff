const $=s=>document.querySelector(s)
const routes=['overview','providers','usage','users','audit']
let session=null
let lastProbe=null
const format=x=>Number(x||0).toLocaleString()
function notice(text){$('#notice').textContent=text||''}
async function request(path,opts={}){
  const response=await fetch(path,{credentials:'same-origin',headers:{'Content-Type':'application/json',...(opts.headers||{})},...opts})
  let data
  try{data=await response.json()}catch{throw Error('Admin API is unavailable. This app must run with node server.mjs; GitHub alone does not host it.')}
  if(!response.ok)throw Error(data.error||'Request failed')
  return data
}
function table(target,cols,rows){
  target.replaceChildren()
  const wrap=document.createElement('div');wrap.className='table-wrap'
  const t=document.createElement('table'),head=document.createElement('tr')
  for(const col of cols){const cell=document.createElement('th');cell.textContent=col.label;head.append(cell)}
  t.append(head)
  for(const row of rows){
    const tr=document.createElement('tr')
    for(const col of cols){
      const td=document.createElement('td'),value=col.get(row)
      if(value instanceof Node)td.append(value)
      else td.textContent=String(value)
      tr.append(td)
    }
    t.append(tr)
  }
  wrap.append(t);target.append(wrap)
  if(!rows.length){const p=document.createElement('p');p.textContent='No records yet.';p.className='muted';target.append(p)}
}
function route(){
  const hash=location.hash.slice(1)
  const allowed=session?.role==='admin'?routes:routes.slice(0,3)
  const current=allowed.includes(hash)?hash:'overview'
  for(const id of routes)document.getElementById(id).hidden=id!==current
  $('#pageTitle').textContent=current[0].toUpperCase()+current.slice(1)
  for(const anchor of document.querySelectorAll('nav a'))anchor.classList.toggle('selected',anchor.hash==='#'+current)
}
async function refresh(){
  if(!session)return
  const [usage,providers]=await Promise.all([request('/api/usage'),request('/api/providers')])
  $('#providerConnection').textContent=lastProbe||(
    providers.providers.length
      ? providers.providers.length+' provider(s) configured. Use Providers → Test model to verify live access.'
      : 'No providers configured yet. Add a provider in the Providers tab.'
  )
  const rows=usage.rows
  $('#statRequests').textContent=format(rows.reduce((s,x)=>s+x.requests,0))
  $('#statInput').textContent=format(rows.reduce((s,x)=>s+x.inputTokens,0))
  $('#statOutput').textContent=format(rows.reduce((s,x)=>s+x.outputTokens,0))
  table($('#usageTable'),[
    {label:'App',get:x=>x.app},{label:'Provider',get:x=>x.provider},{label:'Model',get:x=>x.model},
    {label:'Requests',get:x=>format(x.requests)},{label:'Input',get:x=>format(x.inputTokens)},
    {label:'Output',get:x=>format(x.outputTokens)},{label:'Cached input',get:x=>format(x.cachedInputTokens)}
  ],rows)
  table($('#providerTable'),[
    {label:'Name',get:x=>x.name},{label:'Model',get:x=>x.model},{label:'Endpoint',get:x=>x.baseUrl},
    {label:'Enabled',get:x=>x.enabled?'Yes':'No'},
    {label:'Action',get:x=>{
      if(session.role!=='admin')return '—'
      const b=document.createElement('button');b.textContent=x.enabled?'Disable':'Enable'
      b.className='subtle'
      b.addEventListener('click',async()=>{
        b.disabled=true
        try{await request('/api/providers/'+x.id,{method:'PATCH',body:JSON.stringify({enabled:!x.enabled})});await refresh()}
        catch(e){notice(e.message);b.disabled=false}
      })
      const check=document.createElement('button')
      check.className='subtle'
      check.textContent='Test model'
      check.title='Sends a live model request; may consume tokens'
      check.disabled=!x.enabled
      check.addEventListener('click',async()=>{
        check.disabled=true
        notice('Testing '+x.name+' with a real model request...')
        try{
          const result=await request('/api/providers/'+x.id+'/test',{method:'POST',body:'{}'})
          lastProbe='Connected to '+result.provider+' ('+result.model+').'+
            (result.usage?' Token usage: '+format(result.usage.inputTokens)+' input, '+format(result.usage.outputTokens)+' output.':' Provider did not report token usage.')
          $('#providerConnection').textContent=lastProbe
          notice('Model connection succeeded: '+result.message)
          await refresh()
        }catch(err){
          lastProbe='Provider connection failed: '+err.message
          $('#providerConnection').textContent=lastProbe
          notice(lastProbe)
        }finally{check.disabled=!x.enabled}
      })
      const controls=document.createElement('div')
      controls.style.display='flex'
      controls.style.gap='6px'
      controls.append(b,check)
      return controls
    }}
  ],providers.providers)
  if(session.role==='admin'){
    const [users,audit]=await Promise.all([request('/api/users'),request('/api/audit')])
    table($('#userTable'),[{label:'Email',get:x=>x.email},{label:'Role',get:x=>x.role},{label:'Active',get:x=>x.active?'Yes':'No'}],users.users)
    table($('#auditTable'),[{label:'When',get:x=>new Date(x.createdAt).toLocaleString()},{label:'Action',get:x=>x.action},{label:'Target',get:x=>x.target}],audit.events)
  }
}
async function loggedIn(user){
  session=user
  $('#loginView').hidden=true
  $('#appView').hidden=false
  $('#logout').hidden=false
  $('#identity').textContent=user.email+' · '+user.role
  $('#status').textContent='Admin API online'
  document.querySelectorAll('[data-admin]').forEach(el=>el.hidden=user.role!=='admin')
  route()
  await refresh()
}
$('#loginForm').addEventListener('submit',async e=>{
  e.preventDefault()
  try{
    const data=Object.fromEntries(new FormData(e.currentTarget))
    const result=await request('/api/login',{method:'POST',body:JSON.stringify(data)})
    e.currentTarget.reset();await loggedIn(result.user);notice('Signed in')
  }catch(err){notice(err.message)}
})
$('#logout').addEventListener('click',async()=>{
  try{await request('/api/logout',{method:'POST',body:'{}'});location.reload()}catch(err){notice(err.message)}
})
$('#providerForm').addEventListener('submit',async e=>{
  e.preventDefault()
  try{await request('/api/providers',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)))});e.currentTarget.reset();await refresh();notice('Provider saved')}
  catch(err){notice(err.message)}
})
$('#userForm').addEventListener('submit',async e=>{
  e.preventDefault()
  try{await request('/api/users',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)))});e.currentTarget.reset();await refresh();notice('User created')}
  catch(err){notice(err.message)}
})
window.addEventListener('hashchange',route)
request('/api/session').then(x=>loggedIn(x.user)).catch(()=>notice('Sign in to continue'))

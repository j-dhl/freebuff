const base=(process.env.ADMIN_URL||'http://127.0.0.1:4173').replace(/\/+$/,'')
const controller=new AbortController()
const timeout=setTimeout(()=>controller.abort(),4000)
try{
  const res=await fetch(base+'/api/health',{signal:controller.signal})
  const data=await res.json()
  if(!res.ok||data?.status!=='ok')throw Error('Unexpected response: '+res.status)
  console.log('Admin API reachable at '+base)
  console.log('Open '+base+' in your browser, then sign in.')
}catch(e){
  console.error('Admin API not reachable at '+base)
  console.error('This repository is source code, not an automatically hosted site.')
  console.error('Run "node server.mjs" with required environment variables, or "docker compose --env-file .env up --build" from admin/.')
  console.error('Details: '+e.message)
  process.exitCode=1
}finally{clearTimeout(timeout)}

// A new, anonymous browser may load the employer's ordinary verification UI.
// No provider API, script injection, user input, or inspection of frame content.
// Nothing here can authorize an upload or turn a resource load into a receipt.
const origins=new Set(['https://www.google.com','https://www.recaptcha.net'])
const staticHost='https://www.gstatic.com'
export const frameSources=[...origins].map(origin=>origin+'/recaptcha/').join(' ')
export const scriptSources=frameSources+' '+staticHost+'/recaptcha/'
export function resourceClass(req,main){
  try{
    if(req.method()!=='GET'||req.hasPostData()||req.redirectChain().length)return null
    const raw=req.url(),u=new URL(raw),type=req.resourceType()
    if(raw!==u.href||!raw.startsWith(u.origin+'/recaptcha/')||u.username||u.password||u.hash||
       !/^\/recaptcha\/[a-zA-Z0-9_./-]{1,220}$/.test(u.pathname))return null
    if(req.isNavigationRequest()){
      if(main||type!=='document'||!origins.has(u.origin))return null
      return /^\/recaptcha\/enterprise\/(anchor|bframe)$/.test(u.pathname)?'frame':null
    }
    if(origins.has(u.origin)&&main&&type==='script'&&u.pathname==='/recaptcha/enterprise.js')
      return 'script'
    if(u.origin===staticHost&&u.pathname.startsWith('/recaptcha/releases/')){
      if(type==='script'&&u.pathname.endsWith('.js'))return 'script'
      if(!main&&type==='stylesheet'&&u.pathname.endsWith('.css'))return 'style'
    }
  }catch{}
  return null
}

// Requests stay inside the browser. Only a bounded load outcome is recorded.
export function verificationConnection(page,signal){
  let closed=false,failed=false,requests=0
  const pending=new Set()
  function done(req){
    if(!pending.delete(req))return
    const response=req.response()
    if(response?.status()!==200||response.fromCache()||response.fromServiceWorker())failed=true
  }
  function fail(req){if(pending.delete(req))failed=true}
  page.on('requestfinished',done)
  page.on('requestfailed',fail)
  return {
    accept(req){
      if(signal.aborted||closed||page.isClosed()||!resourceClass(req,req.frame()===page.mainFrame()))return false
      if(++requests>24){failed=true;return false}
      pending.add(req)
      return true
    },
    close(){
      closed=true
      page.off('requestfinished',done)
      page.off('requestfailed',fail)
      return !signal.aborted&&!failed&&!pending.size
    }
  }
}

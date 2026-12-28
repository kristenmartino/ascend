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

// A passive resource load proves only that the original browser has its
// own verification UI. No assumption about the outcome of that check.
export function verificationResource(req){
  try{
    const u=new URL(req.url())
    return (origins.has(u.origin)||u.origin===staticHost)&&u.pathname.startsWith('/recaptcha/')
  }catch{return false}
}
export function attendedResources(page,current){
  let loader=false,frame=false,failed=false,issued=0
  const pending=new Set(),children=new WeakSet(),native=new WeakSet()
  const finished=req=>{
    if(!pending.delete(req))return
    const res=req.response()
    if(!res||res.fromCache()||res.fromServiceWorker()||
       (native.has(req)?res.status()<200||res.status()>=300:res.status()!==200))failed=true
  }
  page.on('requestfinished',finished)
  page.on('requestfailed',req=>{if(pending.delete(req))failed=true})
  return {
    accept(req){
      const main=req.frame()===page.mainFrame(),kind=resourceClass(req,main)
      if(!kind||failed||!current()||++issued>32)return false
      if(kind==='script'&&main&&origins.has(new URL(req.url()).origin))loader=true
      if(kind==='frame'){
        const child=req.frame()
        if(!child||child.parentFrame()!==page.mainFrame())return false
        children.add(child)
        frame=true
      }
      pending.add(req)
      return true
    },
    child(req,manualActive){
      if(failed||current()!==true||!children.has(req.frame())||
        !applicantResource(req,page.mainFrame(),manualActive))return false
      if(['xhr','fetch'].includes(req.resourceType())){
        native.add(req)
        pending.add(req)
      }
      return true
    },
    failed:()=>failed,
    healthy:()=>!failed&&current()===true,
    settled:()=>!failed&&current()===true&&!pending.size&&(!loader||frame)
  }
}

// Only an isolated provider child window may continue its own visual
// interaction. The host never reads the exchange or acts on the prompt.
export function applicantResource(req,main,manualActive){
  try{
    if(!req.frame()||req.frame()===main||req.isNavigationRequest()||req.redirectChain().length)return false
    const src=new URL(req.frame().url()),dest=new URL(req.url())
    if(req.frame().parentFrame()!==main||!origins.has(src.origin)||
       !/^\/recaptcha\/enterprise\/(anchor|bframe)$/.test(src.pathname)||
       !verificationResource(req)||dest.username||dest.password||dest.hash)return false
    if(req.method()==='GET')return !req.hasPostData()&&['image','font','stylesheet','script'].includes(req.resourceType())
    // Ordinary background traffic in the original provider frame remains
    // native. A visible challenge frame requires actual applicant input.
    return req.method()==='POST'&&src.origin===dest.origin&&dest.pathname.startsWith('/recaptcha/enterprise/')&&
      ['xhr','fetch'].includes(req.resourceType())&&
      (src.pathname.endsWith('/anchor')||typeof manualActive==='function'&&manualActive()===true)
  }catch{return false}
}

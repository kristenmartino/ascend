// Loaded by both the temporary worker and the delivery service. One request
// handler per new page. The mode cannot be changed, even after interruption.
const installed=new WeakSet()
async function intercept(page,url,respond,held){
  const target=new URL(url)
  if(target.protocol!=='https:'||target.username||target.password||target.hash||
     page.isClosed()||page.url()!=='about:blank'||typeof respond!=='function'||installed.has(page))
    throw Error('New browser page required')
  installed.add(page)
  let first,ready=false,lost=false
  const current=()=>!lost&&ready&&!page.isClosed()&&page.url()===url
  await page.setBypassServiceWorker(true)
  await page.setRequestInterception(true)
  if(page.url()!=='about:blank'||page.isClosed())throw Error('Navigation started early')
  page.on('request',async req=>{
    try{
      if(lost||page.isClosed())return await req.abort()
      const main=req.frame()===page.mainFrame()
      if(main&&req.isNavigationRequest()&&!first){
        if(req.url()!==url||req.method()!=='GET'||req.redirectChain().length||req.hasPostData()){
          lost=true
          return await req.abort()
        }
        first=req
      }else if(!first)return await req.abort()
      else if(held){
        // Child resources remain subject to the existing attended viewer
        // policy. No employer writes, redirects, second document or setup.
        if(main&&req.isNavigationRequest())lost=true
        if(lost||req.redirectChain().length||main&&(req.method()!=='GET'||req.hasPostData()))
          return await req.abort()
      }
      return await respond(req)
    }catch{
      lost=true
      await req.abort().catch(()=>{})
    }
  })
  return Object.freeze({
    loaded(response){
      if(!first||ready||lost||response?.request()!==first||response.status()!==200||
         page.isClosed()||page.url()!==url)lost=true
      ready=!lost
      return ready
    },
    current,
    witnessed:()=>!!first&&!lost&&!page.isClosed()&&page.url()===url
  })
}

export async function installHeldSender(options){
  if(Object.keys(options).sort().join()!=='page,respond,url')throw Error('Invalid held request')
  const {page,url,respond}=options
  const {loaded,current}=await intercept(page,url,respond,true)
  return Object.freeze({loaded,current})
}

// Only the service can supply the delivery policy and callbacks. They are
// process-local references, never browser messages, serialized data or grants.
export async function installDeliverySender({page,url,respond,guard}){
  if(typeof guard?.final!=='function'||typeof guard.beforeApplication!=='function'||
     typeof guard.budget?.canSend!=='function')throw Error('Missing sender guard')
  const {witnessed}=await intercept(page,url,respond,false)
  return witnessed
}

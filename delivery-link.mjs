import {viewerMessage,viewerParent,viewerOrigin} from './viewer-state.mjs'

// The grant stays in this closure until the pinned child loads. Never persist
// tickets, copy them into React state or follow a URL received from the child.
export function deliveryLink(live,show,host=window,doc=document){
  if(host.top!==host||host.location.origin!==viewerParent||doc.hidden||!live())throw Error('Open Ascend directly.')
  const controller=new AbortController()
  const clock=()=>host.performance.now()
  let frame,origin,pending='',waiting=false,ended=false,last,expiry=clock()+119000
  function disconnect(){
    if(ended)return
    ended=true
    pending=''
    host.clearInterval(timer)
    doc.removeEventListener('visibilitychange',hide)
    host.removeEventListener('message',message)
    host.removeEventListener('pagehide',close)

    frame?.removeAttribute('src')
    frame=null
  }
  function close(){
    disconnect()
    controller.abort()
  }
  function valid(){
    if(!ended&&!doc.hidden&&clock()<expiry&&live()&&
       (!frame||frame.src===origin+'/'&&frame.isConnected))return true
    close()
    return false
  }
  function hide(){if(doc.hidden)close()}
  function message(event){
    const type=viewerMessage(event,frame?.contentWindow,origin)
    if(!type)return
    if(type!=='active'||!waiting||!valid())return close()
    waiting=false
    expiry=last+22000
  }
  function post(){
    if(!pending||!frame?.contentWindow||!valid())return close()
    waiting=true
    frame.contentWindow.postMessage({type:'ascend-viewer-ticket',ticket:pending},origin)
    pending=''
  }
  function loaded(element){
    if(frame||!element||!valid())return close()
    frame=element
    post()
  }
  const view=Object.freeze({loaded,close})
  function present(){
    if(!valid())throw Error('Delivery disconnected')
    show(origin?{...step,viewer:{src:origin+'/',...view}}:step)
  }
  let step
  const timer=host.setInterval(valid,200)
  doc.addEventListener('visibilitychange',hide)
  host.addEventListener('message',message)
  host.addEventListener('pagehide',close)
  return {
    signal:controller.signal,close,
    retire(){
      if(!valid())throw Error('Disconnected')
      disconnect()
      show({...step,label:'Browser closed. Checking the application record…'})
    },
    step(value){step=value;present()},
    ticket(next,value){
      if(!valid()||!step||pending||waiting||!viewerOrigin(next)||origin&&origin!==next||
         typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value)){
        close()
        return false
      }
      last=clock()
      expiry=last+8500
      pending=value
      if(origin)post()
      else{origin=next;present()}
      return !ended
    }
  }
}

// A read-only browser observation. No draft data leaves the review. A matching
// address does not convey application, disclosure or file access authority.
import {publicPosting} from '../posting.mjs'

// Release pin only. Never accept an ID from a URL, message, draft or local storage.
export const companionId='nfmedgkbiedibikphjebhhgenjkflhap'
const name='ascend-review-tab-v1'
const validId=value=>typeof value==='string'&&/^[a-p]{32}$/.test(value)
// Chromium serializes its document token as 32 hex digits. Accept the dashed
// representation as well, without rewriting the helper's document identity.
const validDocumentId=value=>typeof value==='string'&&
  /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(value)&&
  /[1-9a-f]/i.test(value)
export function eligibleTab(listing,destination){
  const parsed=publicPosting(listing)
  return parsed?.provider==='lever'&&parsed.host==='jobs.lever.co'&&parsed.url===listing&&destination===listing+'/apply'
}

export function observeTab({id,listing,destination,connect,active,show}){
  const started=Date.now()
  let port,timer,ended=false,selected=false
  function close(){
    if(ended)return
    ended=true
    clearTimeout(timer)
    try{port?.onMessage.removeListener(message)}catch{}
    try{port?.onDisconnect.removeListener(lost)}catch{}
    try{port?.disconnect()}catch{}
    port=null
  }
  function stop(state){
    if(ended)return
    close()
    show(state)
  }
  function lost(){stop('unavailable')}
  const bytes=crypto.getRandomValues(new Uint8Array(32))
  const challenge=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
  function message(row){
    if(ended)return
    const now=Date.now()
    if(selected||!active()||now<started||now-started>=5000||!row||
      Object.keys(row).sort().join(' ')!=='challenge destination documentId type until'||
      row.type!=='selected'||row.challenge!==challenge||row.destination!==destination||
      !validDocumentId(row.documentId)||
      !Number.isSafeInteger(row.until)||row.until<=now||row.until>now+120000)return lost()
    selected=true
    clearTimeout(timer)
    timer=setTimeout(()=>stop('expired'),Math.min(started+120000,row.until)-now)
    show('matched')
  }
  try{
    if(!validId(id)||!eligibleTab(listing,destination)||!active())throw Error()
    port=connect(id,{name})
    if(port?.name!==name)throw Error()
    port.onDisconnect.addListener(lost)
    port.onMessage.addListener(message)
    timer=setTimeout(lost,5000)
    port.postMessage({type:'check',challenge})
  }catch{lost()}
  return close
}

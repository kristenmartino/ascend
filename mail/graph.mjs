// All Graph calls are read-only. No URL, query or bearer originates in a page, message or model.
import {requireThat as need} from '../review/material.mjs'
const me='https://graph.microsoft.com/v1.0/me'
const inbox=me+'/mailFolders/inbox/messages'
const fields='id,internetMessageId,subject,bodyPreview,from,sender,toRecipients,isDraft,receivedDateTime'
// Graph may render the same path with OData key predicates, identifiers
// instead of aliases, or different casing. Keep its query bytes intact.
function nextFolder(url,user){
  need(typeof url==='string'&&url.startsWith('https://graph.microsoft.com/v1.0/')&&
    !/[#\\\s]/.test(url)&&url.includes('?'),'pagination')
  const raw=url.split('?')[0]
  const next=new URL(url)
  need(next.origin+next.pathname===raw&&next.search,'pagination')
  let path
  try{path=decodeURIComponent(next.pathname)}catch{need(false,'pagination')}
  const match=/^\/v1\.0\/(?:me|users(?:\/([\w.-]+)|\('([\w.-]+)'\)))\/mailfolders(?:\/([a-z0-9_+=-]+)|\('([a-z0-9_+=-]+)'\))\/messages$/i.exec(path)
  need(match&&(!(match[1]||match[2])||(match[1]||match[2])===user),'pagination')
  return match[3]||match[4]
}
export async function graphMailbox({token,owner,mailbox,user,request=fetch,trace=()=>{}}){
  const get=async url=>{
    const r=await request(url,{method:'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000),
      headers:{Authorization:'Bearer '+token,Prefer:'IdType="ImmutableId"'}})
    need(r.status===200,r.status===401?'sign_in_required':r.status===403?'permission':
      r.status===429?'throttled':r.status===400?'query':'mail_unavailable')
    return r.json()
  }
  trace('profile')
  const profile=await get(me+'?$select=id,mail,userPrincipalName')
  need(user&&profile.id===user&&(profile.mail||profile.userPrincipalName)?.toLowerCase()===mailbox,'identity')
  const listed=new WeakMap()
  return Object.freeze({owner,mailbox,async registrationMessage(candidate){
    need(listed.has(candidate)&&listed.get(candidate)===candidate.id&&/^[A-Za-z0-9_+=-]{1,512}$/.test(candidate.id),'identity')
    listed.delete(candidate)
    return get(inbox+'/'+encodeURIComponent(candidate.id)+'?$select='+fields+',body')
  },async read({since,until}){
    need(Number.isSafeInteger(since)&&Number.isSafeInteger(until)&&since<until&&
      until-since<=31*86400000&&until<=Date.now()+30000,'window')
    const range='receivedDateTime ge '+new Date(since).toISOString()+' and receivedDateTime lt '+new Date(until).toISOString()
    let url=inbox+'?'+new URLSearchParams({$select:fields,$filter:range,$orderby:'receivedDateTime desc',$top:'50'})
    const items=[]
    let folderId
    for(let page=0;page<10;page++){
      trace(page?'next_page':'first_page')
      const batch=await get(url)
      need(Array.isArray(batch.value)&&batch.value.length<=50,'mail_unavailable')
      for(const item of batch.value)listed.set(item,item.id)
      items.push(...batch.value)
      url=batch['@odata.nextLink']
      if(!url)return items
      const folder=nextFolder(url,user)
      if(folder.toLowerCase()!=='inbox'){
        trace('folder')
        folderId??=(await get(me+'/mailFolders/inbox?$select=id')).id
        need(folderId&&folder===folderId,'pagination')
      }
      if(!url.startsWith(inbox+'?'))trace('canonical_page')
    }
    throw Error('narrow_window')
  }})
}

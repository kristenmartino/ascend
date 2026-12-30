// All Graph calls are read-only. No URL, query or bearer originates in a page, message or model.
import {requireThat as need} from '../review/material.mjs'
const me='https://graph.microsoft.com/v1.0/me'
const inbox=me+'/mailFolders/inbox/messages'
const fields='id,internetMessageId,subject,bodyPreview,from,sender,toRecipients,isDraft,receivedDateTime'
export async function graphMailbox({token,owner,mailbox,user,request=fetch}){
  const get=async url=>{
    const r=await request(url,{method:'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000),
      headers:{Authorization:'Bearer '+token,Prefer:'IdType="ImmutableId"'}})
    need(r.status===200,r.status===401||r.status===403?'sign_in_required':'mail_unavailable')
    return r.json()
  }
  const profile=await get(me+'?$select=id,mail,userPrincipalName')
  need(user&&profile.id===user&&(profile.mail||profile.userPrincipalName)?.toLowerCase()===mailbox,'identity')
  return Object.freeze({owner,mailbox,async read({since,until}){
    need(Number.isSafeInteger(since)&&Number.isSafeInteger(until)&&since<until&&
      until-since<=31*86400000&&until<=Date.now()+30000,'window')
    const range='receivedDateTime ge '+new Date(since).toISOString()+' and receivedDateTime lt '+new Date(until).toISOString()
    let url=inbox+'?'+new URLSearchParams({$select:fields,$filter:range,$orderby:'receivedDateTime desc',$top:'50'})
    const items=[]
    for(let page=0;page<10;page++){
      const batch=await get(url)
      need(Array.isArray(batch.value)&&batch.value.length<=50,'mail_unavailable')
      items.push(...batch.value)
      url=batch['@odata.nextLink']
      if(!url)return items
      const next=new URL(url)
      need(url.startsWith(inbox+'?')&&next.origin+next.pathname===inbox&&!next.hash,'pagination')
    }
    throw Error('narrow_window')
  }})
}

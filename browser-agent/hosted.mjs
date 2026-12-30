import {draftForBrowser} from './writing.mjs'
import {cloudStore} from './cloud-store.mjs'
import {handle,digest,production} from '../routing/service.mjs'
import {checkProfile} from '../tailor.mjs'
import {matchesRecipient} from '../signed-materials.mjs'
const check=ok=>{if(!ok)throw Error('Preparation unavailable')}

// Only the server constructs prompts. Use the existing ticket, account,
// per-call reservation, reconciliation and usage reporting for every stage.
export function meteredPanel(headers,signal,host){
 return async(_role,spec)=>{
  signal.throwIfAborted()
  check(spec.route.task==='package'&&spec.route.model==='gpt-6.3-astra'&&spec.route.effort==='high')
  const call=async body=>{
   const [status,result]=await handle({method:'POST',headers,signal,body:{...body,automatic:true}},host,spec)
   check(status===200)
   return result
  }
  const {ticket}=await call({action:'quote',hash:digest(JSON.stringify([spec.route,spec.wire])),model:spec.route.model,reserve:spec.reserve})
  return (await call({action:'dispatch',ticket})).value
 }
}

export async function preparePrivate({headers,body,signal},env=process.env,request=fetch){
 const host=production(env,request),authorization=headers.authorization
 check(host.enabled&&headers.origin===host.origin&&headers.origin==='https://'+headers.host&&
  headers['sec-fetch-site']==='same-origin'&&headers['content-type']?.startsWith('application/json')&&
  /^Bearer [A-Za-z0-9_.-]{1,8192}$/.test(authorization||''))
 check(body?.action==='prepare-private-draft'&&typeof body.jobId==='string'&&body.jobId.length>0&&
  Number.isSafeInteger(body.revision)&&Object.keys(body).length===3)
 const base=env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/,''),key=env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
 const get=async path=>{
  const r=await request(base+path,{headers:{apikey:key,Authorization:authorization},redirect:'error',credentials:'omit',
   cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])})
  check(r.ok)
  return r.json()
 }
 const user=await get('/auth/v1/user'),owner=user.id
 check(user.email_confirmed_at&&!user.is_anonymous&&host.actors.includes(owner)&&await matchesRecipient(user.email))
 const profilePath='/rest/v1/career_profiles?owner_id=eq.'+owner+'&select=revision'
 const pipeline='/rest/v1/pipeline?id=eq.1&select=revision'
 const [[current],[workspace]]=await Promise.all([get(profilePath+',payload'),get(pipeline+',data')])
 check(current&&workspace?.revision===body.revision)
 const rows=workspace.data.jobs.filter(j=>j.id===body.jobId)
 check(rows.length===1)
 const job=rows[0],email=workspace.data.applicationEmail
 check(job.description?.trim().length>=180&&job.descriptionKind!=='summary'&&typeof email==='string'&&
  !job.appliedAt&&!job.dispatch&&!job.attemptIds?.length&&!/applied|interview|rejected|submitted|offer/i.test(job.status))
 const profile=checkProfile(JSON.parse(current.payload))
 const names=profile.name.trim().split(/\s+/)
 check(names.length>1&&profile.contact.includes(email))
 const contact={'Email address':email,'First Name':names[0],'Last Name':names.at(-1)}
 const post={...job,externalUrl:job.url}
 const matches=workspace.data.jobs.filter(j=>j!==job&&
   (j.url?.split(/[?#]/)[0]===job.url?.split(/[?#]/)[0]||(job.reqId&&j.reqId===job.reqId&&j.company===job.company))&&
   (j.appliedAt||j.dispatch||j.attemptIds?.length||/applied|interview|rejected|submitted|offer/i.test(j.status))).length
 const applicant={email,profile,revision:current.revision,matches}
 const store=cloudStore({base,key,authorization,owner,request})
 const save=async(...args)=>{
  const [[p],[w]]=await Promise.all([get(profilePath),get(pipeline)])
  check(w.revision===workspace.revision&&p.revision===current.revision)
  return store.save(...args)
 }
 // Preserve the saved role's answer text privately. It is never included in
 // the public lookup, writing requests or an approval.
 const fields=typeof job.answers==='string'&&job.answers.trim()?
   [{label:'Saved application answers',value:job.answers}]:[]
 check(!fields.length||fields[0].value.length<=12000)
 const result=await draftForBrowser({post,job,profile,applicant,contact,store:{save},signal,fields,
  requiredCredentials:(profile.learning?.credentials||[]).filter(c=>c.status==='Completed').map(c=>c.id),
  send:meteredPanel(headers,signal,host)})
 return {id:result.draftId}
}

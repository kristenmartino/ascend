import {privateStep} from './screening.mjs'
// An invitation is for setting a password only. Enter the workspace through
// the regular sign-in flow and resolve authority afresh on every load.
const reject=()=>{throw Error('Check the invitation and sign in with the invited account.')}
export function takeInvitation(browser){
  if(browser.top!==browser.self)return null
  const {hash,pathname}=browser.location
  const fields=new URLSearchParams(hash.slice(1))
  if(!fields.has('invite')&&!fields.has('access_token')&&!fields.has('refresh_token')&&fields.get('type')!=='invite')return null
  browser.history.replaceState(null,'',pathname)
  if(pathname==='/'&&fields.size===1&&fields.has('invite')){
    const hash=fields.get('invite')
    return hash&&/^[A-Za-z0-9_-]{32,256}$/.test(hash)?{hash}:null
  }
  return null
}
async function call(config,token,path,method,body,request){
  if(!config.base||!config.key||!token)reject()
  const response=await request(config.base+path,{method,body:body?JSON.stringify(body):undefined,
    headers:{apikey:config.key,...(path==='/auth/v1/verify'?{}:{Authorization:'Bearer '+token}),'Content-Type':'application/json'},
    credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)})
  if(!response.ok||response.redirected)reject()
  return response.json()
}
export async function sharedRole(config,auth,request=fetch){
  const role=await call(config,auth.access_token,'/rest/v1/rpc/shared_review_role','POST',{},request)
  return ['applicant','helper'].includes(role)?role:'member'
}
export async function acceptInvitation(config,invite,email,password,request=fetch){
  if(!email.trim()||password.length<12)reject()
  if(invite.hash){
    const result=await call(config,config.key,'/auth/v1/verify','POST',{type:'invite',token_hash:invite.hash},request)
    delete invite.hash
    invite.token=result?.access_token
  }
  const token=invite.token
  const user=await call(config,token,'/auth/v1/user','GET',null,request)
  if(!user?.id||!user.email_confirmed_at||!user.invited_at||user.email?.toLowerCase()!==email.trim().toLowerCase()||
     password.length<12||await call(config,token,'/rest/v1/rpc/pending_shared_helper','POST',{},request)!==true)reject()
  const updated=await call(config,token,'/auth/v1/user','PUT',{password},request)
  if(updated?.id!==user.id||updated.email!==user.email||
    await call(config,token,'/rest/v1/rpc/accept_shared_helper','POST',{},request)!==true)reject()
  return true
}
export function mayApprove(role,complete,prior){
  return role==='applicant'||role==='helper'&&complete&&!prior
}

export function requiresApplicant(q){
  return !q||typeof q.label!=='string'||!q.label.trim()||q.personal||q.blocked||privateStep(q.label)||q.choices?.some(privateStep)||
    [q.label,...(q.choices||[])].some(x=>/\b(?:attest\w*|affirm\w*|certif(?:y|ication)|declar(?:e|ation)|electronic signature|under penalty|personally|only the applicant|identity verification|i confirm|i understand|i accept)\b/i.test(x))
}

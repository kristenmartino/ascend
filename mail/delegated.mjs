import {ConfidentialClientApplication} from '@azure/msal-node'
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto'
import {hash,requireThat as need} from '../review/material.mjs'
import {graphMailbox} from './graph.mjs'

const scopes=['User.Read','Mail.Read','offline_access']
const id=()=>randomBytes(32).toString('base64url')
const allowed=new Set(['openid','profile','email','offline_access','user.read','mail.read'])
const digest=value=>createHash('sha256').update(value).digest('base64url')
export function microsoft({tenant,clientId,clientCertificate}){
  return new ConfidentialClientApplication({auth:{clientId,clientCertificate,
    authority:'https://login.microsoftonline.com/'+tenant},system:{
    loggerOptions:{loggerCallback:()=>{},piiLoggingEnabled:false}}})
}

// Each operation runs under the owner's private transaction lock. A new MSAL
// instance isolates accounts. Persist a rotated cache only after identity proof.
export function delegated({config,app=microsoft(config),request=fetch,now=Date.now,trace=()=>{}}){
  const {tenant,redirectUri,mailbox,owner}=config
  const cache=app.getTokenCache()
  async function verified(result,record){
    const grants=result?.scopes?.map(x=>x.toLowerCase().replace(/^https:\/\/graph\.microsoft\.com\//,''))
    need(result?.accessToken&&result.account?.tenantId===tenant&&result.account.homeAccountId&&
      grants?.includes('mail.read')&&grants.includes('user.read')&&grants.every(x=>allowed.has(x)),'scope')
    const user=result.account.localAccountId
    need(user&&(!record.user||user===record.user),'identity')
    const mail=await graphMailbox({token:result.accessToken,user,mailbox,owner,request,trace})
    record.user=user
    record.home=result.account.homeAccountId
    record.cache=cache.serialize()
    record.checked=now()
    return mail
  }
  return {
    async start(record){
      const state=id(),cookie=id(),verifier=id(),nonce=id()
      const url=await app.getAuthCodeUrl({scopes,redirectUri,state,nonce,responseMode:'form_post',
        codeChallengeMethod:'S256',codeChallenge:digest(verifier),prompt:'select_account'})
      const dest=new URL(url)
      need(dest.origin==='https://login.microsoftonline.com'&&dest.pathname==='/'+tenant+'/oauth2/v2.0/authorize'&&
        dest.searchParams.get('response_mode')==='form_post','provider')
      record.pending={binding:hash([owner,state,cookie]),verifier,nonce,expires:now()+600000}
      return {url,cookie}
    },
    async finish(record,{state,cookie,code}){
      const p=record.pending
      need(p&&now()<p.expires&&[cookie,state].every(x=>typeof x==='string'&&/^[\w-]{43}$/.test(x))&&
        typeof code==='string'&&code.length>0&&timingSafeEqual(Buffer.from(p.binding),Buffer.from(hash([owner,state,cookie]))),'expired')
      delete record.pending
      const result=await app.acquireTokenByCode({scopes,redirectUri,code,codeVerifier:p.verifier,nonce:p.nonce})
      need(result?.idTokenClaims?.nonce===p.nonce&&result.idTokenClaims.tid===tenant,'identity')
      await verified(result,record)
    },
    async reader(record,forceRefresh=false){
      need(record.cache&&record.user&&record.home,'sign_in_required')
      trace('cache')
      cache.deserialize(record.cache)
      const account=await cache.getAccountByHomeId(record.home)
      need(account?.tenantId===tenant&&account.localAccountId===record.user,'identity')
      trace('renewal')
      const result=await app.acquireTokenSilent({account,scopes,forceRefresh}).catch(error=>{
        need(!['interaction_required','invalid_grant','login_required','consent_required'].includes(error?.errorCode),'sign_in_required')
        throw Error('renewal')
      })
      return verified(result,record)
    }
  }
}

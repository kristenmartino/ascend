import {requireStep as need} from './observe.mjs'

// The trusted host supplies a short-lived identity observation. No credentials,
// cookies or account names are requested from the page or the visual model.
export function sessionGuard(scope,attest,now=Date.now){
  const keys=['applicant','portal','posting','account','session','packet']
  need(keys.every(k=>typeof scope[k]==='string'&&scope[k].trim()),'session')
  const expected=Object.freeze({...scope})
  const u=new URL(scope.posting)
  need(u.protocol==='https:'&&!u.username&&!u.password&&u.href===scope.posting&&
       new URL(scope.portal).origin===u.origin&&Number.isSafeInteger(scope.expires),'session')
  let revoked=false
  return async()=>{
    if(revoked)return false
    try{
      const proof=await attest()
      if(!revoked&&proof?.signedIn===true&&proof.challenge===false&&
        proof.priorApplication===false&&keys.every(k=>proof[k]===expected[k])&&
        Number.isSafeInteger(proof.expires)&&now()<Math.min(expected.expires,proof.expires))return true
    }catch{}
    revoked=true
    return false
  }
}

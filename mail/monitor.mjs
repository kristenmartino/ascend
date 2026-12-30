import {timingSafeEqual} from 'node:crypto'
import {joinCareer} from '../career.mjs'
import {matchesRecipient} from '../signed-materials.mjs'
import {requireThat as need} from '../review/material.mjs'
import {vault} from './vault.mjs'
import {delegated} from './delegated.mjs'
import {inspectMail} from './service.mjs'
import {diagnostics} from './issues.mjs'

export function scheduled(method,auth,secret){
  if(method!=='GET'||typeof secret!=='string'||secret.length<32||typeof auth!=='string')return false
  const token=Buffer.from('Bearer '+secret),header=Buffer.from(auth)
  return token.length===header.length&&timingSafeEqual(token,header)
}
export async function monitor(config,{transaction=vault,provider=delegated,ownerCheck=matchesRecipient,now=Date.now}={}){
  const {trace,result}=diagnostics()
  return transaction(config,async (record,tx)=>{
    if(!record.cache||record.paused)return 'inactive'
    const time=now()
    if(record.attempt&&time-record.attempt<5*60000)return 'recent'
    trace('workspace')
    const [{targets}]=await tx`select ascend_mail.targets() as targets`
    if(!targets||targets.owner!==config.owner||targets.mailbox!==config.mailbox||!await ownerCheck(targets.email))return 'inactive'
    const next=structuredClone(record)
    try{
      trace('archive')
      const hub=joinCareer(targets.history,targets.jobs,undefined,new Date(time).toISOString().slice(0,10))
      trace('reader')
      const reader=await provider({config,trace}).reader(next,!next.scanned)
      await inspectMail({config,reader,hub,record:next,now:time})
      Object.assign(record,next,{attempt:time,automatic:time})
      delete record.problem
      return result().summary
    }catch(error){
      const issue=result(error)
      record.problem=issue.issue
      record.attempt=time
      return 'failed '+issue.summary
    }
  })
}

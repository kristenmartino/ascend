// No launch or resume here. The existing host proves the original document
// over the private management channel. The public viewer never gets this ID.
import {randomBytes} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {submissionHold} from './submission-pause.mjs'
import {receiptSyncHold} from './recovery-policy.mjs'
import {boardMatches} from './greenhouse-menus.mjs'
import {viewerOrigin} from './viewer-state.mjs'

const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const denied=Object.freeze({state:'unavailable'})
async function existing(binding,job,signal){
  if(!hex(binding)||!job||Object.keys(job).sort().join()!=='company,reqId,title,url'||
    !boardMatches(job.url)||job.company!=='Evio'||job.reqId!=='105'||job.title!=='Systems Analyst')return
  const {Sandbox}=await import('@vercel/sandbox')
  for(let slot=0;slot<3;slot++){
    const name='ascend-viewer-'+binding.slice(0,40)+'-'+slot
    const box=await Sandbox.get({name,resume:false,signal})
    if(box.name!==name||box.tags?.mode!=='ascend-viewer-v1'||box.tags.binding!==binding||
       box.persistent!==false)return
    if(box.status==='stopped')continue
    if(box.status!=='running'||!Number.isSafeInteger(box.timeout)||box.timeout<1||box.timeout>900000||
       box.routes.length!==1||box.routes[0].port!==8080||!viewerOrigin(box.domain(8080)))return
    return {box,origin:box.domain(8080)}
  }
}
async function fresh(box,signal){
  const bytes=await box.readFileToBuffer({path:'status.json'},{signal})
  if(!bytes||bytes.length>256)return false
  const {state,at,sender}=JSON.parse(bytes)
  return state==='ready'&&sender==='pre-navigation'&&Number.isSafeInteger(at)&&Math.abs(at-Date.now())<4000
}

export async function viewerProof(options){
  try{
    if(!submissionHold||!receiptSyncHold||Object.keys(options).sort().join()!=='binding,job')return denied
    const signal=AbortSignal.timeout(7800)
    const {box,origin}=await existing(options.binding,options.job,signal)??{}
    if(!box||!await fresh(box,signal))return denied
    const nonce=randomBytes(32).toString('hex')
    const at=Date.now()
    await box.writeFiles([{path:'sender-check.json',content:Buffer.from(JSON.stringify({nonce,at}))}],{signal})
    for(let i=0;i<16;i++){
      await sleep(180,undefined,{signal})
      const data=await box.readFileToBuffer({path:'sender-result.json'},{signal})
      if(!data)continue
      if(data.length>220)return denied
      const result=JSON.parse(data)
      if(result.nonce!==nonce)continue
      if(Object.keys(result).sort().join()!=='at,documentId,nonce'||!hex(result.documentId)||
         !Number.isSafeInteger(result.at)||result.at<at-1000||Math.abs(Date.now()-result.at)>2500||
         !await fresh(box,signal)||signal.aborted||Date.now()-at>6000)return denied
      if(!viewerOrigin(origin)||origin!==box.domain(8080))return denied
      return {state:'attached',documentId:result.documentId,origin}
    }
  }catch{}
  return denied
}

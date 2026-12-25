import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {boardMatches,reviewedBoard} from './greenhouse-menus.mjs'
import {submissionHold} from './submission-pause.mjs'
import {receiptSyncHold} from './recovery-policy.mjs'

const limit=900000, tag='ascend-blank-v1'
async function stop(box){
  await box.stop({signal:AbortSignal.timeout(8000)})
  return 'closed'
}
async function observe(box,signal,starting){
  let last=0
  for(let i=0;i<(starting?40:6);i++){
    const data=await box.readFileToBuffer({path:'status.json'},{signal})
    if(data){
      if(data.length>128)return 'unavailable'
      const {seq,at,state}=JSON.parse(data)
      if(!Number.isSafeInteger(seq)||seq<1||!Number.isSafeInteger(at)||Math.abs(Date.now()-at)>6000)return 'unavailable'
      if(state==='changed'||state==='verification')return state
      if(state!=='ready')return 'unavailable'
      if(last&&seq>last)return 'ready'
      last=seq
    }
    await sleep(650,undefined,{signal})
  }
  return 'unavailable'
}

// The API has already checked the original applicant, exact attempt and both
// holds. Only a public job address and its pinned digest enter the VM.
export async function heldBrowser({mode,binding,job}={}){
  if(!submissionHold||!receiptSyncHold||!['open','read','close'].includes(mode)||
     typeof binding!=='string'||!/^[a-f0-9]{64}$/.test(binding)||!job||
     Object.keys(job).sort().join()!=='company,reqId,title,url'||!boardMatches(job.url)||
     job.company!=='Evio'||job.reqId!=='105'||job.title!=='Systems Analyst')return 'unavailable'
  const signal=AbortSignal.timeout(mode==='open'?70000:15000)
  const prefix='ascend-blank-'+binding.slice(0,40)
  let name
  let created
  try{
    const {Sandbox}=await import('@vercel/sandbox')
    const owns=b=>b.name===name&&b.tags?.mode===tag&&b.tags?.binding===binding&&b.persistent===false&&
      b.timeout>0&&b.timeout<=limit&&b.routes.length===0
    let box
    // Vercel retains names after an ephemeral VM stops. Never restart,
    // delete or replace one. Concurrent opens compete for the same free name.
    for(let i=0;i<10;i++){
      name=prefix+'-'+i
      try{box=await Sandbox.get({name,resume:false,signal})}
      catch(e){if(e.response?.status!==404)throw e;box=undefined;break}
      if(!owns(box))return 'unavailable'
      if(box.status!=='stopped')break
    }
    if(box){
      if(box.status==='stopped')return mode==='open'?'unavailable':'inactive'
      if(box.status!=='running')return 'unavailable'
      if(mode==='close')return await stop(box)
      // A racing open must never start another worker or expose a boot in progress.
      const seal=await box.readFileToBuffer({path:'sealed'},{signal})
      if(seal?.toString()!=='offline')return 'unavailable'
      return await observe(box,signal,false)
    }
    if(mode!=='open')return 'inactive'
    const content=await readFile(join(process.cwd(),'held-page.cjs'))
    box=await Sandbox.create({name,image:'vercel/sandbox/node:24',region:'iad1',timeout:limit,
      tags:{mode:tag,binding},resources:{vcpus:2},persistent:false,ports:[],
      networkPolicy:{allow:['registry.npmjs.org']},signal})
    if(!owns(box))return 'unavailable'
    created=box
    if(box.status!=='running')return 'unavailable'
    const install=await box.runCommand({cmd:'npm',args:['install','--ignore-scripts','--no-audit','--no-fund',
      '--fetch-retries=1','puppeteer-core@26.1.0','@sparticuz/chromium@158.0.1'],signal})
    if(install.exitCode!==0)return 'unavailable'
    await box.writeFiles([{path:'held-page.cjs',content},
      {path:'target.json',content:Buffer.from(JSON.stringify({url:job.url,board:reviewedBoard}))}],{signal})
    await box.updateNetworkPolicy({allow:['job-boards.greenhouse.io','job-boards.cdn.greenhouse.io']},{signal})
    await box.runCommand({cmd:'node',args:['held-page.cjs'],detached:true,signal})
    const first=await observe(box,signal,true)
    await box.updateNetworkPolicy('deny-all',{signal})
    if(first!=='ready')return first
    const next=await observe(box,signal,false)
    if(next!=='ready')return next
    await box.writeFiles([{path:'sealed',content:Buffer.from('offline')}],{signal})
    created=undefined
    return 'ready'
  }catch{return 'unavailable'}
  finally{if(created)await stop(created).catch(()=>{})}
}

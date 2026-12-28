import {createHash,randomBytes} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {submissionHold} from './submission-pause.mjs'
import {receiptSyncHold} from './recovery-policy.mjs'

const tag='ascend-viewer-v1',max=900000
const denied=Object.freeze({state:'unavailable'})
const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
async function stop(b){
  await b.stop({signal:AbortSignal.timeout(15000)})
  return {state:'closed'}
}

import {viewerOrigin as validOrigin} from './viewer-state.mjs'
import {boardMatches,reviewedBoard,reviewedQuestions} from './greenhouse-menus.mjs'

async function readyState(box,signal,initial){
  for(let i=0;i<(initial?55:1);i++){
    const bytes=await box.readFileToBuffer({path:'status.json'},{signal})
    if(bytes){
      if(bytes.length>256)return 'unavailable'
      const {at,state,sender}=JSON.parse(bytes)
      if(state==='ready'&&sender!=='pre-navigation')return 'unavailable'
      if(!Number.isSafeInteger(at)||Math.abs(at-Date.now())>5000)return 'unavailable'
      return ['ready','email','login','verification','changed'].includes(state)?state:'unavailable'
    }
    if(initial)await sleep(500,undefined,{signal})
  }
  return 'unavailable'
}
async function grant(box,signal){
  const origin=box.domain(8080)
  if(!validOrigin(origin))return denied
  // The VM receives a digest only through the authenticated management API.
  const ticket=randomBytes(32).toString('hex')
  const digest=createHash('sha256').update(ticket).digest('hex')
  const until=Date.now()+25000
  await box.writeFiles([{path:'viewer-grant.json',content:Buffer.from(JSON.stringify({digest,until}))}],{signal})
  return Date.now()<until-2000?{state:'ready',origin,ticket}:denied
}
export async function viewerBrowser(options){
  try{
    if(!submissionHold||!receiptSyncHold||!options)return denied
    const {mode,binding,job}=options
    if(!hex(binding)||!['open','renew','close'].includes(mode)||
       Object.keys(options).sort().join()!=='binding,job,mode'||!job||
       Object.keys(job).sort().join()!=='company,reqId,title,url'||!boardMatches(job.url)||
       job.company!=='Evio'||job.reqId!=='105'||job.title!=='Systems Analyst')return denied
    const {Sandbox}=await import('@vercel/sandbox')
    const signal=AbortSignal.timeout({open:84500,renew:8000,close:20000}[mode])
    const prefix='ascend-viewer-'+binding.slice(0,40)
    let name
    const belongs=b=>b.name===name&&b.tags?.mode===tag&&b.tags.binding===binding&&b.persistent===false
    const owns=b=>belongs(b)&&Number.isSafeInteger(b.timeout)&&b.timeout>0&&b.timeout<=max&&
      b.routes.length===1&&b.routes[0].port===8080&&validOrigin(b.domain(8080))
    let box
    // Vercel keeps the name of a stopped ephemeral session. Only advance
    // past verified stops. A race competes for the same next name.
    for(let slot=0;slot<3;slot++){
      name=prefix+'-'+slot
      try{box=await Sandbox.get({name,resume:false,signal})}
      catch(e){if(e.response?.status!==404)throw e;box=undefined;break}
      if(!belongs(box))return denied
      if(box.status!=='stopped')break
    }
    if(box){
      if(box.status==='stopped')return mode==='open'?denied:{state:'inactive'}
      if(box.status!=='running')return denied
      if(mode==='close')return await stop(box)
      if(!owns(box))return denied
      const state=await readyState(box,signal,false)
      if(state!=='ready')return {state}
      return await grant(box,signal)
    }
    if(mode!=='open')return {state:'inactive'}
    const files=await Promise.all(['viewer-page.cjs','viewer-port.cjs','viewer.html','viewer-runner.mjs','automatic-form.mjs','visible-step.mjs','sender-session.mjs'].map(async path=>
      ({path,content:await readFile(join(process.cwd(),path))})))
    box=await Sandbox.create({name,image:'vercel/sandbox/node:24',region:'iad1',timeout:max,
      tags:{mode:tag,binding},persistent:false,ports:[8080],resources:{vcpus:2},
      networkPolicy:{allow:['archive.ubuntu.com','security.ubuntu.com']},signal})

    let ready=false
    try{
      if(!owns(box)||box.status!=='running')return denied
      // Chromium's certificate store needs SQLite on the managed Node 24
      // image. Install the signed OS library before any browser code runs.
      const sources='/tmp/ascend-ubuntu.list'
      const list=['archive.ubuntu.com/ubuntu/ resolute','archive.ubuntu.com/ubuntu/ resolute-updates',
                  'security.ubuntu.com/ubuntu/ resolute-security']
        .map(path=>'deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://'+path+' main').join('\n')
      await box.writeFiles([{path:sources,content:Buffer.from(list+'\n')}],{signal})
      const repo=['-o','Dir::Etc::sourcelist='+sources,'-o','Dir::Etc::sourceparts=-']
      for(const args of [['-o','Acquire::Languages=none','-o','APT::Update::Error-Mode=any','update'],
                         ['install','-y','--no-install-recommends','libsqlite3-0']]){
        const apt=await box.runCommand({cmd:'apt-get',args:[...repo,...args],sudo:true,signal})
        if(apt.exitCode!==0)return denied
      }
      await box.updateNetworkPolicy({allow:['registry.npmjs.org']},{signal})
      const installed=await box.runCommand({cmd:'npm',args:['install','--ignore-scripts','--no-audit','--no-fund',
        '--fetch-retries=1','puppeteer-core@26.1.0','@sparticuz/chromium@158.0.1'],signal})
      if(installed.exitCode!==0)return denied

      await box.writeFiles([...files,{path:'target.json',content:Buffer.from(JSON.stringify({
        url:job.url,board:reviewedBoard,digest:reviewedQuestions,origin:box.domain(8080)}))}],{signal})
      await box.updateNetworkPolicy({allow:['job-boards.greenhouse.io','job-boards.cdn.greenhouse.io',
        'www.google.com','www.recaptcha.net','www.gstatic.com']},{signal})
      await box.runCommand({cmd:'node',args:['viewer-page.cjs'],detached:true,signal})
      const state=await readyState(box,signal,true)
      if(state!=='ready')return {state}
      const result=await grant(box,signal)
      ready=result.state==='ready'
      return result
    }finally{if(!ready&&belongs(box))await stop(box).catch(()=>{})}
  }catch{return denied}
}

import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {submissionHold} from './submission-pause.mjs'
import {receiptSyncHold} from './recovery-policy.mjs'

const tag='ascend-live-v1',max=900000
const denied=Object.freeze({state:'unavailable'})
const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
async function stop(b){
  await b.stop({signal:AbortSignal.timeout(15000)})
  return {state:'closed'}
}

import {boardMatches,reviewedBoard,reviewedQuestions} from './greenhouse-menus.mjs'

async function pulse(box,signal){
  const raw=await box.readFileToBuffer({path:'status.json'},{signal})
  if(!raw)return null
  if(raw.length>301000)throw Error()
  const {seq,state,image,frame,width,height,at,atTop,atBottom}=JSON.parse(raw)
  if(!Number.isSafeInteger(seq)||seq<1||!Number.isSafeInteger(at)||Math.abs(Date.now()-at)>5000)throw Error()
  if(['verification','changed','unavailable','human','login','email'].includes(state))return {seq,result:{state}}
  if(state!=='ready'||!hex(frame)||width!==960||height!==600||typeof image!=='string'||
     typeof atTop!=='boolean'||typeof atBottom!=='boolean'||
     image.length>300000||!/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(image))throw Error()
  const jpeg=Buffer.from(image,'base64')
  if(jpeg.toString('base64')!==image||jpeg.length<128||jpeg.readUInt16BE(jpeg.length-2)!==0xffd9)throw Error()
  return {seq,result:{state,frame,image,width,height,atTop,atBottom}}
}
async function live(box,signal,first=false,old){
  let last
  for(let i=0;i<(first?46:12);i++){
    const next=await pulse(box,signal)
    if(next&&next.result.state!=='ready')return next.result
    if(next&&next.result.frame!==old){
      if(last&&next.seq>last.seq&&next.result.frame===last.result.frame&&
        next.result.atTop===last.result.atTop&&next.result.image===last.result.image)return next.result
      last=next
    }
    await sleep(550,undefined,{signal})
  }
  return denied
}

export async function liveBrowser(options){
  try{
    if(!submissionHold||!receiptSyncHold||!options)return denied
    const {mode,binding,frame,direction,job}=options
    const scroll=mode==='scroll'
    if(!hex(binding)||!['open','read','scroll','close'].includes(mode)||
       Object.keys(options).sort().join()!==(scroll?'binding,direction,frame,job,mode':'binding,job,mode')||
       scroll&&(!hex(frame)||!['up','down'].includes(direction))||
       !job||Object.keys(job).sort().join()!=='company,reqId,title,url'||!boardMatches(job.url)||
       job.company!=='Evio'||job.reqId!=='105'||job.title!=='Systems Analyst')return denied
    const {Sandbox}=await import('@vercel/sandbox')
    // Scroll reads two fresh samples on each side of a single, non-retried
    // command. Allow for sequential provider calls without changing frame
    // freshness, the 15 minute VM lifetime or the surrounding request budget.
    const signal=AbortSignal.timeout({open:85000,read:35000,scroll:55000,close:20000}[mode])
    const prefix='ascend-live-'+binding.slice(0,40)
    let name
    const owns=b=>b.name===name&&b.tags?.mode===tag&&b.tags.binding===binding&&
      b.persistent===false&&b.timeout>0&&b.timeout<=max&&b.routes.length===0
    let box
    // Vercel keeps the name of a stopped ephemeral session. Only advance
    // past verified stops. A race competes for the same next name.
    for(let slot=0;slot<3;slot++){
      name=prefix+'-'+slot
      try{box=await Sandbox.get({name,resume:false,signal})}
      catch(e){if(e.response?.status!==404)throw e;box=undefined;break}
      if(!owns(box))return denied
      if(box.status!=='stopped')break
    }
    if(box){
      if(box.status==='stopped')return mode==='open'||scroll?denied:{state:'inactive'}
      if(box.status!=='running')return denied
      if(mode==='close')return await stop(box)

      const marker=await box.readFileToBuffer({path:'connected'},{signal})
      if(marker?.toString()!=='ready')return denied
      const view=await live(box,signal)
      if(view.state!=='ready'){
        if(view.state!=='unavailable')await stop(box).catch(()=>{})
        return view
      }
      if(!scroll)return view
      if(view.frame!==frame||(direction==='up'?view.atTop:view.atBottom))return denied
      const ack=await box.runCommand({cmd:'node',args:['-e',
        "const fs=require('node:fs'),p=process.argv[1];fs.writeFileSync(p,process.argv[2],{flag:'wx'});fs.linkSync(p,p+'.json')",
        'scroll-'+frame,direction],signal})
      if(ack.exitCode!==0)return denied
      const moved=await live(box,signal,false,frame)
      return moved
    }
    if(mode!=='open')return scroll?denied:{state:'inactive'}
    const content=await readFile(join(process.cwd(),'live-page.cjs'))
    box=await Sandbox.create({name,image:'vercel/sandbox/node:24',region:'iad1',timeout:max,
      tags:{mode:tag,binding},persistent:false,ports:[],resources:{vcpus:2},
      networkPolicy:{allow:['archive.ubuntu.com','security.ubuntu.com']},signal})
    if(!owns(box))return denied
    let ready=false
    try{
      if(box.status!=='running')return denied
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

      await box.writeFiles([{path:'live-page.cjs',content},{path:'target.json',
        content:Buffer.from(JSON.stringify({url:job.url,board:reviewedBoard,digest:reviewedQuestions}))}],{signal})
      await box.updateNetworkPolicy({allow:['job-boards.greenhouse.io','job-boards.cdn.greenhouse.io','www.google.com','www.recaptcha.net','www.gstatic.com']},{signal})
      await box.runCommand({cmd:'node',args:['live-page.cjs'],detached:true,signal})
      const first=await live(box,signal,true)

      if(first.state!=='ready')return first
      const next=await live(box,signal)
      if(next.state!=='ready')return next
      if(next.frame!==first.frame)return denied
      await box.writeFiles([{path:'connected',content:Buffer.from('ready')}],{signal})
      ready=true
      return next
    }finally{if(!ready)await stop(box).catch(()=>{})}
  }catch{return denied}
}

// Practice VMs are permanently separate from attended application workers.
// Every request must first authenticate to Ascend as the original participant.
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {submissionHold} from './submission-pause.mjs'
import {receiptSyncHold} from './recovery-policy.mjs'

const tag='ascend-preview-v1',max=900000
const denied=Object.freeze({state:'unavailable'})
const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
const pixel=(n,size)=>Number.isInteger(n)&&n>=0&&n<size
async function stop(b){
  await b.stop({signal:AbortSignal.timeout(8000)})
  return {state:'closed'}
}
async function pulse(box,signal){
  const raw=await box.readFileToBuffer({path:'practice.json'},{signal})
  if(!raw)return null
  if(raw.length>301000)throw Error()
  const {seq,state,image,frame,width,height,at}=JSON.parse(raw)
  if(!Number.isSafeInteger(seq)||seq<1||!Number.isSafeInteger(at)||Math.abs(Date.now()-at)>4500)throw Error()
  if(state==='complete')return {seq,result:{state}}
  if(state!=='prompt'||!hex(frame)||width!==960||height!==600||typeof image!=='string'||
    image.length>300000||!/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(image))throw Error()
  const jpeg=Buffer.from(image,'base64')
  if(jpeg.toString('base64')!==image||jpeg.length<128||jpeg.readUInt16BE(jpeg.length-2)!==0xffd9)throw Error()
  return {seq,result:{state,image,frame,width,height}}
}
async function live(box,signal,first,old){
  let last
  for(let i=0;i<(first?50:10);i++){
    const next=await pulse(box,signal)
    if(next&&(next.result.frame!==old||next.result.state==='complete')){
      if(last&&next.seq>last.seq&&last.result.frame===next.result.frame&&
         last.result.state===next.result.state&&last.result.image===next.result.image)return next.result
      last=next
    }
    await sleep(430,undefined,{signal})
  }
  return denied
}
export async function privateBrowser(options){
  try{
    if(!submissionHold||!receiptSyncHold||!options)return denied
    const {mode,binding,frame,x,y}=options
    const click=mode==='click'
    if(!hex(binding)||!['open','read','click','close'].includes(mode)||
       Object.keys(options).sort().join()!==(click?'binding,frame,mode,x,y':'binding,mode')||
       click&&(!hex(frame)||!pixel(x,960)||!pixel(y,600)))return denied
    const {Sandbox}=await import('@vercel/sandbox')
    const signal=AbortSignal.timeout(mode==='open'?70000:16500)
    const prefix='ascend-preview-'+binding.slice(0,40)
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
      if(box.status==='stopped')return mode==='open'||click?denied:{state:'inactive'}
      if(box.status!=='running')return denied
      if(mode==='close')return await stop(box)
      const seal=await box.readFileToBuffer({path:'offline'},{signal})
      if(seal?.toString()!=='sealed')return click?denied:{state:'starting'}
      const result=await live(box,signal,false)
      if(!click)return result
      if(result.state!=='prompt'||result.frame!==frame)return denied
      // Atomic create prevents two tabs racing for a frame. Only this fixed
      // program can run. No user value is interpolated into a command.
      const ack=await box.runCommand({cmd:'node',args:['-e',
        "const fs=require('node:fs'),p=process.argv[1];fs.writeFileSync(p,process.argv[2],{flag:'wx'});fs.linkSync(p,p+'.json')",
        'input-'+frame,JSON.stringify({frame,x,y})],signal})
      if(ack.exitCode!==0)return denied
      return await live(box,signal,false,frame)
    }
    if(mode!=='open')return click?denied:{state:'inactive'}
    const content=await readFile(join(process.cwd(),'private-page.cjs'))
    box=await Sandbox.create({name,image:'vercel/sandbox/node:24',region:'iad1',timeout:max,
      tags:{mode:tag,binding},persistent:false,ports:[],resources:{vcpus:2},
      networkPolicy:{allow:['registry.npmjs.org']},signal})
    if(!owns(box))return denied
    let ready=false
    try{
      if(box.status!=='running')return denied
      const installed=await box.runCommand({cmd:'npm',args:['install','--ignore-scripts','--no-audit','--no-fund',
        '--fetch-retries=1','puppeteer-core@26.1.0','@sparticuz/chromium@158.0.1'],signal})
      if(installed.exitCode!==0)return denied
      await box.updateNetworkPolicy('deny-all',{signal})
      await box.writeFiles([{path:'private-page.cjs',content}],{signal})
      await box.runCommand({cmd:'node',args:['private-page.cjs'],detached:true,signal})
      const result=await live(box,signal,true)
      if(result.state!=='prompt')return denied
      await box.writeFiles([{path:'offline',content:Buffer.from('sealed')}],{signal})
      ready=true
      return result
    }finally{if(!ready)await stop(box).catch(()=>{})}
  }catch{return denied}
}

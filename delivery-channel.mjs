// Private one-run management transport. No control messages, applicant
// values or receipt records are accepted from the public viewer port.
import {setTimeout as sleep} from 'node:timers/promises'
import {randomBytes} from 'node:crypto'
import {readFile,writeFile,rename,unlink} from 'node:fs/promises'

const root='/dev/shm/ascend-'
const stop=()=>{throw Error('Delivery stopped')}
const key=()=>randomBytes(24).toString('hex')
const known=id=>typeof id==='string'&&/^[a-f0-9]{48}$/.test(id)
const currentTime=at=>Number.isSafeInteger(at)&&Math.abs(Date.now()-at)<8500
const bytes=value=>Buffer.from(JSON.stringify(value))
const path=file=>root+file
const fields=(row,names)=>row&&Object.keys(row).sort().join()===names
export function workerChannel(run,current){
  if(!known(run))stop()
  let seq=0,busy=false,lost=false
  const alive=()=>!lost&&current()===true
  async function send(file,value){
    if(!alive())stop()
    await writeFile(path(file+'.tmp'),bytes(value),{mode:0o600})
    await rename(path(file+'.tmp'),path(file))
  }
  async function request(type,value=null,verify){
    if(busy||!alive()){lost=true;stop()}
    busy=true
    try{
      const id=key(),n=++seq
      await send('event',{run,id,n,type,value,at:Date.now()})
      if(type==='result')return
      let challenged=false
      while(alive()){
        const name=path('decision-'+id+(challenged?'-final':''))
        const data=await readFile(name).catch(e=>{if(e.code!=='ENOENT')stop()})
        if(!data){await sleep(40);continue}
        if(data.length>180000)stop()
        let reply
        try{reply=JSON.parse(data)}catch{await sleep(35);continue}
        await unlink(name)
        if(!alive()||!fields(reply,'at,id,n,run,value')||reply.run!==run||reply.n!==n||
           reply.id!==id||!currentTime(reply.at))stop()
        if(reply.value==='verify'){
          if(challenged||type!=='upload'||typeof verify!=='function'||await verify()!==true||!alive())stop()
          challenged=true
          await send('verified-'+id,{run,id,n,at:Date.now()})
          continue
        }
        if(type==='upload'&&!challenged)stop()
        if(type!=='attached'&&reply.value!==true)stop()
        return reply.value
      }
      stop()
    }catch{lost=true;stop()}finally{busy=false}
  }
  return {request,alive}
}

// Accept only fixed stage codes on the private channel. Never interpolate
// worker data into the service log or return diagnostic fields to the viewer.
const stages=new Set([
  'employer_verification','viewer_disconnected','resource_timeout','before_city_lookup',
  'city_response','city_selection','form_answers','form_readback','confirmation',
  'attachment_authorization','attachment_body','attachment_expired','attachment_fields',
  'attachment_headers','attachment_input','attachment_key','attachment_location',
  'attachment_network','attachment_origin','attachment_parts','attachment_recheck',
  'attachment_redirect','attachment_reference','attachment_replay','attachment_response',
  'attachment_setup','attachment_status','attachment_timeout','attachment_type',
  'attachment_unreadable','attachment_verification','attachment_xml',
  'application_authorization','application_authorization_timeout','application_click_failed',
  'application_button_scrolling','application_hover_lost','application_target_timeout',
  'application_button_blocked','application_button_disabled','application_button_moving',
  'application_click_multiple','application_click_off_target','application_click_missed','application_email','application_expired','application_form_changed',
  'application_invalid','application_login','application_payload','application_preflight_timeout',
  'application_request','application_request_timeout','application_response','application_verification'
])
const report=stage=>console.warn('Greenhouse delivery stopped',stage)

// An acknowledgement is valid for one exact step in one sandbox. The
// live guard stays in the Ascend process, including the upload recheck.
export async function coordinate({box,run,packet,guard,viewer,progress,grant,current,signal}){
  const ready=()=>!signal.aborted&&current()===true
  const requireLive=()=>{if(!ready())stop()}
  const read=async(file,max)=>{
    requireLive()
    const buffer=await box.readFileToBuffer({path:path(file)},{signal})
    requireLive()
    if(!buffer)return null
    if(buffer.length>max)stop()
    return JSON.parse(buffer)
  }
  const steps=['ready','attached','form','fill','answers','upload','attachedFile','checking','application']
  let n=0,previous='',lastGrant=0,mayHaveSent=false
  const renew=async()=>{
    requireLive()
    const now=performance.now()
    if(lastGrant&&now-lastGrant>20000)stop()
    if(lastGrant&&now-lastGrant<9000)return
    const ticket=await grant()
    requireLive()
    if(await viewer(ticket)!==true)stop()
    requireLive()
    lastGrant=now
  }
  let phase='channel_start'
  try{
    return await exchange()
  }catch(error){
    report(phase)
    throw error
  }
  async function exchange(){
    for(;;){
      requireLive()
      if(lastGrant)await renew()
      const event=await read('event',84000)
      if(!event||event.n===n&&event.id===previous){await sleep(120,undefined,{signal});continue}
      if(!fields(event,'at,id,n,run,type,value')||event.run!==run||!known(event.id)||
         event.n!==n+1||event.id===previous||!currentTime(event.at))stop()
      const {type,value,id}=event
      if(type==='result'){
        if(value?.reason==='confirmed'){
          if(!mayHaveSent||n!==steps.length||value.receiptVerified!==true||value.letter!==false||
             value.contact?.length!==4||value.responses?.length!==6)stop()
          return value
        }
        report(stages.has(value?.stop)?value.stop:phase)
        return {reason:!mayHaveSent&&['unverified','verification','changed','login','questions','closed'].includes(value?.reason)?
          value.reason:'uncertain'}
      }
      if(type!==steps[n]||value!==null)stop()
      phase='channel_'+steps[n]
      previous=id
      n++
      const reply=async(data,final=false)=>{
        requireLive()
        const content=bytes({run,n,id,at:Date.now(),value:data})
        await box.writeFiles([{path:path('decision-'+id+(final?'-final':'')),content,mode:0o600}],{signal})
        requireLive()
      }
      if(type==='ready')await renew()
      else if(type==='attached'){
        if(!guard.preparing())stop()
        await guard()
        if(!guard.preparing())stop()
        await reply(packet)
        continue
      }else if(type==='fill'){
        if(await guard.beforeFill()!==true||!guard.preparing())stop()
      }else if(type==='upload'){
        let checked=false,entered=false
        const verify=async()=>{
          if(entered||!ready())stop()
          entered=true
          await reply('verify')
          const start=performance.now()
          while(ready()&&performance.now()-start<4400){
            const proof=await read('verified-'+id,256)
            if(proof){
              if(!fields(proof,'at,id,n,run')||proof.run!==run||proof.n!==n||proof.id!==id||!currentTime(proof.at))stop()
              checked=true
              return true
            }
            await sleep(65,undefined,{signal})
          }
          stop()
        }
        if(!guard.preparing()||await guard.beforeUpload(ready,verify)!==true||!checked||!guard.budget.canSend())stop()
        phase='channel_upload_reply'
        await reply(true,true)
        phase='channel_after_upload'
        continue
      }else if(type==='application'){
        if(!guard.budget.canSend()||![true,undefined].includes(await guard.beforeApplication())||!guard.budget.canSend())stop()
        mayHaveSent=true
      }else if(await progress(type==='attachedFile'?'attached':type)!==true)stop()
      await reply(true)
    }
  }
}

import {viewerOrigin} from './viewer-state.mjs'
// One same-origin response per already authorized send. No reusable browser
// handle, control endpoint, saved frames, or alternate delivery route.
export const media='application/x-ndjson'
export const stages=['opening','form','answers','attached','checking']
export const captions=[
  'Opening the reviewed application in Ascend’s browser…',
  'Form checked. Filling your answers and contact details…',
  'Answers verified. Preparing your résumé…',
  'Résumé attached. Checking the completed form…',
  'Résumé uploaded. Waiting for Greenhouse to start the application request. Do not resend.'
]
export const pictureLimit=360000
export function validFrame(stage,image){
  return image===undefined||(['answers','attached'].includes(stage)&&typeof image==='string'&&
    image.length<=pictureLimit&&image.length%4===0&&/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(image))
}
export async function readCompletion(response,show,onViewer=null,retire=null){
  const fail=()=>{throw Error('Check the original application record. Do not resend.')}
  if(response.status!==200||!response.body)return fail()
  const reader=response.body.getReader()
  let next=0,result,buffer='',bytes=0
  let origin,retired=false
  const used=new Set()
  const decoder=new TextDecoder('utf-8',{fatal:true})
  try{
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      bytes+=value.length
      if(bytes>2*pictureLimit+4096)fail()
      buffer+=decoder.decode(value,{stream:true})
      for(;;){
        const at=buffer.indexOf('\n')
        if(at<0)break
        if(result||at===0)fail()
        const row=JSON.parse(buffer.slice(0,at))
        buffer=buffer.slice(at+1)
        if(retired&&row.type!=='result')fail()
        if(row.type==='retired'){
          if(!origin||!retire||Object.keys(row).length!==1)fail()
          retired=true
          retire()
        }else if(row.type==='viewer'){
          if(!onViewer||Object.keys(row).sort().join()!=='origin,ticket,type'||
            !viewerOrigin(row.origin)||(origin?origin!==row.origin:next!==1)||
            typeof row.ticket!=='string'||!/^[a-f0-9]{64}$/.test(row.ticket)||
            used.size>=16||used.has(row.ticket))fail()
          origin=row.origin
          used.add(row.ticket)
          if(onViewer(origin,row.ticket)!==true)fail()
        }else if(row.type==='result'){
          if(onViewer&&row.reason==='confirmed'&&!retired)fail()
          if(row.status===200&&row.reason==='confirmed'&&next!==stages.length)fail()
          if(![200,202,409,422,423,503].includes(row.status)||
            typeof row.reason!=='string'||!['confirmed','uncertain','pending','stopped'].includes(row.reason)||
            row.reason==='confirmed'&&row.status!==200||
            row.status===422&&(next>3||row.preclaim!==true))fail()
          result={status:row.status,reason:row.reason,preclaim:row.status===422}
          if(typeof row.detail==='string'&&row.reason!=='confirmed'&&row.detail!=='verified')result.detail=row.detail
          if(row.reason==='confirmed'&&row.trackingPending===true)result.trackingPending=true
          if('verificationRequired' in row){
            if(!result.preclaim||row.reason!=='stopped'||row.verificationRequired!==true)fail()
            result.verificationRequired=true
          }
        }else{
          if(onViewer&&(row.image!==undefined||next&&!origin))fail()
          if(row.type!=='step'||next>=stages.length||row.stage!==stages[next]||!validFrame(row.stage,row.image))fail()
          show({number:next+1,label:captions[next],image:row.image})
          next++
        }
      }
    }
    if(buffer+decoder.decode()||!result)fail()
    return result
  }catch{
    void reader.cancel().catch(()=>{})
    return fail()
  }finally{reader.releaseLock()}
}

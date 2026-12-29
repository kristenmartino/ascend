import {reviewedRenderer} from './greenhouse-packet.mjs'
// Server only. The stream can carry short-lived tickets, never a session URL
// supplied by the client, an answer, a frame, a document or a control command.
import {senderCallbacks} from './sender-callbacks.mjs'
import {viewerOrigin} from './viewer-state.mjs'
import {boardMatches,reviewedQuestions} from './greenhouse-menus.mjs'
import {currentProof} from './screening.mjs'
import {receiptSyncHold} from './recovery-policy.mjs'

export function attendedSender(deliver,authorize){
  let used=false
  const submit=async(packet,guard,progress,stream)=>{
    if(used)throw Error('Delivery unavailable')
    used=true
    const {target,docs,twoStep}=packet
    if(!receiptSyncHold||twoStep!==true||(packet.reviewed?!reviewedRenderer(packet):target.provider!=='greenhouse'||
      !boardMatches(target.url)||target.screen?.digest!==reviewedQuestions||target.screen.letter!==false||
      target.screen.answers?.length!==6||docs.version!==2||docs.url!==target.url||docs.reqId!=='105'||
      docs.coverLetter!=='')||typeof stream!=='function')throw Error('Delivery unavailable')
    const preparing=guard.preparing
    let ended=false,renewing=false,origin,until=0
    const current=()=>{
      if(!ended&&stream.current()===true&&currentProof(target.screen)&&
        (origin?performance.now()<until:preparing===guard.preparing&&preparing()===true))return true
      ended=true
      return false
    }
    const viewer=async message=>{
      if(renewing||!current()||!message||Object.keys(message).sort().join()!=='origin,ticket'||
        !viewerOrigin(message.origin)||origin&&origin!==message.origin){ended=true;return false}
      renewing=true
      const expiry=performance.now()+22000
      try{
        if(await authorize(false)!==true||!current()||performance.now()>=expiry||
          stream(message)!==true)throw Error()
        origin=message.origin
        until=expiry
        return true
      }catch{ended=true;return false}
      finally{renewing=false}
    }
    viewer.current=current
    // The journal may still be committing after the worker closes. Remove
    // the private frame without losing the authenticated result stream.
    viewer.retire=()=>{
      if(!ended&&origin)stream.retire()
      ended=true
    }
    const active=()=>current()&&!!origin
    const worker=senderCallbacks(guard,active)
    // The worker requests the packet only after its first authenticated
    // frame. Revalidate the still-unused permission at that boundary.
    let transferred=false
    const transfer=async()=>{
      if(transferred||!active()||!worker.guard.preparing())throw Error('Transfer held')
      transferred=true
      if(await authorize(true)!==true||!active())throw Error('Transfer held')
      await worker.guard()
    }
    const gate=Object.freeze(Object.assign(transfer,worker.guard))
    const update=stage=>{
      if(active()&&progress(stage)===true)return true
      ended=true
      return false
    }
    try{
      if(!current()||await authorize(true)!==true||!current())throw Error('Delivery unavailable')
      return await deliver(packet,gate,update,viewer)
    }finally{viewer.retire()}
  }
  submit.verifiesGreenhouseTwoStep=true
  return submit
}

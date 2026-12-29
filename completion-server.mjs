import {reviewedRenderer} from './greenhouse-packet.mjs'
import {viewerOrigin} from './viewer-state.mjs'
import {media,stages,validFrame} from './completion-view.mjs'
import {boardMatches,reviewedQuestions} from './greenhouse-menus.mjs'

// Called only after the owner, single-use scope and exact release have been
// validated. The original service alone can reserve, upload, send and commit.
export async function completeInView(res,submit,deliver){
  let next=0,finished=false
  res.setHeader('Content-Type',media+'; charset=utf-8')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cache-Control','private, no-store, no-transform')
  res.status(200)
  const write=row=>{
    if(res.destroyed||res.writableEnded||finished)return false
    try{res.write(JSON.stringify(row)+'\n');return true}catch{return false}
  }
  let started=false,origin,broken=false
  const tickets=new Set()
  function stream(value){
    const {origin:host,ticket}=value||{}
    if(!stream.current()||!started||!viewerOrigin(host)||origin&&host!==origin||
      !origin&&next!==1||typeof ticket!=='string'||!/^[a-f0-9]{64}$/.test(ticket)||
      tickets.size>=16||tickets.has(ticket)){
      broken=true
      return false
    }
    origin=host
    tickets.add(ticket)
    if(!write({type:'viewer',origin,ticket}))broken=true
    return !broken
  }
  stream.current=()=>!finished&&!broken&&!res.destroyed&&!res.writableEnded
  stream.retire=()=>{
    if(origin&&stream.current())write({type:'retired'})
    broken=true
  }
  function update(stage,image){
    if(!stream.current()||origin&&image!==undefined||stages[next]!==stage||!validFrame(stage,image))return false
    next++
    return write({type:'step',stage,image})
  }
  if(!update('opening'))return
  const sender=async(packet,guard)=>{
    if(started||!packet.twoStep||(packet.reviewed?!reviewedRenderer(packet):packet.target.provider!=='greenhouse'||!boardMatches(packet.target.url)||
      packet.target.screen?.letter!==false||packet.target.screen.digest!==reviewedQuestions||
      packet.target.screen.answers?.length!==6)||next!==1||res.destroyed||finished)throw Error('Stopped')
    started=true
    return submit(packet,guard,update,stream)
  }
  sender.verifiesGreenhouseTwoStep=submit.verifiesGreenhouseTwoStep===true
  let final
  try{
    const result=await deliver(sender)
    const status=result.status
    const reason=status===200&&result.reason==='confirmed'&&next===stages.length?'confirmed':
      status===202?'pending':status===200?'uncertain':'stopped'
    final={type:'result',status,reason,preclaim:status===422&&result.preclaim===true}
    if(reason!=='confirmed'&&typeof result.detail==='string'&&
        ['receipt','connection','changed','upload','verification','questions','form','closed','moving','prior','locked','session','expired','stale','history','held','duplicate'].includes(result.detail))
      final.detail=result.detail
    if(reason==='confirmed'&&result.detail==='tracking')final.trackingPending=true
    if(final.preclaim&&result.verificationRequired===true)final.verificationRequired=true
  }catch{final={type:'result',status:409,reason:'stopped'}}
  write(final)
  finished=true
  if(!res.destroyed&&!res.writableEnded)res.end()
}

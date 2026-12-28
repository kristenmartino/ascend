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
  function update(stage,image){
    if(stages[next]!==stage||!validFrame(stage,image))return false
    next++
    return write({type:'step',stage,image})
  }
  if(!update('opening'))return
  const sender=async(packet,guard)=>{
    if(!packet.twoStep||packet.target.provider!=='greenhouse'||!boardMatches(packet.target.url)||
      packet.target.screen?.letter!==false||packet.target.screen.digest!==reviewedQuestions||
      packet.target.screen.answers?.length!==6||next!==1||res.destroyed||finished)throw Error('Stopped')
    return submit(packet,guard,update)
  }
  sender.verifiesGreenhouseTwoStep=submit.verifiesGreenhouseTwoStep===true
  let final
  try{
    const result=await deliver(sender)
    const status=result.status
    const reason=status===200&&result.reason==='confirmed'&&next===stages.length?'confirmed':
      status===202?'pending':status===200?'uncertain':'stopped'
    final={type:'result',status,reason,preclaim:status===422&&result.preclaim===true}
    if(final.preclaim&&result.verificationRequired===true)final.verificationRequired=true
  }catch{final={type:'result',status:409,reason:'stopped'}}
  write(final)
  finished=true
  if(!res.destroyed&&!res.writableEnded)res.end()
}

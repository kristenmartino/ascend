import {sha,training,ready} from './signed-materials.mjs'

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
export function eligibleReview({packet,state,conflict}){
  return !conflict&&packet.source===training.source&&packet.draft.resume.sha256===training.pdf&&
    state.revision===8&&state.parentRevision===2&&
    Number.isSafeInteger(state.approval?.at)&&state.approval.at>0&&
    typeof state.approval.digest==='string'&&/^[a-f0-9]{64}$/.test(state.approval.digest)&&
    ready(state.answers,[true,true,true])
}
export async function comparePublicForm(entry,readCurrent,request){
  const {packet,state}=entry
  const unchanged=current=>current&&eligibleReview(current)&&same(current.state.approval,state.approval)&&
    same(current.state.answers,state.answers)&&same(current.packet.draft,packet.draft)&&
    same(current.packet.options,packet.options)&&current.packet.notice===packet.notice
  if(!eligibleReview(entry)||!unchanged(await readCurrent()))throw Error('Review changed')
  // Only a public destination crosses the boundary to the authenticated lookup.
  const report=await request(packet.draft.destination)
  const tidy=s=>s.trim().replace(/\s+/g,' ')
  const questions=packet.draft.questions.map((q,i)=>[tidy(q.prompt),packet.options[i].map(tidy)])
  const expected=await sha(JSON.stringify([tidy(packet.draft.role),questions,tidy(packet.notice)]))
  if(report?.prompts!==expected||!Number.isSafeInteger(report.checkedAt)||!unchanged(await readCurrent()))
    throw Error('Comparison unavailable')
  return report.checkedAt
}

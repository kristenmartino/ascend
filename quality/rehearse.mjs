// Reproducible synthetic exercise only. Never read a workspace or a personal profile.
import cases from './cases.json' with {type:'json'}
import profile from './fictional-candidate.json' with {type:'json'}
import {planDraft,compose} from '../tailor.mjs'
import {draftAnswers} from '../answer-drafts.mjs'
import {prepare,renderPackage} from './package.mjs'
import {writerPacket} from './desktop.mjs'

export async function rehearse(){
  const baseline=[],packets=[],previews=[],failures=[]
  for(const {id,job,questions} of cases){
    const doc=compose(profile,job,planDraft(profile,job))
    const report=await draftAnswers({...job,resume:doc.resume},{
      screen:true,questions:questions.map(q=>({...q,kind:'textarea',choices:[]})),
      answers:questions.map(()=>''),origins:{}},profile)
    baseline.push({id,arm:'A',resume:doc.resume,coverLetter:doc.coverLetter,answers:report.answers})
    try{
      const ctx=prepare({profile,job,questions})
      packets.push({id,...writerPacket(ctx)})
      previews.push({id,...renderPackage(ctx)})
    }catch(e){failures.push({id,message:e.message})}
  }
  return {baseline,packets,previews,failures}
}

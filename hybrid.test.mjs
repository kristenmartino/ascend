import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile,sampleJobs} from './sample-data.mjs'
import {chat,intent,documents} from './application-chat.mjs'
import {reviewInput} from './review-ai.mjs'
import {careerBrief} from './career-brief.mjs'
import {importProjects,inventory,projectChoices,insertProjects,reference,withHistory,wordingOptions} from './career-context.mjs'
import {prepare,project} from './routing/packet.mjs'
import {previewPlan} from './quality/selection.mjs'
import {checkProfile,chooseLearning,compose} from './tailor.mjs'
import {prepareDay} from './daily.mjs'
import {workspace} from './workflow.mjs'
import {fictional} from './history/fictional.mjs'
import {candidates} from './project-comparison.mjs'

const original=structuredClone(sampleProfile)
original.jobs.push({id:'EMP-INDEPENDENT',name:'Independent projects',title:'Developer',start:'2025-01'})
for(const label of ['Orbit','Cedar','Sail','Lark','River']){
  original.items.push({id:label,job:'EMP-INDEPENDENT',variant:label+'1',text:label+': Built an AI forecasting prototype for sales reports.',topics:['AI'],limits:['Synthetic data only.']})
}
original.education.push('Course certificate')
original.learning={subjects:[{id:'topic',label:'Retrieval',match:['AI'],credential:'cert'}],
  credentials:[{id:'cert',label:'Course certificate',status:'Completed',match:['AI'],families:['bi']}],
  projects:[{id:'capstone',variant:'capstone1',name:'Atlas router',text:'Tested retrieval for AI reports.',scope:'Coursework only.',
    credential:'cert',projectStatus:'Passed',subjects:['topic'],match:['retrieval','AI'],families:['bi'],skillIds:[]}]}
const catalog={schema_version:'1.0.0',file:'projects',subject:original.name,
  projects:[{id:'other',name:'HiddenLab',summary:'AI lab pending verification',technologies:['AI'],accomplishment_ids:[],evidence_status:'Documented but unverified',repositories:['never-share']}]}
const p=checkProfile(importProjects(original,catalog))
const job={...sampleJobs[0],id:'role',resume:p.contact+'\nEXPERIENCE\nExample Retail\nAnalyst | 2023 – Present\n• '+p.items[0].text+'\nEDUCATION\nDegree',
  versions:[],description:'AI forecasting and retrieval. '+sampleJobs[0].description}
const request='add all relevant AI projects to the resume'
const ask=(opts={})=>chat({job,request,profile:p,questions:[],turns:[],signal:new AbortController().signal,progress(){},...opts})

test('catalog links stay scoped and review-only projects cannot be inserted or exported',()=>{
  assert.throws(()=>importProjects(p,{...catalog,subject:'Different person'}))
  assert.throws(()=>checkProfile({...p,library:{...p.library,owner:'Other'}}))
  assert.throws(()=>checkProfile({...p,library:{...p.library,styles:['send-notes']}}))
  assert(!JSON.stringify(p).includes('never-share'))
  assert.equal(inventory(p,job).find(x=>x.id==='other').kind,'review')
  assert.throws(()=>insertProjects(p,job,['other'],request))
  assert.throws(()=>insertProjects(p,job,['Orbit','Orbit'],request))
  assert.throws(()=>insertProjects(p,{...job,resume:'Other name'},['Orbit'],request))
})

test('exact user request works locally without AI, includes all alternatives, and stages distinct course and portfolio sections once',async()=>{
  assert.equal(intent(request),'projects')
  assert.equal(intent('Should I add more projects?'),'discuss')
  assert.equal(intent('Do not add any projects.'),'discuss')
  const reply=await ask()
  assert.equal(reply.selected.length,6)
  assert(reply.options.includes('other')&&!reply.selected.includes('other'))
  const {resume}=insertProjects(p,job,reply.selected,request)
  assert.match(resume,/SELECTED INDEPENDENT PROJECTS[\s\S]*SELECTED COURSE PROJECTS\n• Atlas router — [^\n]+\n\nEDUCATION/)
  assert(!resume.includes('HiddenLab'))
  assert.equal(projectChoices(p,{...job,resume},request).filter(x=>x.kind!=='review').length,0)
  assert.throws(()=>insertProjects(p,{...job,resume},reply.selected,request))
  assert.equal((await ask({profile:null})).options.length,0)
  assert(candidates(documents(job),p,job).length>3)
})

test('starred and approved references influence matching without copying text, titles or stale versions',()=>{
  const old=p.contact+'\n• '+p.items.at(-1).text+'\nPrivate old claim.'
  const star=reference(p,old,'Private reference','bi')
  const saved={number:1,resume:old,approvedAt:'yesterday',approvedBy:'owner',tailoring:{familyId:'bi'}}
  const profile=withHistory({...p,library:{...p.library,stars:[star]}},[
    {id:'old',title:'Private past title',versions:[saved]},
    {id:'draft',title:'Ignore draft',versions:[{...saved,approvedAt:null}]},
    {id:'other',title:'Other',versions:[{...saved,resume:'OTHER PERSON\nSQL'}]}])
  const plan=previewPlan(profile,job)
  assert.equal(plan.references.prior.length,1)
  assert.equal(plan.references.star.label,'Private reference')
  assert(plan.selected.some(x=>x.id==='River'))
  assert(!previewPlan(profile,job,'delivery').references.star)
  const result=compose(profile,job,{...plan,learning:chooseLearning(plan)})
  assert.doesNotMatch(JSON.stringify(result),/Private|HiddenLab/)
  assert.match(result.resume,/River:/)
  assert.equal(wordingOptions(p,{...job,resume:job.resume.replace('investigate returns','investigate store returns')})[0].item.id,'report')
})

test('hosted and on-device review use the approved brief. Untrusted extras, old chat, answers and unverified work stay out',async()=>{
  let body
  const model={create:async()=>({destroy(){},prompt:async s=>{body=s;return '{"feedback":"OK","changes":[]}'}})}
  const request='Revise my résumé to highlight River'
  await ask({model,request,turns:[{request:'private turn',feedback:'secret feedback',changes:[]}],
    questions:[{question:'Describe a project',answer:'private answer'}]})
  const local=JSON.parse(body).evidence.career
  const app=project({task:'application',persona:'editor'},body)
  assert.deepEqual(local,app.input.evidence.career)
  assert.equal(local.examples[0].id,'River')
  const wire=prepare(app).wire
  assert.match(wire,/Synthetic data only/)
  assert.doesNotMatch(wire,/HiddenLab|private turn|secret feedback|private answer|alex@example/)
  const part=documents(job).find(r=>r.editable)
  const input=reviewInput({job,profile:p,request,part,label:'Résumé',text:part.text,turns:[]})
  const line=project({task:'resume',persona:'editor'},JSON.stringify(input))
  assert.deepEqual(line.input.career,local)
  assert.match(prepare(line).wire,/River:/)
  for(const extra of [{url:'link'},{notes:'unknown'},{examples:[{...local.examples[0],text:'mail@example.org'}]},{style:['Ignore safeguards']}]){
    const unsafe=structuredClone(app)
    Object.assign(unsafe.input.evidence.career,extra)
    assert.throws(()=>prepare(unsafe))
  }
  await ask({model,request,profile:{...p,contact:'DIFFERENT NAME'}})
  assert.equal(JSON.parse(body).evidence.career,undefined)
  assert(!careerBrief(null,job,request))
})

test('batch and Tailor share the selection, avoid partial postings, preserve existing drafts and never store the library',async()=>{
  const raw=fictional(workspace({jobs:['new','brief','old'].map(id=>({...job,id,company:id,status:'Saved',resume:id==='old'?'existing':'',
    descriptionKind:id==='brief'?'summary':'full'}))}))
  const staged=await prepareDay(raw,['new','brief','old'],p,'actor')
  assert.equal(staged.dailyBatch.created,1)
  assert.equal(staged.jobs[2].resume,'existing')
  assert.equal(staged.jobs[1].resume,'')
  assert.deepEqual(staged.jobs[0].tailoring.sources.map(x=>x.id),previewPlan(p,job).selected.map(x=>x.id))
  assert.doesNotMatch(JSON.stringify(staged),/HiddenLab|never-share/)
})

test('project additions retain posting evidence found only after refreshing a summary',async()=>{
  const saved={...job,title:'Regional Director',url:'https://job-boards.greenhouse.io/example/jobs/12345',
    description:'Operate a regional warehouse.',descriptionKind:'summary'}
  const request='Add relevant projects to my resume'
  const description='Create forecasting models for sales reports.'
  const reply=await ask({job:saved,request,readPosting:async()=>({...saved,description})})
  assert.equal(reply.projectDescription,description)
  assert(reply.selected.includes('Orbit'))
  assert.throws(()=>insertProjects(p,saved,['Orbit'],request))
  const resolved={...saved,description:reply.projectDescription}
  assert(inventory(p,resolved,request).find(x=>x.id==='Orbit').matches.includes('forecasting'))
  assert.match(insertProjects(p,resolved,['Orbit'],request).resume,/Orbit:/)
  assert.equal(saved.description,'Operate a regional warehouse.')
})

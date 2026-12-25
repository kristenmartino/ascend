import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile as p,sampleJobs} from './sample-data.mjs'
import {addFoundations,foundation} from './foundations.mjs'
import {checkProfile,compose,chooseLearning,writingInput} from './tailor.mjs'
import {previewPlan} from './quality/selection.mjs'
import {prepare} from './quality/package.mjs'
import {previewProfile} from './career-profile.mjs'
import {prepareDay} from './daily.mjs'
import {workspace} from './workflow.mjs'
import {fictional} from './history/fictional.mjs'

const [job,other]=sampleJobs
const body=[p.contact,'BI Developer','EXPERIENCE',p.items[1].text,p.items[0].text,'SKILLS','SQL','Old unsupported claim 9999'].join('\n')
const load=()=>foundation(p,body,'Implementation Consultant.docx')
const draft=(profile,plan)=>compose(profile,job,{...plan,learning:chooseLearning(plan)})
test('categorize from content, reject bad identity and avoid duplicating a normalized résumé',async()=>{
  const ref=await load()
  assert.equal(ref.family,'bi')
  assert.deepEqual(ref.exact,['accuracy','report'])
  assert.doesNotMatch(JSON.stringify(ref),/9999|@|Consultant/)
  const once=addFoundations(p,[ref,await foundation(p,body.toUpperCase())])
  assert.equal(once.library.stars.length,1)
  assert.equal(addFoundations(once,[ref]),once)
  const next=addFoundations(once,[await foundation(p,body+' alternate')])
  assert.deepEqual(next.library.stars.map(x=>x.revision),[1,2])
  assert.equal(previewPlan(next,job).references.star.revision,2)
  assert.throws(()=>checkProfile({...once,library:{...once.library,stars:[{...ref,revision:1,exact:['unknown']}]}}))
  await assert.rejects(foundation(p,body.replace('ALEX','OTHER')))
  await assert.rejects(foundation(p,p.contact+'\nBI Developer\nIncorrect'))
  assert.equal(p.library,undefined)
})
test('close match preserves approved ordering, profile-only bypasses history, unrelated roles fall back',async()=>{
  const ref=await load(),profile=addFoundations(p,[ref])
  const plan=previewPlan(profile,job)
  assert.equal(plan.references.mode,'start')
  const result=draft(profile,plan)
  assert(result.resume.indexOf('Used SQL')<result.resume.indexOf('Built Power'))
  assert(result.resume.indexOf('SKILLS')>result.resume.indexOf('EXPERIENCE'))
  assert.equal(result.trace.foundation.matched,2)
  assert(!JSON.stringify([result,writingInput(job,plan)]).includes(ref.key))
  assert(!JSON.stringify([result,writingInput(job,plan)]).includes('9999'))
  assert.equal(previewPlan(profile,other).references.star,undefined)
  const manual={...profile,foundationChoice:{mode:'reference',index:0}}
  assert.equal(previewPlan(manual,other).references.star.key,ref.key)
  const off={...manual,references:[{...ref,job:'elsewhere'}],foundationChoice:{mode:'none'}}
  assert.deepEqual(draft(off,previewPlan(off,job)),draft({...p,version:off.version},previewPlan(p,job)))
  assert.doesNotThrow(()=>prepare({profile,job,allowedIds:['report','launch']}))
})
test('private profile round trip drops temporary choices, batch uses the same plan without private keys',async()=>{
  const ref=await load(),profile=addFoundations(p,[ref])
  let value
  const storage={getItem:()=>value,setItem:(_,v)=>value=v}
  previewProfile(storage,{profile:{...profile,foundationChoice:{mode:'none'}},revision:0})
  const stored=previewProfile(storage).profile
  assert.deepEqual(stored,profile)
  const input=fictional(workspace({jobs:[{...job,id:'new',status:'Saved',versions:[],resume:''}]}))
  const staged=await prepareDay(input,['new'],stored,'actor')
  assert.equal(staged.jobs[0].resume,draft(profile,previewPlan(profile,job)).resume)
  assert.equal(staged.jobs[0].tailoring.foundation.mode,'start')
  assert(!JSON.stringify(staged).includes(ref.key))
})

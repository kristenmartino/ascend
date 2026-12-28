import {responsibilities} from './duty-signals.mjs'
import {dutyEvidence,selectExamples} from './duty-evidence.mjs'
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

const labels=['Product Manager / Product Owner','AI Product Manager','AI Technical Product Manager',
  'AI Solutions Architect','Data Product Manager','Project Manager / Delivery Lead',
  'Data Analyst','Data Product Analyst','BI Analyst','Product Manager / Business Analyst']
function library(){
  // Equal content isolates the responsibility signals. Only the last reference
  // belongs to the other family, which the previous filter would eliminate.
  return addFoundations(p,labels.map((label,i)=>({label,key:String(i).padStart(64,'0'),
    family:i===9?'delivery':'bi',related:[],ids:['report','accuracy'],skills:[],exact:[],skillsLast:false})))
}
test('each of ten foundations can win for the same title and role family based on the posting',()=>{
  const profile=library()
  const duties=[
    'Own the product roadmap and prioritize the backlog. Run sprint planning as product owner.',
    'Define the product roadmap for generative AI, LLMs and model evaluation.',
    'Own the technical product roadmap for AI infrastructure, developer tools and APIs.',
    'Lead client technical discovery and AI solutions architecture. Build a proof of concept and technical demos.',
    'Define a product roadmap for data platforms with data engineering. Manage data governance.',
    'Own project management, implementation plans, milestones and cutover for onboarding.',
    'Analyze data using SQL and Python. Apply statistics to understand trends.',
    'Measure product analytics, customer retention, conversion rates and user behavior with SQL.',
    'Develop Power BI dashboards and reporting with semantic models and DAX.',
    'Gather business requirements, map workflows, document user stories, UAT and functional specifications.'
  ]
  for(const [i,description] of duties.entries()){
    const role={...job,title:'Senior Specialist',description}
    const plan=previewPlan(profile,role,'bi')
    assert.equal(plan.references.star?.label,labels[i],description)
    const reversed={...profile,library:{...profile.library,stars:profile.library.stars.toReversed()}}
    assert.equal(previewPlan(reversed,role,'bi').references.star?.label,labels[i])
  }
})
test('specialist titles keep their meaning in either order and duties can outweigh the title',()=>{
  const profile=library()
  const pick=(title,description)=>previewPlan(profile,{...job,title,description}).references.star?.label
  for(const title of ['Product Manager, AI','AI Product Manager','Product Manager']){
    assert.equal(pick(title,'Drive the roadmap for generative AI, model evaluation and machine learning.'),labels[1])
  }
  for(const title of ['Product Manager, Data Platform','Data Product Manager','Product Manager, Data']){
    assert.equal(pick(title,'Define the roadmap for data products and the data platform with data engineering.'),labels[4])
  }
  assert.equal(pick('Product Owner','Manage the product backlog, prioritize user stories and workflows, and lead sprint planning.'),labels[0])
  assert.equal(pick('Systems Analyst','Document workflows, data mapping, user stories and acceptance criteria for Salesforce.'),labels[9])
  assert.equal(pick('Pricing Analyst','Build pricing dashboards in Tableau and deliver monthly reporting.'),labels[8])
  assert.equal(pick('BI Analyst','Map Salesforce workflows, user stories, functional requirements and UAT.'),labels[9])
})
test('linked evidence breaks ties across families and daily preparation uses the winning plan privately',async()=>{
  const profile=library()
  const refs=profile.library.stars
  const first={...refs[0],label:'Consultant'}
  const last={...refs[9],label:'Consultant',ids:['launch','mapping']}
  const pair={...profile,library:{...profile.library,stars:[first,last]}}
  const role={...job,id:'fresh',title:'Specialist',status:'Saved',versions:[],resume:'',
    description:'Test order imports with branch managers before launch. Map order fields between two systems and document exceptions for customer support.'}
  assert.equal(previewPlan(pair,role,'bi').references.star.key,last.key)
  assert.equal(previewPlan(pair,{...role,description:job.description},'bi').references.star.key,first.key)
  const target={...role,description:'Gather business requirements. Map workflows, document user stories, UAT and functional specifications.'}
  refs[9].ids=['mapping','launch']
  const plan=previewPlan(profile,target)
  assert.equal(plan.references.star.label,labels[9])
  const staged=await prepareDay(fictional(workspace({jobs:[target]})),[target.id],profile,'actor')
  const expected=compose(profile,target,{...plan,learning:chooseLearning(plan)})
  assert.equal(staged.jobs[0].resume,expected.resume)
  assert.deepEqual(staged.jobs[0].tailoring.foundation,expected.trace.foundation)
  for(const ref of refs)assert(!JSON.stringify(staged).includes(ref.key))
})

test('distinguish product ownership from training tasks, partner teams and delivery',()=>{
  const profile=library()
  const pick=(title,description)=>previewPlan(profile,{...job,title,description},'bi').references.star?.label
  const integrations='Own the roadmap and backlog for partner APIs. '
  assert.equal(pick('Product Manager',integrations+'Partner with the AI team. Exposure to LLMs preferred.'),labels[0])
  assert.equal(pick('Product Manager',integrations+'Build an AI platform for LLM inference.'),labels[2])
  assert.equal(pick('Product Manager, AI training assessment','Document backlog decisions and product discovery for training data.'),labels[0])
  assert.equal(pick('AI Project Manager','Project management for AI deployments. Plan workstreams, schedules, adoption and handoff.'),labels[5])
  assert.equal(pick('Analytics Lead','Define requirements for data products. Run workshops on workflows and UAT.'),labels[4])
  assert.equal(pick('Product Lead','Own a roadmap and backlog. Write code for database integrations.'),labels[4])
  assert.equal(pick('Product Lead','Own a roadmap and backlog. Discuss database integrations.'),labels[0])
})

test('distinguish primary reporting work from administration, research and exclusions',()=>{
  const profile=library()
  const pick=(title,description)=>previewPlan(profile,{...job,title,description},'bi').references.star?.label
  const crm='Manage Salesforce workflows and reports in revenue operations. '
  assert.equal(pick('Revenue Operations Analyst',crm+'Validate key metrics and dashboards for forecast reviews and sales performance.'),labels[8])
  assert.equal(pick('Revenue Operations Analyst',crm+'Administer Salesforce and support quota and commission workflows.'),labels[9])
  assert.equal(pick('Analyst','Build dashboards to monitor KPIs. Support experimentation and SQL analysis.'),labels[8])
  assert.equal(pick('Analyst','Maintain reports in Tableau. Design Power BI dashboards.'),labels[8])
  assert.equal(pick('Analyst','This is not a BI role. Tableau dashboards and reports alone will not qualify. Use SQL for data mining.'),labels[6])
  assert.equal(pick('Analyst','Develop pricing models. Test pricing plans with statistics. Reports directly to finance.'),labels[6])
  assert.equal(pick('Customer Analytics','Automate reporting on trusted datasets. Develop self-service SQL tools.'),labels[7])
})

test('recognize BI professional summaries even with a different filename hint',async()=>{
  const profile={...p,roles:[...p.roles,{id:'RF-SR-DATA-ANALYST',name:'Data Analyst',targets:[],keywords:[]}]}
  for(const heading of ['Analytics and BI professional','BI Developer','Business Intelligence Analyst']){
    const ref=await foundation(profile,body.replace('BI Developer',heading),'Data Analyst.docx')
    assert.equal(ref.label,'BI Analyst')
    assert.equal(ref.family,'RF-SR-DATA-ANALYST')
  }
})

test('a direct example outside the winning foundation can displace a tagged bullet',()=>{
  const profile=library()
  const example={...p.items[0],id:'research',variant:'research-v1',
    text:'Used SQL to investigate duplicate charges and reconcile claims against enrollment data.',topics:[]}
  const others=p.items.map(x=>({...x,topics:['claims','data mining','sql']}))
  const role={...job,title:'Data Analyst',description:'Research medical claims with SQL and data mining. Identify overpayments and investigate false positives. This is not a reporting position.'}
  const plan=previewPlan({...profile,items:[...others,example]},role,'bi')
  assert.equal(plan.references.star.label,labels[6])
  assert(!plan.references.star.ids.includes(example.id))
  assert.equal(plan.selected[0].id,example.id)
  assert.equal(plan.selected.filter(i=>i.job===example.job).length,2)
  const result=compose({...profile,items:[...others,example]},role,{...plan,learning:chooseLearning(plan)})
  assert(result.resume.includes(example.text))
  assert(!result.resume.includes('false positives'))
})
test('prefer complementary tasks within a cap and honor group exclusions',()=>{
  const tasks=dutyEvidence({title:'Integration Product Owner',description:'Own a backlog for integrations and partner APIs. Write acceptance criteria.'})
  const item=(id,text,fit)=>({id,fit,tasks:tasks({text})})
  const a=item('api','Built APIs for customers.',10)
  const b=item('connector','Developed partner integrations.',9)
  const c=item('story','Defined acceptance criteria.',8)
  const groups=new Set()
  const key=id=>id.split('-')[0]
  assert.deepEqual(selectExamples([a,b,c],2,groups,key),[a,c])
  assert.deepEqual(selectExamples([{...a,id:'api-v2'},b],2,groups,key),[b])
})

test('daily AI tools and internal automation do not turn product roadmaps into client architecture',()=>{
  const profile=library()
  const pick=description=>previewPlan(profile,{...job,title:'Senior Product Manager',description},'bi').references.star?.label
  const roadmap='Own the product vision and roadmap for billing. Prioritize improvements and ship checkout changes. '
  assert.equal(pick(roadmap+'Manage payment infrastructure. Use coding assistants and LLM-driven analysis in day-to-day work.'),labels[0])
  assert.equal(pick(roadmap+'We hold internal systems to the same standard as customer-facing software. Deliver AI agents for internal invoice review.'),labels[0])
  assert.equal(pick(roadmap+'Deliver AI agents for internal purchase requests to the same standard as customer-facing software.'),labels[0])
  assert.equal(pick(roadmap+'Our sales team handles presales with clients. Implement AI agents for internal purchasing only.'),labels[0])
  assert.equal(pick('Run workshops with enterprise customers to define integration requirements. Deploy AI agents into their environment.'),labels[3])
  assert.equal(pick('Define the product roadmap for generative AI. Prioritize model evaluation and LLM quality.'),labels[1])
  assert.equal(pick('Own the roadmap for AI infrastructure and APIs. Ship developer tools for LLM inference.'),labels[2])
  assert.equal(pick('Deploy AI agents for enterprise customers. Lead client technical discovery and present demos.'),labels[3])
})

test('tie the AI specialty to the work and its audience',()=>{
  const signals=s=>responsibilities(s,'product manager')
  assert.equal(signals('Use LLMs in your own work and present data-driven analysis.').aiProduct,false)
  assert.equal(signals('Use LLMs to build your own internal reports.').aiProduct,false)
  assert.equal(signals('Develop LLM-driven features.').aiProduct,true)
  assert.equal(signals('Deliver AI agents for internal audit. We have enterprise customers worldwide.').solutions,false)
  assert.equal(signals('Run technical discovery with clients. Configure and deploy AI agents.').solutions,true)
})

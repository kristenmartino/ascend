import test from 'node:test'
import assert from 'node:assert/strict'
import {decisionFor,applicationStory} from './application-story.mjs'
import {responsibilities} from './application-story.mjs'
import {originalDraft} from './original.mjs'
import {researchFor,pickResearch} from './automatic-research.mjs'
import {discoverCompany} from './discover-company.mjs'
import {loadPosting} from '../read-posting.mjs'
import {compose} from '../tailor.mjs'
import {repeatedProse} from './editorial.mjs'

const job={company:'Sky Freight',title:'Implementation Manager',descriptionKind:'full',
  description:'Help supply chain customers roll out their logistics tools. Plan stakeholder training for each deployment.'}
const url='https://skyfreight.invalid/'
const date=new Date().toISOString().slice(0,10)
const note='The dock reschedules an appointment when the estimated arrival window changes.'
const page={url,blocks:[note],checkedOn:date}
const proof={id:'proof',variant:'one',job:'delivery',contribution:'personal',
  text:'Managed billing cutover for a cloud rollout and tracked risks and dependencies for the release.'}
const other={id:'second',variant:'two',job:'delivery',contribution:'team',text:'Supported setup and testing.'}
const profile={contact:'Sample User',name:'Sample User',education:[],jobs:[
  {name:'Example Portfolio',id:'EMP-INDEPENDENT',title:'Builder',start:'2025-01'},
  {name:'Example Group',id:'delivery',title:'Coordinator',start:'2024-01',end:'2024-12'}],
  skills:[{label:'Migration planning',id:'mig',links:['proof']},{label:'Unrelated',id:'removed',links:['other']}]}
const plan={family:{id:'test',name:'Project Delivery'},skills:[],checks:[],selected:[
  other,proof,{...other,id:'portfolio',job:'EMP-INDEPENDENT',text:'Built a fictional project.'}]}

test('a single researched decision aligns a dated entry, approved skills, and original letter prose',async()=>{
  const found=await researchFor(job,async()=>[page])
  const generate=async({data,format})=>{
    const packet=JSON.parse(data)
    if(format.properties.duty){
      assert.deepEqual(packet.examples.map(e=>e.key),['proof'])
      assert.equal(packet.source.note,note)
      return {duty:'0',tradeoff:'How to train dispatchers',key:'proof'}
    }
    if(format.properties.summary)return {summary:'Managed a billing cutover and tracked release dependencies.'}
    if(format.properties.supported){
      assert.equal(packet.verifiedHistory.key,proof.id)
      assert.ok(!packet.preferences)
      return {supported:true,relevant:true,reason:'The example describes the billing scope.'}
    }
    if(format.properties.personal)return {personal:'At Example Group, I managed the billing side of a cutover. It made me think about what the next person needs to see.'}
    assert.equal(packet.context,note)
    assert.equal(format.properties.last.enum,undefined)
    return {first:'At Sky Freight, when the arrival window changes, who sees the revised booking?',
      last:'Before you go live I’d ask two dispatchers to compare the times on their screens.'}
  }
  const draft=await originalDraft(profile,job,plan,found,{generate})
  assert.ok(draft.resume.indexOf(proof.text)<draft.resume.indexOf(other.text))
  assert.match(draft.resume,/Example Group\nCoordinator .*2024\n• Managed/)
  assert.ok(draft.resume.includes('Example Portfolio'))
  assert.deepEqual(draft.trace.summary,['proof'])
  assert.deepEqual([...new Set(draft.trace.letter.flat())],['proof'])
  assert.deepEqual(draft.trace.skills,['mig'])
  assert.match(draft.coverLetter,/arrival window/)
  assert.match(draft.coverLetter,/At Example Group, I managed/)
  assert.match(draft.coverLetter,/go live/)
  assert.equal(repeatedProse(draft.coverLetter,draft.resume),false)
  assert.doesNotMatch(draft.resume,/Sky Freight|truck|dock/)
  assert.equal(plan.selected[0],other)
})
test('missing, shared, omitted or contradictory evidence cannot create personal claims',()=>{
  const ref={company:job.company,note}
  for(const item of [other,{...proof,contribution:'team'},{...proof,job:'EMP-INDEPENDENT'},{...proof,text:proof.text+' Simulation only.'}])
    assert.equal(applicationStory(job,ref,[item]),undefined)
  assert.equal(applicationStory(job,{...ref,company:'Other'},[proof]),undefined)
  assert.equal(decisionFor(job,'The dock cannot reschedule appointments based on ETA.'),undefined)
  assert.equal(decisionFor({...job,description:'Build a calendar for veterinary clinics.'},note),undefined)
})
test('generic practices and privacy statements never select clinic or safety examples',()=>{
  const role={...job,description:'Onboard property management clients. Manage implementation practices and communication.'}
  assert.doesNotMatch(responsibilities(role),/appointment|clinic|front desk/i)
  assert.doesNotMatch(responsibilities({...job,title:'Product Manager',description:'Manage permissions and backlog.\nIn compliance with data protection regulations, applicants have access rights.'}),/supervisor|safety/)
})
test('rank a product constraint over generic marketing and reject unsafe paths',()=>{
  const details={...page,url:url+'outcomes/booking',blocks:['Our team supports supply chain customers with logistics deployment and training every day.',note]}
  assert.equal(pickResearch(job,[details]).reference.note,note)
  for(const path of ['outcomes/login','products/item?q=1','careers/roles','products/../login','about#fragment'])
    assert.equal(pickResearch(job,[{...page,url:url+path}]),null)
})
test('one publisher redirect can move to the same brand on another suffix, with a fresh identity check',async()=>{
  for(const [to,names,valid] of [['https://skyfreight.example/',['Sky Freight: Logistics'],true],
    ['https://skyfreight.example/',['Unrelated'],false],['https://other.example/',['Sky Freight'],false],
    ['http://skyfreight.example/',['Sky Freight'],false],['https://skyfreight.example/private',['Sky Freight'],false]]){
    const visited=[]
    const got=await discoverCompany(job.company,url,undefined,async link=>{
      visited.push(link)
      if(link===url)throw Object.assign(Error(),{homepage:to})
      return {...page,names:link===to?names:[]}
    })
    assert.equal(got.length,Number(valid))
    if(valid)assert.equal(got[0].url,to)
    else if(!to.endsWith('.example/')||!to.startsWith('https://skyfreight.'))assert.ok(!visited.includes(to))
  }
})
test('software directory is a discovery hint only and an ambiguous result cannot be guessed',async()=>{
  for(const ambiguous of [false,true]){
    const calls=[]
    const request=async(link,opts)=>{
      calls.push(link)
      assert.equal(opts.credentials,'omit')
      const apps=[{trackName:'Sky Freight • Scheduling',sellerUrl:url}]
      if(ambiguous)apps.push({trackName:'Sky Freight',sellerUrl:'https://skyfreight.example/'})
      return Response.json(calls.length===1?{search:[]}:{results:apps})
    }
    const got=await discoverCompany(job.company,'',request,async()=>({...page,names:['Sky Freight']}))
    assert.equal(new URL(calls[1]).searchParams.get('term'),job.company)
    assert.equal(got.length,ambiguous?0:1)
    if(!ambiguous)assert.equal(got[0].blocks[0],note)
  }
})
test('public Lever footer supplies an employer origin without forwarding referral parameters',async()=>{
  const link='https://jobs.lever.co/skyfreight/aaaa1234-0000-0000-0000-123456789abc'
  const out=await loadPosting(link+'?ref=private',async target=>{
    assert.doesNotMatch(target,/private/)
    return target===link?new Response('<footer><a href="http://skyfreight.invalid/careers">Home page</a></footer>',{headers:{'content-type':'text/html'}}):
      Response.json({id:link.split('/').pop(),hostedUrl:link,text:job.title,description:job.description.repeat(6)})
  },{research:true})
  assert.equal(out.employerSite,url)
})
test('let relevant domain evidence stand alone or combine methods and preserve distinct historical roles for health reporting',()=>{
  const role={...job,description:'Support client reporting of engagement and clinical outcomes with claims data.'}
  const ref={company:role.company,note:'We require sufficient enrollment and claims data for the analysis.'}
  const primary={...proof,text:'Defined customer retention, churn and net dollar retention reporting requirements. Completed SQL analysis of customer data.'}
  const earlier={...proof,id:'earlier',job:'benefits',text:'Built predictive models forecasting claims costs and utilization for employers, including enrollment, with recommendations for client leadership.'}
  const company={id:'benefits',name:'Sample Benefits',title:'Analyst',start:'2018-01',end:'2020-01'}
  const result=compose({...profile,jobs:[...profile.jobs,company]},role,{...plan,selected:[earlier,primary]},null,'Evidence match',{reference:ref})
  assert.equal(result.coverLetter,'')
  assert.match(result.resume,/Sample Benefits\nAnalyst .*\n• Built predictive/)
  assert.match(result.resume,/Example Group\nCoordinator .*\n• Defined customer/)
  assert.equal(applicationStory(role,ref,[primary,{...earlier,contribution:'team'}]).support,undefined)
  assert.equal(applicationStory(role,ref,[primary]).support,undefined)
  assert.equal(applicationStory(role,ref,[earlier]).lead.id,earlier.id)
})

test('same approved pool responds to two different company details, and a missing site still uses the posting',()=>{
  const role={...job,title:'Operations Analyst',description:'Reconcile payments for partners. Build capacity planning forecasts and compare forecast models. Review account payments and investigate discrepancies.'}
  const items=[{...proof,id:'one',text:'Reconciled payments and investigated discrepancies in billing runs.'},
    {...proof,id:'two',text:'Built forecast models for capacity planning.'}]
  const choose=note=>applicationStory(role,note?{company:job.company,note}:null,items)
  assert.equal(choose('Each partner can review account payments before reconciliation.').lead.id,'one')
  assert.equal(choose('We refresh the forecast models for capacity planning each week.').lead.id,'two')
  assert.ok(choose().lead)
  assert.equal(choose().opening,undefined)
  assert.equal(choose('We refresh the forecast models for capacity planning each week.').summary.includes('partner'),false)
})
test('missing directory results still allow a single independently verified publisher',async()=>{
  const got=await discoverCompany(job.company,'',async link=>Response.json(link.includes('itunes')?
    {results:[{trackName:job.company,sellerUrl:url}]}:{error:'not available'}),async()=>({...page,names:[job.company]}))
  assert.equal(got[0].url,url)
})
test('read a published board link only during research and drop referral information',async()=>{
  const link='https://job-boards.greenhouse.io/skyfreight/jobs/111'
  let requests=0
  const request=async u=>{
    assert.doesNotMatch(u,/private/)
    requests++
    if(u===link)return new Response('<a href="'+url+'?ref=private"><img alt="Home"></a>',{headers:{'content-type':'text/html'}})
    return Response.json({company_name:job.company,title:job.title,id:111,content:job.description.repeat(7)})
  }
  assert.equal((await loadPosting(link,request)).employerSite,undefined)
  assert.equal(requests,1)
  assert.equal((await loadPosting(link+'?ref=private',request,{research:true})).employerSite,url)
  assert.equal(requests,3)
})

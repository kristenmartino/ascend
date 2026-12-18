import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewEvidence} from './evidence-review.mjs'
import {auditIssues} from './audit.mjs'
import {checkPassage} from './factual.mjs'

const source={id:'tickets',employer:'Fictional Works',text:'Checked a sample of 20 refund tickets in a sandbox.',
  others:'Supervisors approved refunds.',limits:['No approval authority.','Never used the live queue.'],
  scopes:['Pilot only'],contribution:'personal'}
const text='I checked a sample of 20 refund tickets in a sandbox. Supervisors approved refunds.'
const question='Describe a check you performed. What did you check and who approved refunds?'
const packet={role:{title:'Test analyst'},passages:[{part:'answer 1',question,text,sources:[source]}]}
const positive=({passages,reviewId})=>passages.map(({part,records})=>({
  reviewId,part,reason:'The supervisor signed off.',supported:true,complete:true,
  references:Object.fromEntries(records.flatMap(r=>Object.keys(r.evidence).map(k=>[k,true])))
}))
const issues=async(p,ask=positive)=>auditIssues(p,await reviewEvidence(p,ask))

test('select exact, whole source fields without reproducing employer labels, constraints or proposal text',async()=>{
  const p=structuredClone(packet)
  p.passages.unshift({part:'letter',text:'I would inspect a pilot sample.',sources:[]})
  const rows=await reviewEvidence(p,data=>{
    const r=data.passages[1].records[0]
    assert.deepEqual(r.restrictions,source.limits)
    assert.deepEqual(r.scopes,source.scopes)
    assert.equal(r.contribution,source.contribution)
    assert.deepEqual(Object.values(r.evidence),[{work:source.text},{otherActors:source.others}])
    return positive(data)
  })
  assert.deepEqual(rows[0].citations,[])
  assert.deepEqual(rows[1].citations,[source.text,source.others].map(quote=>({id:source.id,quote})))
  assert.deepEqual(auditIssues(p,rows),[])
  rows[1].citations[0].quote='Invented experience.'
  assert.ok(auditIssues(p,rows).length)
})

test('a prior response cannot attest a different draft, changed limit or new source',async()=>{
  let prior
  assert.deepEqual(await issues(packet,data=>(prior=positive(data))),[])
  for(const change of [p=>p.text+=' More.',p=>p.sources[0].limits.push('No results.'),p=>p.sources[0].id='another']){
    const p=structuredClone(packet)
    change(p.passages[0])
    assert.ok((await issues(p,()=>prior)).length)
  }
})

test('withhold malformed, mixed, incomplete, negative and unsupported reviews',async()=>{
  for(const edit of [
    r=>r.complete=false,r=>r.supported=false,r=>r.reason='',r=>r.part='letter',
    r=>r.citations=[{id:'tickets',quote:'Not a quote.'}],r=>r.references.extra=true,
    (r,[k])=>delete r.references[k],(r,[k])=>r.references[k]='true',
    (r,[k])=>r.references[k]=false,(r,[,k])=>r.references[k]=false,r=>r.references=null
  ])assert.ok((await issues(packet,data=>{
    const rows=positive(data)
    edit(rows[0],Object.keys(rows[0].references))
    return rows
  })).length)
  for(const bad of [null,[],[null],{},[{},{}]])assert.ok((await issues(packet,()=>bad)).length)
})

test('no partial source coverage, contact recovery or missing requested approver',async()=>{
  const p=structuredClone(packet)
  p.passages[0].sources.push({id:'another',text:'Documented issues.'})
  assert.ok((await issues(p,data=>{
    const rows=positive(data)
    rows[0].references[Object.keys(rows[0].references).at(-1)]=false
    return rows
  })).length)
  p.passages[0].sources[1].text+=' hr@example.invalid'
  assert.ok((await issues(p)).length)
  p.passages[0]={...packet.passages[0],text:text.split('. ')[0]+'.'}
  assert.ok((await issues(p)).length)
})

test('a matching object cannot turn inspection into construction or transfer approval',()=>{
  const check=draft=>checkPassage({profile:{jobs:[]},evidence:[source]},draft,[source.id]).issues
  assert.deepEqual(check(text),[])
  for(const changed of [text.replace('20','200'),text.replace('a sandbox','the live queue'),
    text.replace('Supervisors','I'),text+' I cut delays by 50%.',text.replace('checked','built')])
    assert.ok(check(changed).length,changed)
})

test('a standalone third-party statement needs that actor and no invented personal claim',async()=>{
  const p=structuredClone(packet)
  p.passages[0]={...p.passages[0],text:source.others,question:'Who approved refunds?'}
  assert.deepEqual(await issues(p,data=>{
    const rows=positive(data)
    rows[0].references.P1E1=false
    return rows
  }),[])
})

test('approval purpose, unnamed approval and a substituted actor cannot answer who approved',async()=>{
  const p=structuredClone(packet)
  const a=p.passages[0]
  a.sources[0].text='Checked refund requests for approval.'
  for(const end of ['Supervisors approved refunds.','The supervisors signed off.','Refunds were approved by supervisors.']){
    a.text='I checked refund requests for approval. '+end
    assert.deepEqual(await issues(p),[],end)
  }
  for(const end of ['','Refunds were approved.','Managers signed off.','I approved refunds.','Supervisors never approved refunds.',
    'Pending approval by supervisors.','I requested approval by supervisors.','I was awaiting approval by supervisors.',
    'Refunds were not approved by supervisors.','Refunds were never approved by supervisors.',
    'If refunds were approved by supervisors, I would record them.']){
    a.text='I checked refund requests for approval. '+end
    assert.ok((await issues(p)).length,end)
  }
})

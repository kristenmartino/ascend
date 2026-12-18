// History #30: literal tracker Rejected / Not moved forward are unsupported input.
// Direct archive/report tests with fictional fixtures. Run: node --test history/disposition.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {archive,report} from './report.mjs'

const filter={source:'',month:'',query:'',week:''}
const identity={source:'Fiction',company:'Example Company',title:'QA'}
const tracker=(id,status,extra={})=>({...identity,id,status,submittedAt:'2026-05-10T12:00:00Z',appliedOn:'2026-05-10',...extra})
const past=(id,extra={})=>({key:'h:'+id,revision:1,data:{...identity,recordId:id,ref:'B'+id,portal:'Submitted',...extra}})
const state=(records,jobs,more={})=>({owner:'fiction',role:'candidate',revision:2,additions:[],records,jobs,...more})
const proofs={confirmed:{confirmed:true},event:{events:['2026-05-10']}}
const registryFor=proof=>(_,k)=>k==='a:A1'&&proof||{}
const run=(s,proof,f=filter)=>{const before=structuredClone(s);const hub=archive(s,registryFor(proof));assert.deepEqual(s,before);return {hub,r:report(hub,f)}}
const obs=r=>[r.total,r.excluded,r.interviews.n,r.interviews.d,r.overall.n,r.overall.d,r.items[0]?.label??'-']

for(const label of ['Rejected','Not moved forward']){
  test(`unverified tracker ${label} pairs stay held for review`,()=>{
    for(const change of [{},{submittedAt:undefined,externalSubmission:true},{submittedAt:undefined}]){
      const {hub,r}=run(state([past('A1',{outcome:'Interview completed'})],[tracker('A1',label,change)]))
      assert.deepEqual(obs(r),[0,2,0,0,0,0,'-'])
      assert.deepEqual([r.known.rate,r.interviews.rate,r.overall.rate,r.dispositions],[null,null,null,0])
      assert.equal(hub.rows.filter(x=>x.review||!x.time.submitted).length,2)
    }
    // A tracker-only unverified row is not submitted either.
    assert.equal(run(state([],[tracker('A1',label)])).r.total,0)
  })

  test(`independently verified tracker ${label}: one linked attempt, milestone kept, disposition in review`,()=>{
    for(const [name,proof] of Object.entries(proofs)){
      const {r}=run(state([past('A1',{outcome:'Interview completed'})],[tracker('A1',label)]),proof)
      assert.deepEqual(obs(r),[1,0,1,1,1,1,'Interview completed · Disposition review · '+label],name)
      assert.deepEqual(r.items[0].disposition,{value:label,source:'tracker',review:true},name)
      assert.deepEqual([r.items[0].linked,r.dispositions],[true,1],name)
    }
  })

  test(`verified tracker ${label} without a milestone is not read as a known rejection`,()=>{
    let {r}=run(state([past('A1',{outcome:'Unknown'})],[tracker('A1',label)]),proofs.confirmed)
    assert.deepEqual(obs(r),[1,0,0,0,0,1,'Unknown · Disposition review · '+label])
    assert.deepEqual([r.known.n,r.known.d,r.interviews.rate,r.dispositions],[0,1,null,1])
    ;({r}=run(state([],[tracker('A1',label)]),proofs.confirmed))
    assert.deepEqual(obs(r),[1,0,0,0,0,1,'Disposition review · '+label])
    assert.equal(r.items[0].linked,false)
  })

  test(`verified tracker ${label} with a private rejection: result visible, disposition still flagged`,()=>{
    const {r}=run(state([past('A1',{outcome:'Interview completed'})],[tracker('A1',label)],
      {privateRows:[{key:'n:a:A1',data:{result:'Rejected'}}]}),proofs.confirmed)
    assert.deepEqual(obs(r),[1,0,1,1,1,1,'Rejected · Disposition review · '+label])
    assert.deepEqual([r.dispositions,r.items[0].disposition?.review],[1,true])
  })

  test(`verified tracker ${label} keeps the history terminal outcome known and shows review`,()=>{
    for(const outcome of ['Rejected','Closed','Not moved forward']){
      const {r}=run(state([past('A1',{outcome})],[tracker('A1',label)]),proofs.confirmed)
      assert.deepEqual(obs(r),[1,0,0,1,0,1,outcome+' · Disposition review · '+label],outcome)
      assert.deepEqual([r.known.n,r.known.d,r.dispositions,r.items[0].linked],[1,1,1,true],outcome)
    }
  })

  test(`verified tracker ${label}, completed interview and private Rejected: both visible, 1/1`,()=>{
    const {r}=run(state([past('A1',{outcome:'Interview completed'})],[tracker('A1',label)],
      {privateRows:[{key:'n:a:A1',data:{result:'Rejected'}}]}),proofs.confirmed)
    assert.deepEqual(obs(r),[1,0,1,1,1,1,'Rejected · Disposition review · '+label])
    assert.deepEqual(r.items[0].disposition,{value:label,source:'tracker',review:true})
  })

  test(`verified tracker ${label} with a private terminal result and no interview`,()=>{
    for(const result of ['Rejected','Not moved forward','Closed']){
      const {r}=run(state([past('A1',{outcome:'Unknown'})],[tracker('A1',label)],
        {privateRows:[{key:'n:h:A1',data:{result}}]}),proofs.confirmed)
      assert.deepEqual(obs(r),[1,0,0,1,0,1,result+' · Disposition review · '+label],result)
      assert.equal(r.dispositions,1)
    }
  })

  test(`date evidence: an unsupported tracker date is never credited (${label})`,()=>{
    let {hub,r}=run(state([past('A1',{outcome:'Interview completed'})],[tracker('A1',label)]),proofs.confirmed)
    assert.deepEqual(r.months,[['Undated',1]])
    assert.equal(hub.rows[0].time.originals.tracker,'')
    ;({hub,r}=run(state([past('A1',{outcome:'Interview completed',applied:'2026-05-08'})],[tracker('A1',label)]),proofs.confirmed))
    assert.equal(hub.rows[0].time.conflict,false)
    assert.deepEqual(r.months,[['Undated',1]])   // legacy applied alone is not dated evidence
    ;({r}=run(state([past('A1',{outcome:'Interview completed'})],[tracker('A1',label)]),proofs.confirmed,{...filter,month:'2026-05'}))
    assert.equal(r.total,0)
  })

  test(`identity and receipt guards still hold for verified tracker ${label}`,()=>{
    for(const change of [{company:'Unrelated'},{title:'Other'}]){
      const {r}=run(state([past('A1',{outcome:'Interview completed'})],[tracker('A1',label,change)]),proofs.confirmed)
      assert.deepEqual(obs(r),[0,2,0,0,0,0,'-'])
    }
    let {r}=run(state([past('A1',{outcome:'Interview completed'}),{...past('A1'),key:'h:A1b'}],[tracker('A1',label)]),proofs.confirmed)
    assert.deepEqual([r.total,r.excluded],[0,3])
    // Automated dispatch: an event alone is not receipt confirmation.
    ;({r}=run(state([past('A1',{outcome:'Interview completed'})],[tracker('A1',label,{dispatch:{state:'uncertain'}})]),proofs.event))
    assert.deepEqual(obs(r),[0,2,0,0,0,0,'-'])
    ;({r}=run(state([past('A1',{outcome:'Interview completed'})],[tracker('A1',label,{dispatch:{state:'uncertain'}})]),proofs.confirmed))
    assert.deepEqual([r.total,r.dispositions],[1,1])
    ;({r}=run(state([past('A1',{outcome:'Interview completed'})],[tracker('A1',label)],
      {privateRows:[{key:'n:h:A1',data:{duplicate:true}}]}),proofs.confirmed))
    assert.deepEqual([r.total,r.excluded,r.dispositions],[0,1,0])
  })

  test(`history-only ${label} stays a known terminal outcome`,()=>{
    const {r}=run(state([past('A1',{outcome:label})],[]))
    assert.deepEqual(obs(r),[1,0,0,1,0,1,label])
    assert.equal(r.dispositions,0)
    assert.equal('disposition' in r.items[0],false)
  })
}

test('report items carry no private note text or internal evidence lists',()=>{
  const secret='FICTIONAL-PRIVATE-NOTE-TEXT'
  const {r}=run(state([past('A1',{outcome:'Interview completed'})],[tracker('A1','Rejected')],
    {privateRows:[{key:'n:h:A1',data:{result:'Interview completed',text:secret}},{key:'n:a:A1',data:{result:'Rejected',comment:secret}}]}),proofs.confirmed)
  assert.equal(JSON.stringify(r).includes(secret),false)
  assert.deepEqual(Object.keys(r.items[0]).sort(),['company','disposition','key','label','linked','referred','source','time','title'])
})

test('a mixed cohort with a verified disposition keeps both denominators',()=>{
  const {r}=run(state([past('A1',{outcome:'Interview completed'}),past('A2',{outcome:'Rejected'}),past('A3')],
    [tracker('A1','Not moved forward'),tracker('A4','Applied')]),proofs.confirmed)
  assert.deepEqual([r.total,r.known.n,r.known.d,r.interviews.n,r.interviews.d,r.overall.n,r.overall.d,r.dispositions],[4,2,4,1,2,1,4,1])
})

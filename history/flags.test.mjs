// History #30 flag follow-up: conflicting linked duplicate flags and non-boolean interview flags.
// Direct archive/report tests with fictional fixtures. Run: node --test history/flags.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {archive,report} from './report.mjs'

const filter={source:'',month:'',query:'',week:''}
const identity={source:'Fiction',company:'Example Company',title:'QA'}
const tracker=(id,status='Closed',extra={})=>({...identity,id,status,submittedAt:'2026-05-10T12:00:00Z',appliedOn:'2026-05-10',...extra})
const past=(id,extra={})=>({key:'h:'+id,revision:1,data:{...identity,recordId:id,ref:'B'+id,portal:'Submitted',...extra}})
const notes=list=>list.map(([key,data])=>({key,data}))
function run(records,jobs,rows=[],registry){
  const s={owner:'fiction',role:'candidate',revision:2,additions:[],records,jobs,privateRows:notes(rows)}
  const before=structuredClone(s)
  const hub=archive(s,registry)
  assert.deepEqual(s,before)
  const r=report(hub,filter)
  // Same review projection the owner adapter used: held or unsubmitted rows.
  r.review=hub.rows.filter(x=>x.source!=='Unknown'&&(x.review||!x.time.submitted)).length
  return {hub,r}
}
const obs=r=>[r.total,r.excluded,r.known.n,r.known.d,r.interviews.n,r.interviews.d,r.overall.n,r.overall.d,r.items[0]?.label??'-']

// 1. Duplicate flags on a linked pair

test('explicit duplicate conflict in either direction holds the one linked attempt for review',()=>{
  for(const [hd,ad] of [[true,false],[false,true]]){
    const name=`history ${hd} / tracker ${ad}`
    const {hub,r}=run([past('A1',{outcome:'Interview completed'})],[tracker('A1')],
      [['n:h:A1',{duplicate:hd,reply:'2026-05-20'}],['n:a:A1',{duplicate:ad,result:'Rejected'}]])
    assert.deepEqual(obs(r),[0,1,0,0,0,0,0,0,'-'],name)
    assert.equal(r.review,1,name)
    assert.equal(hub.rows.length,1,name)
    const row=hub.rows[0]
    assert.deepEqual(row.keys,['h:A1','a:A1'],name)
    assert.deepEqual([row.review,row.duplicateConflict],[true,true],name)
    // run() already asserted source notes unchanged. Do not retain a second private copy.
    assert.equal('notes' in row,false,name)
  }
})

test('agreeing duplicate flags keep normal treatment',()=>{
  let {r}=run([past('A1')],[tracker('A1')],[['n:h:A1',{duplicate:true}],['n:a:A1',{duplicate:true}]])
  assert.deepEqual([r.total,r.excluded,r.review],[0,1,0])   // ordinary duplicate exclusion, not a conflict
  ;({r}=run([past('A1',{outcome:'Interview completed'})],[tracker('A1')],[['n:h:A1',{duplicate:false}],['n:a:A1',{duplicate:false}]]))
  assert.deepEqual(obs(r),[1,0,1,1,1,1,1,1,'Closed'])
  assert.equal(r.review,0)
})

test('a missing duplicate flag is never a conflict',()=>{
  for(const [rows,total] of [
    [[['n:h:A1',{duplicate:true}]],0],[[['n:a:A1',{duplicate:true}]],0],
    [[['n:h:A1',{duplicate:false}]],1],[[['n:a:A1',{duplicate:false}]],1],[[],1]]){
    const {hub,r}=run([past('A1')],[tracker('A1')],rows)
    assert.deepEqual([r.total,r.excluded,r.review,!!hub.rows[0].duplicateConflict],[total,1-total,0,false],JSON.stringify(rows))
  }
})

test('unlinked records keep normal duplicate treatment',()=>{
  let {r}=run([past('A1')],[],[['n:h:A1',{duplicate:true}]])
  assert.deepEqual([r.total,r.excluded,r.review],[0,1,0])
  ;({r}=run([],[tracker('A1')],[['n:a:A1',{duplicate:false}]]))
  assert.deepEqual([r.total,r.excluded],[1,0])
})

test('a conflict on one application leaves unrelated and repeated applications alone',()=>{
  const {hub,r}=run(
    [past('A1',{outcome:'Interview completed'}),past('A2',{outcome:'Interview completed'}),past('A3',{outcome:'Rejected'})],
    [tracker('A1'),tracker('A2'),tracker('A9','Applied')],
    [['n:h:A1',{duplicate:true}],['n:a:A1',{duplicate:false}],['n:h:A2',{duplicate:false}]])
  // A2 is a repeated application to the same company and title under its own identity.
  assert.deepEqual([r.total,r.excluded,r.review],[3,1,1])
  assert.deepEqual(r.items.map(i=>[i.key,i.linked]).sort(),[['a:A9',false],['h:A2',true],['h:A3',false]])
  assert.equal(hub.rows.filter(x=>x.duplicateConflict).map(x=>x.key).join(),'h:A1')
  assert.deepEqual([r.known.n,r.known.d,r.interviews.n,r.overall.n,r.overall.d],[2,3,1,1,3])
})

// 2. Interview flags must be real booleans

const malformed=['false','true','yes','',0,1,null,{},[],'Interview completed']

test('a non-boolean interview flag on either key, linked or unlinked, gives no credit',()=>{
  for(const value of malformed){
    const v=JSON.stringify(value)
    let {r}=run([past('A1',{outcome:'Unknown'})],[],[['n:h:A1',{interview:value}]])
    assert.deepEqual(obs(r),[1,0,0,1,0,0,0,1,'Unknown · Interview flag review'],'unlinked history '+v)
    ;({r}=run([],[tracker('A1','Applied')],[['n:a:A1',{interview:value}]]))
    assert.deepEqual([r.total,r.overall.n],[1,0],'unlinked tracker '+v)
    for(const k of ['n:h:A1','n:a:A1']){
      ;({r}=run([past('A1',{outcome:'Unknown'})],[tracker('A1','Applied')],[[k,{interview:value}]]))
      assert.deepEqual([r.total,r.known.n,r.overall.n,r.review],[1,0,0,0],`linked ${k} ${v}`)
    }
  }
})

test('a non-boolean flag never overrides verified evidence or a valid flag on the other key',()=>{
  for(const value of malformed){
    const v=JSON.stringify(value)
    // Completed interview, then a rejection: the milestone stays.
    let {r}=run([past('A1',{outcome:'Interview completed'})],[tracker('A1')],[['n:a:A1',{result:'Rejected',interview:value}]])
    assert.deepEqual(obs(r),[1,0,1,1,1,1,1,1,'Rejected · Interview flag review'],'evidence '+v)
    // Valid history true survives a malformed tracker value.
    ;({r}=run([past('A1',{outcome:'Unknown'})],[tracker('A1','Applied')],[['n:h:A1',{interview:true}],['n:a:A1',{interview:value}]]))
    assert.equal(r.overall.n,1,'history true '+v)
    // Valid history false (a correction) is not cancelled by a malformed tracker value.
    ;({r}=run([past('A1',{outcome:'Interview completed'})],[tracker('A1')],[['n:h:A1',{result:'Rejected',interview:false}],['n:a:A1',{interview:value}]]))
    assert.deepEqual([r.total,r.known.n,r.overall.n,r.items[0].label],[1,1,0,'Rejected · Interview flag review'],'history false '+v)
  }
})

test('real booleans and absent values keep v3 behavior',()=>{
  const go=(rows,outcome='Interview completed')=>run([past('A1',{outcome})],[tracker('A1')],rows).r
  assert.equal(go([['n:a:A1',{result:'Rejected'}]]).overall.n,1)                         // absent: evidence counts
  assert.equal(go([['n:h:A1',{result:'Rejected',interview:false}]]).overall.n,0)          // explicit correction
  assert.equal(go([['n:a:A1',{result:'Rejected',interview:false}]]).overall.n,0)
  assert.equal(go([['n:a:A1',{interview:true}]],'Unknown').overall.n,1)                   // explicit true
  // Both keys valid and disagreeing: the tracker key keeps precedence, as before.
  assert.equal(go([['n:h:A1',{interview:true}],['n:a:A1',{interview:false}]],'Unknown').overall.n,0)
  assert.equal(go([['n:h:A1',{interview:false}],['n:a:A1',{interview:true}]],'Unknown').overall.n,1)
})

test('unsupported-disposition warning stays visible with a malformed flag',()=>{
  const {r}=run([past('A1',{outcome:'Interview completed'})],[tracker('A1','Rejected')],
    [['n:a:A1',{interview:'false'}]],(_,k)=>k==='a:A1'?{confirmed:true}:{})
  assert.deepEqual(obs(r),[1,0,1,1,1,1,1,1,'Interview completed · Disposition review · Rejected · Interview flag review'])
  assert.equal(r.dispositions,1)
})

test('mixed cohort: malformed flags do not move either denominator or numerator',()=>{
  const {r}=run(
    [past('A1',{outcome:'Interview completed'}),past('A2',{outcome:'Rejected'}),past('A3',{outcome:'Unknown'})],
    [tracker('A1'),tracker('A4','Applied')],
    [['n:a:A1',{result:'Rejected',interview:'false'}],['n:h:A3',{interview:'true'}],['n:a:A4',{interview:1}]])
  assert.deepEqual([r.total,r.known.n,r.known.d,r.interviews.n,r.interviews.d,r.overall.n,r.overall.d,r.review],[4,2,4,1,2,1,4,0])
  assert.equal(r.items.some(i=>'notes' in i),false)
})

test('a present malformed duplicate on either key holds exactly one attempt, including a falsey value',()=>{
  for(const value of [...malformed,undefined])for(const k of ['n:h:A1','n:a:A1']){
    const other=k==='n:h:A1'?'n:a:A1':'n:h:A1'
    for(const flag of [true,false]){
      const {hub,r}=run([past('A1')],[tracker('A1')],[[k,{duplicate:value}],[other,{duplicate:flag}]])
      assert.deepEqual([r.total,r.excluded,r.review,hub.rows.length],[0,1,1,1])
      assert.equal(hub.rows[0].duplicateInvalid,true)
      assert.deepEqual(hub.rows[0].keys,['h:A1','a:A1'])
    }
    const {r}=run(k==='n:h:A1'?[past('A1')]:[],k==='n:a:A1'?[tracker('A1')]:[],[[k,{duplicate:value}]])
    assert.deepEqual([r.total,r.excluded,r.review],[0,1,1])
  }
})

test('opposed valid interview flags keep the tracker decision and warn regardless of note order',()=>{
  for(const trackerFlag of [true,false]){
    const pair=[['n:h:A1',{interview:!trackerFlag}],['n:a:A1',{interview:trackerFlag,result:'Rejected'}]]
    for(const rows of [pair,pair.slice().reverse()]){
      const {r}=run([past('A1',{outcome:'Interview completed'})],[tracker('A1')],rows)
      assert.deepEqual([r.total,r.review,r.known.n,r.overall.n],[1,0,1,Number(trackerFlag)])
      assert.equal(r.items[0].label,'Rejected · Interview flag review')
    }
    const {r}=run([past('A1')],[tracker('A1')],pair.map(([k])=>[k,{interview:trackerFlag}]))
    assert.equal(r.items[0].label,'Closed')
  }
})

test('warnings coexist with a private result and disposition without exposing raw data',()=>{
  const raw='fictional-private-value'
  const {r}=run([past('A1',{outcome:'Interview completed'})],[tracker('A1','Not moved forward')],
    [['n:h:A1',{interview:{raw},notes:raw}],['n:a:A1',{result:'Rejected'}]],registryForProof)
  function registryForProof(_,k){return k==='a:A1'?{confirmed:true}:{}}
  assert.equal(r.items[0].label,'Rejected · Disposition review · Not moved forward · Interview flag review')
  assert.equal(JSON.stringify(r).includes(raw),false)
  assert.deepEqual([r.total,r.interviews.n,r.known.n,r.review,r.dispositions],[1,1,1,0,1])
})

test('a held duplicate contributes no referral, interview, response delay or date bucket',()=>{
  const {r}=run([past('A1'),past('A2')],[tracker('A1'),tracker('A2','Applied')],
    [['n:a:A1',{interview:true,duplicate:null,reply:'2026-05-20',referred:true}],
     ['n:h:A2',{interview:'true'}]])
  assert.deepEqual([r.total,r.excluded,r.known.n,r.overall.n,r.referrals.n,r.responseDays],[1,1,0,0,0,null])
  assert.deepEqual(r.months,[['2026-05',1]])
  assert.equal(r.converted.rate,null)
  assert.equal(r.interviews.rate,null)
  assert.equal(r.items[0].key,'h:A2')
})

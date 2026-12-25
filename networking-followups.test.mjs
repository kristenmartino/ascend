import test from 'node:test'
import assert from 'node:assert/strict'
import {outreachReport} from './networking-followups.mjs'

const ownerKey='one', today='2027-02-01'
const s={ownerKey,contactKey:'p',purpose:'B',id:'s',type:'Sent',date:'2026-12-11'}
const reply={...s,type:'Reply',id:'r',sendId:'s',date:'2026-12-21'}
const report=(events,opts={})=>outreachReport({ownerKey,today,events,...opts})
const due=(patch,opts)=>report([{...s,...patch}],opts).reminders[0]
test('seven weekdays, weekend, year boundary, configurable pause and manual choices',()=>{
  assert.equal(due({date:'2026-12-05'}).due,'2026-12-15')
  assert.equal(due({}).due,'2027-01-05')
  assert.equal(due({date:'2026-12-28'},{hold:null}).due,'2027-01-06')
  assert.equal(due({},{hold:{sendBy:'2026-12-19',resumeOn:'2027-01-08'}}).due,'2027-01-08')
  assert.equal(due({commitment:'2026-12-16'}).due,'2026-12-16')
  assert.equal(due({override:'2026-12-25'}).reviewTiming,true)
  assert.equal(due({override:'2027-01-08'}).due,'2027-01-08')
  assert.throws(()=>due({override:'2026-02-30'}))
})
test('zero sends, snapshot duplicates, conflicts and private owners',()=>{
  const ignored=['Draft','Copy','Skipped'].map(type=>({...s,type,id:type}))
  assert.deepEqual(report(ignored).messages,{numerator:0,denominator:0,rate:null})
  assert.equal(report([s,{...s}]).messages.denominator,1)
  assert.throws(()=>report([s,{...s,type:'Copy'}]))
  assert.throws(()=>report([s,{...reply,ownerKey:'two'}]))
  assert.equal(report([{...s,ownerKey:'two'}],{ownerKey:'two'}).messages.denominator,1)
})
test('append-only correction preserves history and invalidates old reply',()=>{
  const events=Object.freeze([s,reply,{...s,id:'v',type:'Void',targetId:'s'},{...s,id:'fixed'}])
  const r=report(events)
  assert.equal(r.unrelated,1)
  assert.equal(r.messages.rate,0)
  assert.equal(r.reminders[0].sendId,'fixed')
  assert.deepEqual(r,report([...events].reverse()))
})
test('separate contact and send denominators, linked outcomes and unrelated replies',()=>{
  const types=['Introduction','Referral offered','Referral made','Recommendation received','Reference permission']
  const r=report([s,{...s,id:'again'},{...s,id:'other',contactKey:'q'},reply,reply,
    ...types.map((type,i)=>({...reply,id:'out'+i,type})),
    {...reply,id:'x',sendId:'other'},{...reply,id:'y',date:'2026-12-10'}])
  assert.deepEqual(r.messages,{numerator:1,denominator:3,rate:1/3})
  assert.deepEqual(r.contacts,{numerator:1,denominator:2,rate:0.5})
  assert.deepEqual(r.outcomes,Object.fromEntries(types.map(t=>[t,1])))
  assert.equal(r.unrelated,2)
  assert.equal(r.reminders.length,2)
})
test('declined asks stay suppressed across reporting windows, even on repeated sends',()=>{
  const r=report([s,{...reply,type:'Decline'},{...s,id:'again',date:'2027-01-04'},
    {...s,id:'other',purpose:'C1'}],{from:'2027-01-04',through:'2027-01-31'})
  assert.equal(r.messages.denominator,1)
  assert.deepEqual(r.reminders.map(e=>e.sendId),['other'])
  assert.deepEqual(r.declinedAsks,[{contactKey:'p',purpose:'B'}])
})
test('unlinked legacy replies cannot cancel reminders and voided replies restore them',()=>{
  const r=report([s,reply,{...reply,type:'Void',id:'v',targetId:'r'},
    {...reply,id:'legacy',sendId:undefined}])
  assert.equal(r.unrelated,1)
  assert.equal(r.reminders.length,1)
  assert.equal(r.contacts.numerator,0)
})
test('unlinked decline pauses only the affected ask without crediting a response',()=>{
  const other={...s,id:'other',contactKey:'q'}
  const separate={...s,id:'separate',purpose:'C2'}
  for(const sendId of [undefined,'missing','other','separate']){
    const decline={...reply,type:'Decline',sendId}
    const events=[s,other,separate,decline]
    const result=report(events)
    assert.deepEqual(result.declinesToReview,[{contactKey:'p',purpose:'B'}])
    assert.deepEqual(result.declinedAsks,[])
    assert.equal(result.messages.numerator,0)
    assert.equal(result.contacts.numerator,0)
    assert.deepEqual(result.reminders.map(x=>x.sendId),['other','separate'])
    const correction={...s,id:'void',type:'Void',targetId:decline.id,date:decline.date}
    assert.equal(report([...events,correction]).reminders.length,3)
  }
})
test('voiding a send does not silently cancel a decline on its replacement',()=>{
  const decline={...reply,type:'Decline'}
  const result=report([s,decline,{...s,id:'v',type:'Void',targetId:'s'},{...s,id:'replacement'}])
  assert.equal(result.messages.numerator,0)
  assert.equal(result.declinesToReview.length,1)
  assert.equal(result.reminders.length,0)
})

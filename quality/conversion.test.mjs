import test from 'node:test'
import assert from 'node:assert/strict'
import {conversion} from './conversion.mjs'
const at=d=>new Date(Date.UTC(2025,0,1+d)).toISOString()
const run=(rows,opts={})=>conversion(rows,{asOf:at(40),arms:['A','B'],...opts})
const assignment=(opening,outcome='skipped')=>({opening,arm:'A',assignedAt:at(0),outcome,minutes:15,interviews:[]})
const role=(id,days=[])=>({...assignment(id,'confirmed'),version:'draft7',receipt:'receipt-'+id,
 submittedAt:at(2),observedThrough:at(40),interviews:days.map(d=>({at:at(d),evidence:id+'-'+d}))})
test('one opening one first invite from unordered events, exact duplicates ignored',()=>{
 const a=role('one',[35,32,32])
 const {overall:x,repeatedRows}=run([a,structuredClone(a),role('two')])
 assert.equal(repeatedRows,1);assert.equal(x.firstInvites,1);assert.equal(x.confirmed,2)
 assert.equal(x.repeatedInvites,2);assert.equal(x.invitesPer100Confirmed,50)
 assert.equal(x.lateFirst,0);assert(x.interval95[0]<10&&x.interval95[1]>90)
})
test('window from confirmed submission, inclusive last instant, later invitations separate',()=>{
 const x=run([role('a',[32]),role('b',[33])]).overall
 assert.equal(x.lateFirst,1);assert.equal(x.firstInvites,1)
 assert.equal(run([role('a',[32])],{windowDays:29}).overall.lateFirst,1)
})
test('uncertain receipt, skip and unconfirmed never count as submissions, all time retained',()=>{
 const x=run([role('one',[3]),assignment('two','uncertain'),assignment('three'),assignment('four','unconfirmed')]).overall
 assert.equal(x.confirmed,1);assert.equal(x.assigned,4);assert.equal(x.skipped,1)
 assert.equal(x.unconfirmed,1);assert.equal(x.uncertain,1);assert(!x.followUpComplete)
 assert.equal(x.minutesPerAssigned,15);assert.equal(x.observedInvitesPerHour,1)
 assert.equal(x.observedInvitesPerAssigned,.25)
})
test('partial observation and a recent win cannot make a full comparison',()=>{
 const x=run([role('a'),{...role('b',[39]),submittedAt:at(38)},
 {...role('c',[3]),observedThrough:null}]).overall
 assert.equal(x.stillFollowing,1);assert.equal(x.earlyInvites,1)
 assert.equal(x.unknownCoverage,1);assert.equal(x.invitesWithoutCoverage,1)
 assert.equal(x.completeWindow,1);assert.equal(x.invitesPer100Complete,0)
 assert.equal(x.invitesPer100Confirmed,null)
})
test('no working time, missing review minutes and empty arms show no undefined ratios as zero',()=>{
 const {arms:[a,b]}=run([{...role('a'),minutes:0}])
 assert.equal(a.observedInvitesPerHour,null);assert.equal(a.minutesPerAssigned,0)
 for(const k of ['interval95','observedInvitesPerAssigned','observedInvitesPerHour','minutesPerAssigned','invitesPer100Confirmed'])assert.equal(b[k],null)
 assert.equal(run([{...assignment('b'),minutes:null}]).overall.minutesPerAssigned,null)
})
test('overrides retain assigned arm and no identifying data appear in results',()=>{
 const result=run([{...role('secret-fiction-id',[12]),override:true}])
 assert.equal(result.arms[0].overrides,1);assert.equal(result.arms[1].assigned,0)
 assert(!JSON.stringify(result).includes('secret-fiction-id'))
})
test('conflicting role assignments, duplicate receipt across openings and crossed evidence refused',()=>{
 const a=role('one',[4])
 for(const row of [{...a,arm:'B'},{...role('two'),receipt:a.receipt},{...role('two'),interviews:a.interviews}])assert.throws(()=>run([a,row]))
})
test('created, missing proof, wrong chronology and future dates do not establish a submission',()=>{
 for(const fields of [{submittedAt:null,createdAt:at(2)},{version:''},{receipt:''},{minutes:-1},
 {assignedAt:at(4)},{observedThrough:at(41)},{submittedAt:'2025-01-03'}])assert.throws(()=>run([{...role('a'),...fields}]))
 for(const days of [[1],[45]])assert.throws(()=>run([role('a',days)]))
 assert.throws(()=>run([{...assignment('a','uncertain'),submittedAt:at(1)}]))
})

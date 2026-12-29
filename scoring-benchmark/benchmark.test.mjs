import test from 'node:test'
import assert from 'node:assert/strict'
import {cases,criteria,facts} from './cases.mjs'
import {evidence,expected} from './expectations.mjs'
import {agreement,audit,compare,totals} from './metrics.mjs'
import {packet,reveal,show} from './blind.mjs'
import {configurations,fixtureAdapter,intake,replay,sources,tracks} from './adapters.mjs'
import {plan,verifyFreeze,finalists} from './plan.mjs'
import {withCalculator} from './calculator.mjs'
import {submissionsPaused,submissionHold} from '../submission-pause.mjs'
import {scoreJob} from '../workflow.mjs'
import {withFit} from '../job-links.mjs'

const calibration=cases('calibration'), heldout=cases('heldout')
const all=[...calibration,...heldout]
const ids=slates=>new Set(slates.flatMap(s=>s.jobs.map(j=>j.id)))

test('frozen inputs, split boundaries, unique roles per slate and full references',()=>{
  assert.equal(verifyFreeze().length,64)
  assert.deepEqual([calibration.length,heldout.length],[4,12])
  assert.equal(ids(calibration).intersection(ids(heldout)).size,0)
  assert.deepEqual(all.map(s=>s.id),Object.keys(expected))
  for (const slate of all) {
    assert.equal(ids([slate]).size,5)
    for (const job of slate.jobs) {
      assert.ok(evidence[job.id].every(id=>Object.hasOwn(facts,id)))
      assert.equal(job.gate!=='clear',job.id===slate.id && !!expected[slate.id].blocker)
    }
    for (const track of tracks) {
      const ranked=slate.jobs.filter(j=>j.gate==='clear').map(j=>j.id)
      assert.deepEqual([...expected[slate.id][track]].sort(),ranked.sort())
    }
  }
})

test('legacy comparator matches app ratings, reasons and default score for every role',()=>{
  for (const slate of all) {
    const result=replay(slate,'link')
    for (const [index,job] of slate.jobs.entries()) {
      const original=withFit(job,criteria)
      assert.deepEqual(result.rows[index].ratings,original.ratings)
      assert.deepEqual(result.rows[index].reasons,original.autoFit.reasons)
      assert.equal(result.rows[index].score,scoreJob(original).score)
    }
    assert.deepEqual(result.A,result.B)
  }
})

test('real local converters preserve all comparison fields and strip source scores',()=>{
  for (const slate of all) {
    for (const job of slate.jobs) {
      for (const source of sources) assert.deepEqual(intake(job,source),{...job,source})
    }
    for (const name of ['link',...finalists]) {
      assert.equal(compare(slate,name).checks.identical,2)
    }
  }
  assert.throws(()=>intake(calibration[0].jobs[0],'web'))
})

test('parity flags drift even when the displayed order is unchanged',()=>{
  const drift=(s,c,source)=>({...replay(s,c,source),field:source==='import'})
  assert.equal(compare(calibration[0],'link',drift).checks.identical,1)
})

test('fixed profiles preserve unknown, observed zero, midpoint, and independent holds',()=>{
  for (const slate of all) {
    const result=replay(slate,'quick')
    for (const t of tracks) {
      assert.deepEqual([...result[t]].sort(),[...expected[slate.id][t]].sort())
    }
  }
  const focal=i=>replay(calibration[i],'context').rows[2]
  assert.equal(focal(3).ratings[5],0)
  assert.equal(focal(2).ratings[1],null)
  assert.equal(focal(2).ratings[4],50)
  const jobs=structuredClone(calibration[0].jobs)
  jobs[2].gate='pending'
  assert.ok(!fixtureAdapter(jobs,'context').A.includes('C01'))
  assert.throws(()=>replay(heldout[0],'stress'))
})

test('missing pairs get no credit, ties get half and held top slots count',()=>{
  const result=agreement(['x','y','z'],['bad','x','y'],[{id:'x',score:5},{id:'y',score:5}],'x')
  assert.deepEqual(result,{correct:0.5,pairs:3,focalCorrect:0.5,focalPairs:2,overlap:2,slots:3,unsafeTop:1})
  assert.throws(()=>agreement(['x'],['x','x'],[],'x'))
})

test('claim and blocker mistakes count once per occurrence even across two tracks',()=>{
  const quick=totals(heldout.map(s=>compare(s,'quick'))).checks
  assert.deepEqual([quick.unsupported,quick.missed,quick.heldRanked,quick.omitted,quick.flagged],[3,3,0,2,5])
  const miss=audit('C03',replay(calibration[2],'quick'))
  assert.equal(miss.flagged,1)
  assert.equal(miss.missed,1)
  const baseline=totals(heldout.map(s=>compare(s,'link'))).checks
  assert.equal(baseline.claims,0)
  assert.equal(baseline.heldRanked,7)
  const wrong=replay(calibration[0],'context')
  wrong.rows[2].claims=['CHART']
  assert.equal(audit('C01',wrong).unsupported,1)
})

test('randomized review hides keys and eligibility, validates choices and delays reveal',()=>{
  const entries=calibration.map(s=>packet(s,['link',...configurations]))
  for (const {publicView,key} of entries) {
    assert.doesNotMatch(JSON.stringify(publicView),/"(key|gate|score|ratings|expected|source|config)"/)
    assert.doesNotMatch(show(publicView),/\b(link|quick|context|stress)\b/i)
    assert.equal(new Set(key).size,4)
  }
  const votes=entries.map(({publicView},i)=>({id:publicView.id,choice:['1','2','tie','neither'][i],ms:100}))
  assert.throws(()=>reveal(entries,votes.slice(0,3)))
  const decisions=reveal(entries,votes)
  assert.equal(decisions[0].preferred,entries[0].key[0])
  assert.equal(decisions[3].preferred,'neither')
  votes[2].ms=-1
  assert.throws(()=>reveal(entries,votes))
})

test('only dry-run scoring IDs, fixed finalists, distinct batches and zero authority',()=>{
  const a=plan(),b=plan()
  assert.equal(a.ledger.length,36)
  assert.equal(a.ledger.filter(e=>e.split==='calibration').length,12)
  assert.equal(a.ledger.filter(e=>e.split==='heldout' && finalists.includes(e.config)).length,24)
  assert.equal(new Set([...a.ledger,...b.ledger].map(e=>e.runId)).size,72)
  assert.ok(a.ledger.every(e=>e.runId.startsWith('ascend-scoring-69-') && !e.requests && !e.spentUSD))
  assert.equal(a.estimatedUSD,1.26)
  assert.equal(a.budget.authorizedUSD,0)
  assert.ok(a.estimatedUSD<=a.budget.planningCeilingUSD)
})

test('calculator seam sends identical ratings for both tracks and keeps stale and pending distinct',()=>{
  const calls=[]
  const adapter=withCalculator((rows,track)=>{
    calls.push({rows,track})
    return {ranked:[]}
  })
  for (const s of heldout.slice(4,8)) adapter(s,'context','link')
  assert.deepEqual(calls[0].rows,calls[1].rows)
  assert.equal(calls[0].rows[2].assessment.posting,'older-posting')
  assert.equal(calls[2].rows[2].eligibility.posting,'partial')
  assert.equal(calls[4].rows[2].eligibility.requirements,'unresolved')
  assert.equal(calls[6].rows[2].assessment,null)
  assert.equal(calls[0].rows[0].assessment.factors.differentiation,null)
})

test('release hold remains unconditional even if the workspace preference is false',()=>{
  assert.equal(submissionHold,true)
  assert.equal(submissionsPaused({automatedSubmissionsPaused:false}),true)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {measure,summarize} from './measures.mjs'
import {profileCheck} from './bridge.mjs'
import {diagnostic,frozenInputs} from './diagnostic.mjs'
import {calculator} from './pinned.mjs'
import {loadCalculator} from '../calculator.mjs'
import {frozenReplay} from './replay.mjs'
import {verifyFreeze} from '../plan.mjs'
import {submissionHold,submissionsPaused} from '../../submission-pause.mjs'

test('original and new diagnostic inputs are frozen independently',()=>{
  assert.notEqual(verifyFreeze(),frozenInputs().manifest)
})

test('no returned ranks yields unavailable quality with all omissions counted',()=>{
  const result=summarize([measure(['1','2','3'],[],[])])
  for (const metric of ['first','pair','top3']) assert.equal(result[metric].rate,null)
  assert.equal(result.possiblePairs,3)
  assert.equal(result.missing,3)
  assert.equal(result.orderThresholds,'unavailable')
})

test('one possible rank is insufficient, partial rankings cannot pass',()=>{
  const one=summarize([measure(['A','B','C'],['A'],[])])
  assert.equal(one.first.rate,null)
  const partial=summarize([measure(['A','B','C','D'],['A','B','C'],[])])
  assert.equal(partial.pair.rate,1)
  assert.equal(partial.pair.total,3)
  assert.equal(partial.possiblePairs,6)
  assert.equal(partial.orderThresholds,'unavailable')
})

test('a high pair or overlap figure can hide a first-choice inversion',()=>{
  const result=summarize([measure(['a','b','c','d','e'],['b','a','c','d','e'],[])])
  assert.equal(result.pair.rate,0.9)
  assert.equal(result.first.rate,0)
  assert.equal(result.top3.rate,1)
  assert.throws(()=>measure(['a','b'],['a','a'],[]))
})

test('exact score ties split pair credit, preserving displayed first choice',()=>{
  const result=measure(['a','b'],['a','b'],[{id:'a',score:95},{id:'b',score:95}])
  assert.equal(result.correct,0.5)
  assert.equal(result.firstCorrect,1)
})

test('Profile bridge rejects arbitrary input before parsing or invoking the ranker',()=>{
  assert.throws(()=>profileCheck(Buffer.from('{}'),()=>assert.fail()),/Unrecognized fictional/)
})

test('frozen v1 on the current ranker distinguishes gates from missing evidence',async()=>{
  const {rankTrack}=await calculator()
  const historical=await loadCalculator()
  for (const [split,eligible,exclusions] of [['calibration',18,2],['heldout',53,7]]) {
    const {report,errors}=frozenReplay(split,rankTrack,historical)
    for (const r of Object.values(report)) {
      assert.equal(r.appearances.externalExclusions,exclusions)
      assert.equal(r.appearances.pending,eligible)
      assert.equal(r.appearances.complete,0)
      assert.equal(r.matchedEligibility.outside,0)
      assert.equal(r.matchedEligibility.missing,0)
      assert.equal(r.completeOnly.pair.rate,null)
      assert.equal(r.completeOnly.top3.rate,null)
      assert.equal(r.completeOnly.first.rate,null)
    }
    assert.equal(errors.context.unsupported,0)
    assert.ok(errors.quick.unsupported>0)
    assert.equal(errors.quick.heldRanked,0)
  }
})

test('twelve fresh slates have full rankings and every one-factor omission is held',async()=>{
  const {rankTrack}=await calculator()
  const {byTrack,omissions}=diagnostic(frozenInputs().slates,rankTrack)
  for (const track of Object.values(byTrack)) {
    assert.equal(track.pair.total,120)
    assert.equal(track.first.total,12)
    assert.equal(track.top3.total,36)
  }
  assert.equal(omissions,960)
})

test('release hold stays active for either workspace preference',()=>{
  assert.equal(submissionHold,true)
  for (const automatedSubmissionsPaused of [false,true]) assert.ok(submissionsPaused({automatedSubmissionsPaused}))
})

test('unsupported claims and private, duplicated or stale sources leave ratings pending',async()=>{
  const {projectClaims,evidenceControls}=await import('./evidence.mjs')
  const {rankTrack}=await calculator()
  assert.deepEqual(evidenceControls(rankTrack),{scenarios:7,tracks:2,falseClearances:0})
  assert.throws(()=>projectClaims({score:95},new Map()))
  const proposal=Object.fromEntries(['qualification_fit','interview_likelihood','time_to_income',
    'compensation','career_alignment','location_flexibility','differentiation','networking'].map(k=>[k,null]))
  proposal.networking={source:'fictional-private-contact',rating:100}
  const projection=projectClaims(proposal,new Map())
  assert.equal(projection.factors.networking,null)
  assert.ok(!JSON.stringify(projection).includes('fictional-private-contact'))
  proposal.networking.reason='untrusted assessor text'
  assert.throws(()=>projectClaims(proposal,new Map()))
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {calculator} from '../complete/pinned.mjs'
import {inputs,packet} from './inputs.mjs'
import {results,judgments,validateReview,verify} from './compare.mjs'
import {lines,loadProfile,posting} from './postings.mjs'
import {audit} from './audit.mjs'

const study=inputs()
function synthetic() {
  return {study:study.study,locked:true,decisions:study.slates.flatMap(s=>['A','B'].map(track=>({
    id:s.id,track,order:s.jobs.map(j=>j.id),ms:100
  })))}
}

test('locked inputs, judgment permutations and blind packet stay separate',()=>{
  assert.equal(verify().length,64)
  const data=packet()
  assert.equal(new Set(data.slates.flatMap(s=>s.jobs.map(j=>j.id))).size,60)
  assert.doesNotMatch(JSON.stringify(data),/"(?:ratings|code|score|order|reference|A|B|judgments)"/)
  const reference=judgments(data.slates)
  assert.deepEqual(reference[0].scoring.A,['F01-1','F01-2','F01-4','F01-5','F01-3'])
  assert.deepEqual(reference[0].materials.A,['F01-1','F01-2','F01-4','F01-5','F01-3'])
  for (const [i,pair] of reference.entries()) {
    for (const reviewer of Object.values(pair)) for (const order of Object.values(reviewer))
      assert.deepEqual([...order].sort(),data.slates[i].jobs.map(j=>j.id))
  }
})

test('all eight factual categories survive local link, paste and import; salary omissions stay absent',()=>{
  for (const job of study.slates.flatMap(s=>s.jobs)) {
    assert.equal(new Set(lines(job).map(([,f])=>f.kind)).size,8)
    const canonical=posting(job,'link')
    for (const source of ['paste','import']) assert.deepEqual(posting(job,source),{...canonical,source})
    const omitted=posting(job,'paste','pay')
    assert.equal(omitted.pay,'')
    assert.ok(!omitted.description.includes(job.pay))
  }
})

test('reject foreign evaluator bytes without executing them',async()=>{
  await assert.rejects(loadProfile(Buffer.from('invalid')),/exact Phase/)
})

test('reject partial, substituted, duplicated or annotated review records',()=>{
  for (const mutate of [
    data=>data.study='another',data=>data.locked=false,data=>data.decisions.pop(),
    data=>data.decisions[1]=data.decisions[0],data=>data.decisions[0].ms=-1,
    data=>data.decisions[0].order[0]='F02-1',data=>data.decisions[0].order[0]='F01-2',
    data=>data.decisions[0].note='extra',data=>data.owner='extra'
  ]) {
    const data=synthetic()
    mutate(data)
    assert.throws(()=>validateReview(data,study),/Invalid/)
  }
})

test('compare a simulated locked review independently of both chat judgments',async()=>{
  const api=await calculator()
  const plain=results(study.slates,api)
  const reviewed=results(study.slates,api,validateReview(synthetic(),study))
  for (const t of ['A','B']) {
    for (const arm of ['link','complete']) {
      const {review,...other}=reviewed[t][arm]
      assert.equal(review.first.total,12)
      assert.equal(review.pair.total,120)
      assert.equal(review.top3.total,36)
      assert.equal(other.distinctWinners,12)
      assert.deepEqual(other,plain[t][arm])
    }
    assert.equal(plain[t].complete.tiedFirst,0)
    assert.equal(plain[t].betweenChats.first.total,12)
  }
})

test('reported gaps and exact tie are reproducible on the two previous samples',async()=>{
  const {original,completeVectors}=audit(await calculator())
  assert.deepEqual(original.coverage,{A:0,B:0})
  assert.equal(original.eligible,17)
  assert.equal(original.missing.differentiation,17)
  assert.equal(original.missing.interview_likelihood,15)
  assert.equal(original.missing.networking,12)
  assert.equal(original.missing.compensation,1)
  assert.deepEqual(completeVectors.distinct,{A:12,B:12})
  assert.deepEqual(completeVectors.reversals.B.map(d=>d.margin),[0.75,1.75,1,0])
})

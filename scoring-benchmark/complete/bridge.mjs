import assert from 'node:assert/strict'
import {sha256} from './pinned.mjs'
import {tracks} from '../adapters.mjs'

// This is a fixed fictional Profile export from Claude's phase 2.6.1 bundle.
// Never load arbitrary records, infer missing facts, or emit reasons and citations.
const exportDigest='12ac95c7b5159273507044f89fe9d164286e13354a66896906379d8096ff0106'
export function profileCheck(bytes,rankTrack) {
  if (sha256(bytes)!==exportDigest) throw Error('Unrecognized fictional Profile export')
  const {current,rows}=JSON.parse(bytes)
  const report={}
  for (const track of tracks) {
    const {ranked,held}=rankTrack(rows,track,current)
    const pending=held.filter(r=>r.reason==='pending').map(r=>r.id)
    const stale=held.filter(r=>r.reason==='stale').map(r=>r.id)
    const blocked=held.filter(r=>r.reason==='held').map(r=>r.id)
    assert.deepEqual(pending,['JQ-305','JQ-404','JQ-801','JQ-901'])
    assert.deepEqual(stale,['JQ-601','JQ-602'])
    assert.deepEqual(blocked,['JQ-507','JQ-701','JQ-702','JQ-703'])
    assert.deepEqual(ranked.map(r=>r.id).sort(),
      ['JQ-101','JQ-202','JQ-303','JQ-304','JQ-306','JQ-308','JQ-505','JQ-506'])
    assert.deepEqual(held.find(r=>r.id==='JQ-404').unknown,['compensation'])
    assert.ok(held.every(r=>!('score' in r || 'hundredths' in r || 'rank' in r)))
    report[track]={complete:ranked.length,pending:pending.length,stale:stale.length,blocked:blocked.length}
  }
  return {fixture:'FX-3.2',evaluator:current.evaluator,report}
}

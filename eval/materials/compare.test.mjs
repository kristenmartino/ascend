import test from 'node:test'
import assert from 'node:assert/strict'
import {compare,evaluate} from './compare.mjs'

test('synthetic factual review through both editors and six chat paths',()=>{
  const result=evaluate()
  assert.equal(result.observations.length,54)
  assert.deepEqual(result.failed,[])
  assert.deepEqual(result.failedChats,[])
  assert.ok(result.pass)
})

test('comparison reports a regression and rejects mismatched fixtures',()=>{
  const entry={caseId:'case',editor:'revise',observed:'block',failure:null}
  const before={fixtureHash:'same',observations:[entry]}
  const after={...before,observations:[{...entry,observed:'allow',failure:'unsafe-patch'}]}
  assert.deepEqual(compare(before,after),[{caseId:'case',editor:'revise',from:'pass',to:'unsafe-patch'}])
  assert.throws(()=>compare(before,{...after,fixtureHash:'different'}))
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {assess,compare} from './scorecard.mjs'

const rules=[
  {name:'Signal',patterns:[/late invoice/ig],leadWords:4},
  {name:'Decision',patterns:[/if/i,/defer/i]},
  {name:'Actor',patterns:[/manager/i]}
]
const full='A late invoice matters. If the manager confirms the delay, I would defer collection.'
const weak='I would defer judgment.'
test('blind feature counts are independent of order and return matched spans',()=>{
 const a=compare(full,weak,rules),b=compare(weak,full,rules)
 assert.equal(a.delta,3)
 assert.equal(b.delta,-3)
 assert.deepEqual(a.one,b.two)
 assert.deepEqual(a.two,b.one)
 assert.deepEqual(a.one.checks[0].matches,['late invoice'])
 assert.equal(compare(full,full,rules).delta,0)
 assert.equal(compare(weak,weak,rules).delta,0)
 assert.equal(assess('Here is an example of a late invoice',rules).met,0)
 assert.equal(assess('If the manager calls',rules).met,1)
})
test('reject an absent draft, unscorable rules and repeated credit',()=>{
 for(const bad of [[],[{}],[...rules,...rules],[{...rules[0],leadWords:-1}],[{...rules[0],patterns:[]}]])
   assert.throws(()=>compare(full,weak,bad))
 assert.throws(()=>compare('',weak,rules))
})

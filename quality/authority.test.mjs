import test from 'node:test'
import assert from 'node:assert/strict'
import {checkPassage} from './factual.mjs'

function pair(text,limits,ok,bad){
  const ctx={profile:{jobs:[]},evidence:[{id:'x',text,limits}]}
  assert.deepEqual(checkPassage(ctx,ok,['x']).issues,[],ok)
  assert.ok(checkPassage(ctx,bad,['x']).issues.length,bad)
}
test('restricted permissions cannot expand to new audiences, uses or dates',()=>{
  pair('I obtained permission to play the demo at the staff meeting.',[],
    'The speaker authorized my demo at the staff meeting.',
    'The speaker authorized my demo at the staff meeting and online.')
  pair('I compiled a shortlist for public comment.',[],
    'I compiled a shortlist for public comment.',
    'The board cleared my shortlist for installation.')
  pair('I had authority to approve changes on Tuesday only.',[],
    'I had authority to approve changes on Tuesday only.',
    'I had authority to approve changes on Tuesday and continuing through Friday.')
})
test('signatures stay with their principal and authorized actors',()=>{
  pair('I signed on behalf of Eastwind, with the seller signing separately.',[],
    'My signature was on behalf of Eastwind.','My signature was on behalf of the seller.')
  pair('I sent an invoice after Mei signed it.',[],
    'I sent an invoice after Mei signed it.','I sent an invoice with my signature on it.')
  pair('I checked the label. The printer signed off on it.',[],
    'The label was signed off by the printer.','The label was signed off by the printer and me.')
})
test('granting one right does not delegate another',()=>{
  pair('I gave Jo authority to approve refunds.', ['Only I may appoint a substitute.'],
    'Jo can approve refunds and I can appoint a substitute.',
    'Jo can approve refunds and Jo can appoint a substitute.')
  pair('I had authority to negotiate a schedule.',[],
    'The chair authorized me to negotiate a schedule.',
    'The chair authorized me to accept a schedule.')
})

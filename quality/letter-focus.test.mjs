import test from 'node:test'
import assert from 'node:assert/strict'
import {focusChoices,letterConcern} from './letter-focus.mjs'
import {researchPath} from './employer-site.mjs'

test('a tie can favor a fresh example without removing stronger evidence',()=>{
 const pool=[{key:'a'},{key:'b'}]
 function matched(score,used){
   const pairs=[{score:10,choices:[{key:'a',score:10},{key:'b',score}]}]
   return focusChoices(pairs,pool,new Set(used))[0].examples.map(x=>x.key)
 }
 assert.deepEqual(matched(9,['a']),['b'])
 assert.deepEqual(matched(3,['a']),['a'])
 assert.deepEqual(matched(9,[]),['a','b'])
 assert.deepEqual(matched(9,['a','b']),['a','b'])
})
test('distinguish a proposed decision from an invented incident, scale, infrastructure, or agency client',()=>{
 const reason=s=>letterConcern(s,'Sample Markets','Reconcile shipment records for our client.')
 assert.equal(reason('If a shipment arrived late, I would check the delivery date.'),'')
 for(const text of ['A shipment was delayed yesterday.','The shipment count implies high volume.',
    'I would check shipment records against your existing API.','The client uses shipment tracking.','I would run a check on shipment dates.',
    'I would talk with the team.', 'Your mission statement mentions shipment tracking.', 'I would use existing shipment systems.'])assert.ok(reason(text),text)
})
test('public product and use-case pages must still use a plain informational URL',()=>{
 for(const path of ['how-it-works','features','product/reporting','use-cases/reconciliation'])assert.ok(researchPath('https://publisher.invalid/'+path))
 for(const path of ['product/account','features/contact','features/signUp','use-cases/a?b=c','features/../private'])assert.ok(!researchPath('https://publisher.invalid/'+path))
})

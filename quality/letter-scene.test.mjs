import test from 'node:test'
import assert from 'node:assert/strict'
import {openingKey,sceneConcern,objectScore} from './letter-scene.mjs'
test('repeated openings are compared locally without an employer name',()=>{
 const a='At Lot A, the choice starts with a return.'
 const key=openingKey(a,'Lot A')
 assert.ok(!key.includes('lot'))
 const last='I would check the effective date before issuing a refund.'
 assert.ok(sceneConcern('At Lot B, the choice starts with an order.',last,'Lot B',new Set([key])))
 assert.equal(sceneConcern('Which date belongs on the credit at Lot B?',last,'Lot B',new Set([key])),'')
})
test('reject prompt echoes and questions that presuppose a real incident',()=>{
 for(const line of ['I would pay close attention to the queue.','I’d want to learn from a specific example.', 'I would ask how the team fixed the discrepancy.']){
   assert.ok(sceneConcern(line,'I would check the dates.','Example',new Set()))
 }
 assert.equal(sceneConcern('Would a return change the total?','I would check the dates.','Example',new Set()),'')
})
test('direct objects shared by the role and the company receive more weight than generic process terms',()=>{
 const text='Reconcile vendor invoices.'
 assert.ok(objectScore(text,'Route each invoice to the owner.','I reconciled invoices.')>objectScore(text,'Route each invoice to the owner.','I developed reporting systems.'))
})

import {letterConcern} from './letter-focus.mjs'
test('company detail alone does not excuse role play or an unrelated proposed duty',()=>{
 assert.ok(sceneConcern("Imagine you are running a store.",'I would check returns.','Example',new Set()))
 const duty='Own reporting dashboards for regional directors and define accurate revenue metrics.'
 const note='Example runs neighborhood stores and offers delivery.'
 assert.ok(letterConcern('At Example I would choose which stores get delivery vans.', 'Example',duty,note))
 assert.equal(letterConcern('At Example I would split revenue by delivery and in-store sales for the regional directors.', 'Example',duty,note),'')
})

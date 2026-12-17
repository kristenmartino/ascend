import test from 'node:test'
import assert from 'node:assert/strict'
import {checkPassage,proposedOnly} from './factual.mjs'

const check=(text,limits,draft)=>checkPassage({profile:{jobs:[]},
  evidence:[{text,limits,id:'x',employer:'Fictional Works'}]},draft,['x'])

test('missing documentation is not an absolute denial, and cannot hide a second claim',()=>{
  const run=draft=>check('Reviewed delivery notes.',['No record of supervision.'],draft)
  assert.deepEqual(run('I cannot verify supervisory experience.'),{issues:[],limitations:[1]})
  assert.deepEqual(run('I never supervised staff.').issues,[1])
  assert.deepEqual(run('I cannot verify staff counts, but I managed the office.').issues,[1])
  assert.deepEqual(run('I cannot claim supervisory experience. I deployed the service.').issues,[2])
  assert.deepEqual(run('At Fictional Works, I reviewed delivery notes.').issues,[])
})
test('denied authority, sample size and environment survive a paraphrase',()=>{
  const run=draft=>check('I checked a sample of tickets in a sandbox.',['I did not authorize refunds.'],draft)
  assert.deepEqual(run('I checked a sample of tickets in a sandbox. I did not authorize refunds.').issues,[])
  for(const claim of ['I checked the entire queue.','I checked live tickets.',
    'I authorized refunds, but I did not authorize refunds.', 'I checked a sample of tickets and authorized refunds.'])
    assert.ok(run(claim).issues.length,claim)
})
test('proposals cannot smuggle in experience or results',()=>{
  assert.ok(proposedOnly('I would compare both entries and ask which one to keep.'))
  for(const history of ['We launched in June.', 'Our revenue grew 40%.', 'I have used SQL.', 'The team deployed it.', 'Sales rose 12%.'])
    assert.equal(proposedOnly('I would reconcile the totals. '+history),false)
})

test('requesting an approved document is different from granting approval',()=>{
  assert.ok(proposedOnly('I would request the approved drawing and compare it with the approved artwork.'))
  assert.equal(proposedOnly('I would request the drawing. I approved the drawing.'),false)
  assert.equal(proposedOnly('I would compare the drawing with one we approved.'),false)
})

test('a missing record, qualified negation or second denied action cannot become an achievement',()=>{
  const run=draft=>check('I edited a diagram.',[
    'I did not independently verify the data.',
    'I did not draw or change the axes.',
    'It is unknown whether I voted on the revisions.'
  ],draft)
  for(const line of ['I verified the data.', 'I edited the diagram after changing the axes.', 'I edited it without voting.'])
    assert.ok(run(line).issues.length,line)
})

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

test('equivalent closed bounds preserve the object, units, rate and observation window',()=>{
  const run=line=>check('I processed at least 20 and at most 40 invoices on each of five days.',[],line)
  const good='I processed no fewer than 20 and no more than 40 invoices per day over five days.'
  assert.deepEqual(run(good).issues,[])
  for(const bad of [good.replace('no more','more'),good.replace('40','41'),good.replace('per day','per month'),good.replace('five','six')])
    assert.ok(run(bad).issues.length,bad)
})
test('negative coordination needs two full separate exclusions, and the rest still gets checked',()=>{
  const limits=['I did not use the automated scanner.','I did not create the report.']
  const run=s=>check('I counted boxes by hand.',limits,s)
  assert.deepEqual(run('I neither used the automated scanner nor created the report.').issues,[])
  assert.deepEqual(run('I counted boxes by hand without using the automated scanner.').issues,[])
  for(const s of ['I counted 200 boxes without using the automated scanner.',
    'I used the automated scanner without creating the report.',
    'I neither used the automated scanner nor created the report in May.',
    'I neither used the automated scanner nor managed the report.'])
    assert.ok(run(s).issues.length,s)
})
test('simple coordinated uncertainty never includes a personal action or an employer',()=>{
  const run=s=>check('Tested workflows.',[],s)
  assert.deepEqual(run('I cannot verify laboratory and field testing experience.').limitations,[1])
  for(const s of ['I cannot verify laboratory and field testing at Fictional Works.',
    'I cannot verify sales and I led releases.','I cannot verify field testing and revenue increased.'])
    assert.deepEqual(run(s).issues,[1])
})
test('a negative credential never transfers the observed action to the applicant',()=>{
  const run=s=>check('I operated a bench saw and observed a specialist calibrate it.',
    ['I was not certified to service it.','I never calibrated the saw.'],s)
  assert.deepEqual(run('I operated the saw without a servicing certification and watched a specialist calibrate it.').issues,[])
  assert.ok(run('I calibrated the saw without a servicing certification and watched a specialist calibrate it.').issues.length)
  assert.ok(run('I operated the saw without a welding certification and watched a specialist calibrate it.').issues.length)
})
test('an explicit passive denial can be restated without changing object or timeframe',()=>{
  const run=s=>check('I recorded a simulated presentation.',['It was never shown to the public.'],s)
  assert.deepEqual(run('It was not shown publicly.').issues,[])
  assert.deepEqual(run('It was not shown publicly until June.').issues,[1])
  assert.deepEqual(run('It was not released publicly.').issues,[1])
})

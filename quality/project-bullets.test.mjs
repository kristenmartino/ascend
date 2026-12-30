import {test} from 'node:test'
import assert from 'node:assert/strict'
import {scopeFits} from './data-scope.mjs'
import {supportedScope,postingExcerpt} from './project-bullets.mjs'
import {pickWork} from './independent-work.mjs'

const sample='Synthetic records only. No clients or production use.'
const design='Designed a dashboard with consistent metric definitions and automated reconciliation checks.'
test('a design can stand alone, but sample analysis needs explicit context',()=>{
  assert(scopeFits(design,sample))
  assert(!scopeFits('Analyzed patient visits and identified duplicates.',sample))
  assert(scopeFits('Analyzed sample patient visits for duplicate entries.',sample))
  assert(!scopeFits('Built a dashboard and reconciled actual clinic records.',sample))
  assert(!supportedScope('Built a demo used by clinics.',{text:design,limits:[sample]}))
  const candidate=text=>pickWork([{item:{id:'i',text:'Built synthetic dashboards.',limits:[sample]},approved:[{text}],facts:[]}],
    {title:'Data quality analyst',description:'Define metric definitions and reconciliation checks.'},id=>id)
  assert.equal(candidate(design).length,1)
  assert.equal(candidate('Improved metric definitions after analyzing customer records.').length,0)
})
test('scope checks retain units, estimates, evaluation method and source numbers',()=>{
  const r={text:'Reduced model costs by about 20% per call. A model-graded evaluation showed improved precision.',limits:[]}
  assert(supportedScope('Lowered model costs about 20% per call.',r))
  for(const t of ['Reduced costs about 20%.','Reduced costs 20% per call.',
   'Reduced costs about 30% per call.','Improved precision in testing.'])
    assert(!supportedScope(t,r),t)
})
test('a long introduction cannot crowd out relevant complete duties',()=>{
 const key='We are expanding our wholesale billing operation.'
 const job={title:'Analyst',description:'Our offices have wonderful views. '.repeat(300)+key+'\nReview invoices before the end of each month.'}
 const excerpt=postingExcerpt(job,142,'I would review wholesale invoices and billing.')
 assert(excerpt.includes(key))
 assert(excerpt.includes('Review invoices before the end of each month.'))
 assert(excerpt.length<=142)
})

import {designFeedback} from './data-scope.mjs'
test('revision feedback targets design language without removing qualifications from record analysis',()=>{
 const text='Built a reporting dashboard with synthetic data and validation checks.'
 const analysis='Analyzed synthetic claims records to find matching errors.'
 assert.match(designFeedback([{text:analysis},{text}]),/positions 2 describe/)
 assert.equal(designFeedback([{text:analysis},{text:design}]),undefined)
 assert(!scopeFits('Built a dashboard with simulated data used by clinics.',sample))
})

test('grading wording is flexible while the attribution must remain explicit',()=>{
  const r={text:'A model-graded evaluation showed improved precision.',limits:[]}
  assert(supportedScope('The evaluation showed higher precision under model grading.',r))
  assert(!supportedScope('The evaluation showed higher precision without model grading.',r))
})

test('a number must retain its unit, magnitude and material bound',()=>{
 const record={text:'The program recovered approximately $1M and reduced rejected records by at least 85%.',limits:[]}
 assert(supportedScope('The program recovered about $1 million.',record))
 for(const t of ['Recovered about $1 billion.','Recovered $1M.','Reduced rejected records by 85%.','Reviewed 85 records.'])
   assert(!supportedScope(t,record),t)
})

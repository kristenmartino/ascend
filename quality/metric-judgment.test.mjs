import test from 'node:test'
import assert from 'node:assert/strict'
import {metricGuide,metricReview} from './metric-judgment.mjs'
import {recruiterRead} from './recruiter.mjs'
import {guidance} from '../resume-sections.mjs'
import {careerRules} from '../career-brief.mjs'
import {instructions as assistant} from '../tailor.mjs'
import {instructions} from './desktop.mjs'
import {strategyTask,planAuditTask} from './application-plan.mjs'
const read=(body,opening='Finance and operations analyst.')=>recruiterRead(
  'Name\nprivate@example.invalid\n\nSUMMARY\n'+opening+'\n\nEXPERIENCE\n\nExample\nConsultant  |  2020 – 2024\n• '+body,{title:'Coordinator'}).join(' ')
test('independent of job family, a secondary projected total prompts an editorial decision',()=>{
 for(const t of ['Reduced cost per query by 21%, lowering projected monthly spending from $56 to $44.',
  'Cut costs per order by 30%.\n• Modeled annual savings of 12%.',
  'Lowered expense per unit by 5%, with estimated annual spending of €9M.'])
   assert.match(read(t),/projection/)
 assert.doesNotMatch(read('Modeled monthly spending of $85 for the pilot.'),/projection/)
 assert.match(read('Cut processing cost per record by 21%. Monthly costs fell by 11%.'),/total bill/)
})
test('avoid headline repetition even across formatting variants and separate unrelated measures',()=>{
 assert.match(read('Cut the product catalog by more than 50%.','Reduced the catalog by more than half.'),/opening and the work history/)
 assert.match(read('Recovered $2M in missed charges.','Recovered $2 million in fees.'),/opening and the work history/)
 assert.doesNotMatch(read('Reduced the catalog by 40%.','Increased revenue by 40%.'),/opening and the work history/)
})
test('a unit or business outcome survives, a percentage without a subject gets a question',()=>{
 for(const t of ['Improved efficiency by 21%.','Reduced costs by about 90%.'])assert.match(read(t),/percentage measures/)
 for(const t of ['Reduced compute cost per call by 74%.','Designed 850 test cases and led user testing.',
 'Recovered $2M and reduced rejected invoices by 67%.','Lowered costs by 18% from the prior year.'])
  assert.doesNotMatch(read(t),/percentage measures|sample count|projection|per-unit/)
})
test('review small comparisons throughout the résumé and recognize a decision threshold',()=>{
 assert.match(read('Precision rose from 71.3% to 72.5%.'),/decision the test/)
 assert.match(read('Tested recall on 240 records.'),/sample count/)
 assert.doesNotMatch(read('Released when precision rose from 85% to 86% and met the safety threshold.'),/sample count/)
})
test('do not compare unrelated employers or inspect non-work metadata',()=>{
 const text='Reduced costs per unit by 25%.\n\nOther employer\nAdvisor  |  2016 – 2018\n• Estimated monthly spending of $10.\n\nEDUCATION\nCut spending 20%.'
 assert.doesNotMatch(read(text),/projection|percentage measures|private@/)
})
test('generation, revision, critique and passage edits share the rule without changing factual verdicts',()=>{
 for(const prompt of [careerRules,assistant,instructions.writer,instructions.revise,strategyTask,
    guidance('summary'),guidance('experience'),guidance('project')])assert.ok(prompt.includes(metricGuide))
 assert.ok(instructions.reviewer.includes(metricReview))
 for(const prompt of [planAuditTask,guidance('education'),guidance('skills')]){
   assert(!prompt.includes(metricGuide))
   assert(!prompt.includes(metricReview))
 }
})
import {summaryMetricNote} from './metric-judgment.mjs'
test('revision note checks only selected evidence and never forwards private wording',()=>{
 const text='Recovered $4M for Private Example.'
 const first={ids:['one'],summary:[{text}]}
 const brief={evidence:[{id:'two',text}]}
 assert.equal(summaryMetricNote(first,brief),undefined)
 first.ids=['two']
 assert.match(summaryMetricNote(first,brief),/opening and the work history/)
 assert.doesNotMatch(summaryMetricNote(first,brief),/Private|4M/)
 assert.match(summaryMetricNote({...first,summary:[{text:'Improved efficiency 75%.'}]},brief),/percentage/)
})

import {trimRepeatedOutcome} from './metric-judgment.mjs'
test('match the second outcome of a combined record and a different result reintroduced on revision',()=>{
 const text='The initiative recovered about $3M and reduced rejected billing records by at least 65%, confirmed by Finance.'
 const brief={evidence:[{id:'work',text}]}
 const action='Led a cross-functional program to resolve invoice discrepancies'
 const sentence=result=>({ids:['work'],summary:[{ids:['work'],text:action+' that '+result+'.'}]})
 for(const clause of ['reduced rejected billing records by at least 65%, as verified by Finance','recovered approximately $3 million, a result verified by Finance']){
   const plan=sentence(clause)
   assert.match(summaryMetricNote(plan,brief),/opening and the work history/)
   const clean=trimRepeatedOutcome(plan,brief)
   assert.deepEqual(clean.summary,[{ids:['work'],text:action+'.'}])
   assert.equal(trimRepeatedOutcome(clean,brief),clean)
   assert.equal(summaryMetricNote(clean,brief),undefined)
   assert(plan.summary[0].text.includes(clause))
 }
 for(const clause of ['recovered $4 million','recovered $3M only in a pilot','reduced rejected billing records by 65% for one supplier','increased revenue by 65%']){
   const plan=sentence(clause)
   assert.equal(trimRepeatedOutcome(plan,brief),plan)
 }
 const plan=sentence('recovered $3 million')
 const changed={...plan,experience:[{ids:['work'],text:action+'.'}]}
 assert.equal(trimRepeatedOutcome(changed,brief),changed)
 for(const source of [{id:'work',text,independent:true},{id:'other',text}]){
   assert.equal(trimRepeatedOutcome(plan,{evidence:[source]}),plan)
 }
})

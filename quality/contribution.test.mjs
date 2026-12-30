import test from 'node:test'
import assert from 'node:assert/strict'
import {contributionFeedback,contributionGuide,contributionReview,contributionNote,trimRoutineSplit} from './contribution.mjs'
import {recruiterRead} from './recruiter.mjs'
import {careerRules} from '../career-brief.mjs'
import {instructions as assistant} from '../tailor.mjs'
import {instructions} from './desktop.mjs'
import {guidance} from '../resume-sections.mjs'
import {employmentUnit} from './employment-bullets.mjs'

const plain='Compared supplier invoices with purchase orders.'
const source=Object.freeze({id:'record',text:'Reviewed supplier invoices against orders, both independently and with analysts.',limits:['No audit leadership.']})
const brief={role:{title:'Analyst',company:'Example'},evidence:[source],employment:[[source.id]]}
const draft={ids:[source.id]}
test('recruiter flags redundant distinctions once and preserves substantive collaboration',()=>{
 const before=plain.slice(0,-1)+', working independently on some reviews and alongside senior analysts on others.'
 assert.ok(contributionNote('Compared invoices, checking some amounts independently and others with the purchasing team.'))
 const read=text=>recruiterRead('Candidate\n\nEXPERIENCE\n• '+text)
 assert.deepEqual(read(before+'\n• '+source.text),[contributionNote(before)])
 for(const t of [plain,'Assisted a team in reviewing invoices.','Independently tested the fix and worked with engineers to release it.',
   'Estimated savings with analysts. The team implemented the change.','Worked alongside engineers to resolve defects.'])
   assert.equal(contributionNote(t),'')
})
test('revision sees one location and no copied evidence, with no nudge for an already revised record',()=>{
 const note=contributionFeedback(draft,brief)
 assert.match(note,/evidence entry 1/)
 assert.doesNotMatch(note,/supplier|analysts/)
 assert.equal(contributionFeedback({...draft,experience:[{ids:draft.ids,text:plain}]},brief),'')
 assert.match(contributionFeedback({ids:[]},brief),/evidence entry 1/)
 assert.equal(contributionFeedback({ids:[]},{...brief,employment:[['record','other']]}),'')
 for(const part of ['experience','summary','bullets','letter','answers']){
   assert.ok(contributionFeedback({...draft,[part]:[source]},brief).includes(part+' entry 1'))
 }
})
test('a shorter bullet cannot turn participation into leadership',()=>{
 const check=text=>employmentUnit(brief,{...draft,experience:[{text,ids:draft.ids}]},new Map([[source.id,source]]),Boolean,assert.ok)
 assert.doesNotThrow(()=>check('Reviewed supplier invoices against orders.'))
 assert.throws(()=>check('Led supplier invoice audits.'),/employment bullet/)
})
test('only a redundant closing clause with the same action and team can be cut before audit',()=>{
 const base='Reviewed supplier invoices against purchase orders'
 const sentence=base+', conducting some checks independently and others with analysts.'
 const plan=text=>({experience:[{text,ids:[source.id]}]})
 for(const text of [sentence,base+', including assessments with analysts.',base+', partnering with analysts on some assessments.',base+', including assessments performed with analysts.',base+', working independently on some reviews and alongside analysts on others.']){
   const before=plan(text)
   const after=trimRoutineSplit(before,brief)
   assert.deepEqual(after,plan(base+'.'))
   assert.equal(before.experience[0].text,text)
   assert.equal(trimRoutineSplit(after,brief),after)
 }
 for(const text of [sentence.replace('Reviewed','Led'),sentence.replace('supplier','all supplier'),
   sentence.replace('analysts','managers'),sentence.replace('with analysts','under supervision'),
   base+', collaborating with analysts on some software changes.',base+', including checks conducted with auditors.',base+', including reviews supervised by analysts.',
   base+', including checks completed with analysts and two additional approvals.',
   sentence+' A supervisor approved exceptions.',source.text]){
   const before=plan(text)
   assert.equal(trimRoutineSplit(before,brief),before)
 }
 const before=plan(sentence)
 assert.equal(trimRoutineSplit(before,{evidence:[{...source,text:base+'.'}]}),before)
})
test('shared writing and passage guidance preserves scope without changing education or skills',()=>{
 for(const prompt of [careerRules,assistant,instructions.writer,instructions.revise,guidance('experience'),guidance('project'),guidance('summary')])
   assert.ok(prompt.includes(contributionGuide))
 assert.ok(instructions.reviewer.includes(contributionReview))
 for(const section of ['education','skills'])assert.ok(!guidance(section).includes(contributionGuide))
})

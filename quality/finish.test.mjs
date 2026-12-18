import test from 'node:test'
import assert from 'node:assert/strict'
import {finishDraft,internalAudience} from './finish.mjs'
import {checkPassage} from './factual.mjs'

const job={name:'Example, Inc.',id:'employed'}
const ctx={profile:{jobs:[job,{...job,id:'older'}]},strategy:{questions:[{label:'Describe a project where you used SQL to validate sales data.'}]}}
const item={job:job.id,employer:job.name,contribution:'personal',limits:[],id:'mapping',
 text:'Owned the field mappings for the sales implementation; wrote SQL to validate invoice amounts.',
 others:'Developers implemented the feeds.'}
const other={...item,id:'report',job:'older',text:'Built monthly planning reports.',firstPerson:'I built monthly planning reports.'}
const request={evidence:[other,item]}
const report={flags:['check','check'],repairs:[{part:'letter'},{part:'answer 1'}]}
const prefix='At Example, I wrote SQL to validate invoice amounts for the sales implementation.'
const draft={resume:'• '+item.text,coverLetter:'Dear team,\n\n'+other.firstPerson+' '+prefix+'\n\n[NAME]',
 answers:[prefix+' I owned the field mappings. '+item.others],notes:{letterIds:['mapping','report'],answerIds:[['mapping']]}}
test('a repeated checked action stays in the answer with the original ownership and credit',()=>{
 const d=structuredClone(draft)
 assert.deepEqual(finishDraft(ctx,draft,d,request,report),['letter','answer 1'])
 assert.equal(d.coverLetter,'Dear team,\n\nI built monthly planning reports.\n\n[NAME]')
 assert.deepEqual(d.notes.letterIds,['report'])
 assert.equal(d.answers[0],'I owned the field mappings for the sales implementation. I wrote SQL to validate invoice amounts. Developers implemented the feeds.')
 for(const [text,ids] of [[d.coverLetter,d.notes.letterIds],[d.answers[0],d.notes.answerIds[0]]])
  assert.deepEqual(checkPassage({...ctx,...request},text,ids).issues,[])
})
test('never hide a change to the actor, attribution, qualifier, scope or project',()=>{
 for(const edit of [
  d=>d.answers[0]=d.answers[0].replace('Developers','I'),
  d=>d.answers[0]+=' This saved $300.',
  d=>d.coverLetter=d.coverLetter.replace('Example','Other'),
  d=>d.coverLetter=d.coverLetter.replace('invoice','all invoice'),
  d=>d.notes.letterIds=['report'],
  d=>d.notes.answerIds=[['report']],
  d=>d.coverLetter=d.coverLetter.replace('monthly','weekly'),
  d=>d.coverLetter=d.coverLetter.replace('sales','pilot')
 ]){
  const d=structuredClone(draft);edit(d)
  const before=structuredClone(d)
  assert.deepEqual(finishDraft(ctx,draft,d,request,report),[])
  assert.deepEqual(d,before)
 }
})
test('a named internal audience requires an exact role, scope restriction and a prior verbatim source',()=>{
 const e={...item,employer:'Example Labs',job:'dev',id:'product',limits:['Software was internal-customer-facing'],
   text:'Developed and tested customer-facing support features in Ruby; helped document fixes.'}
 const c={...ctx,evidence:[e],profile:{jobs:[{name:e.employer,id:e.job}]}}
 const r={flags:['Check résumé text and employer · test'],repairs:[]}
 const full={resume:e.employer+'\n• '+e.text}
 const d={...draft,notes:{letterIds:[]},resume:'Example Labs\n• Developed and tested support features for internal customers in Ruby.'}
 assert.ok(internalAudience(e))
 for(const [first,bullet,source] of [[{},d,e],[full,d,{...e,limits:[]}],[full,{...d,resume:d.resume.replace('internal','external')},e],[full,{...d,resume:d.resume.replace('Labs','House')},e]]){
   assert.deepEqual(finishDraft({...c,evidence:[source]},first,bullet,{evidence:[source]},r),[])
 }
 assert.deepEqual(finishDraft(c,full,d,{evidence:[e]},r),['résumé'])
 assert.equal(d.resume,full.resume)
})
test('a bare employer prefix may be removed only for an exact personal sentence and a unique employer',()=>{
 const e={...item,text:'Owned the backlog. Led refinement.'}
 const d={...draft,coverLetter:'At Example, I owned the backlog. I led refinement.'}
 const mixed={...ctx,profile:{jobs:[job,{id:'different',name:'Example'}]}}
 assert.deepEqual(finishDraft(mixed,draft,d,{evidence:[other,e]},report),[])
 assert.deepEqual(finishDraft(ctx,draft,d,{evidence:[other,e]},report),['letter'])
 assert.equal(d.coverLetter,'I owned the backlog. I led refinement.')
})

test('restore the complete validation answer when only the project-first wording is flagged',()=>{
 const answer='For the sales implementation at Example, I wrote SQL to validate invoice amounts. I owned the field mappings. Developers implemented the feeds.'
 const one={flags:['answer'],repairs:[{part:'answer 1'}]}
 const original={...draft,answers:[answer],coverLetter:other.firstPerson,notes:{letterIds:['report'],answerIds:[['mapping']]}}
 const d=structuredClone(original)
 assert.deepEqual(finishDraft(ctx,original,d,request,one),['answer 1'])
 assert.deepEqual(d,{...original,answers:['I owned the field mappings for the sales implementation. I wrote SQL to validate invoice amounts. Developers implemented the feeds.']})
 assert.deepEqual(checkPassage({...ctx,...request},d.answers[0],d.notes.answerIds[0]).issues,[])
 for(const altered of [answer.replace('Example','Another'),answer.replace('sales','other'),
  answer.replace('Developers','I'),answer.replace('invoice','all invoice'),answer.replace('field','system'),
  answer.replace('wrote','designed'),answer.replace(' Developers implemented the feeds.',''),answer+' I saved 20%.']){
  const copy=structuredClone(original)
  copy.answers[0]=altered
  assert.deepEqual(finishDraft(ctx,original,copy,request,one),[])
  assert.equal(copy.answers[0],altered)
 }
 for(const c of [{...ctx,strategy:{questions:[{label:'Which employer did you do this for?'}]}},
  {...ctx,profile:{jobs:[job,{id:'another',name:'Example'}]}}])
   assert.deepEqual(finishDraft(c,original,structuredClone(original),request,one),[])
})

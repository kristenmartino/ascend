import test from 'node:test'
import assert from 'node:assert/strict'
import {answerIndex,collectAnswers,withAnswers,restoreAnswers,sessionPreference,recheckValues,answerScope} from './answer-memory.mjs'
import {reuseAnswers} from './screening.mjs'

const job={id:'A',company:'Birch',title:'Analyst',country:'US',location:'Miami, FL'}
const question=(label,key=label)=>({key,label,kind:'combo',choices:['Yes','No']})
const now=question('Do you currently require sponsorship?')
const future=question('Will you require sponsorship in the future?')
const both=question('Do you require sponsorship now or in the future?')
const general=question('Do you need sponsorship?')
const pay={label:'What is your expected compensation?',kind:'number',key:'pay',choices:[]}
const check=(questions,answers)=>({questions,answers,screen:true,at:Date.now(),confirmed:false,digest:'a'.repeat(64)})
const batch=(questions,answers,base={})=>collectAnswers([{job,check:check(questions,answers)}],answerIndex(base))
const save=(questions,answers,base={})=>withAnswers(base,batch(questions,answers,base))
test('Answers | stored period conflicts block both directions without silently deleting related facts',()=>{
  for(const [a,b] of [[both,now],[both,future],[general,future],[general,both]]){
    const first=save([a],['No']),second=save([b],['Yes'])
    assert.throws(()=>save([b],['Yes'],first),/sponsorship/)
    assert.throws(()=>save([a],['No'],second),/sponsorship/)
    assert.throws(()=>save([a,b,pay],['No','Yes','80000']),/sponsorship/)
    assert.equal(first.answerBook.length,1)
  }
  assert.throws(()=>save([now,future,both],['No','No','Yes']),/sponsorship/)
  const retained=save([both],['No'],save([now,future],['No','No']))
  assert.equal(retained.answerBook.length,3)
  assert.deepEqual(restoreAnswers(job,check([general],['']),answerIndex(save([now,future],['Yes','No']))).answers,[''])
})
test('Answers | same fact across roles conflicts even when one answer matches storage, stale batch cannot save a subset',()=>{
  const first={job,check:check([now],['No'])}
  for(const other of [check([now],['Yes']),{...check([pay],['100']),at:0}]){
    const plan=collectAnswers([first,{job:{...job,id:'B'},check:other}],answerIndex(save([now],['No'])))
    assert.throws(()=>withAnswers({},plan))
  }
})
test('Answers | U.S. timing, role compensation, exact options and sensitive or unrecognized prompts',()=>{
  const data=save([pay,now],['89000','Yes'])
  assert.ok(data.answerBook.every(sessionPreference))
  assert.match(answerScope(data.answerBook[0]),/This role only/)
  assert.match(answerScope(data.answerBook[1]),/U.S. only/)
  const blank=check([pay,now],['',''])
  const index=answerIndex(data)
  assert.deepEqual(restoreAnswers({...job,id:'B'},blank,index).answers,['','Yes'])
  assert.deepEqual(restoreAnswers({...job,id:'C',country:'CA',location:'Toronto'},blank,index).answers,['',''])
  for(const q of [question('Are you a citizen?'),question('I consent'),question('Do you require sponsorship for Canada?'),
    question('Are you eligible and willing to relocate?'),{...now,personal:true},{...pay,kind:'checkbox',choices:['Yes']},
    {...now,choices:['Yes','YES']}])assert.equal(batch([q],['Yes']).count,0)
  assert.equal(collectAnswers([{job:{...job,country:'IN'},check:check([now],['Yes'])}],index).count,0)
  const story=save([{key:'essay',label:'Work example',kind:'textarea'}],['I led an unsupported launch.'])
  assert.equal(sessionPreference(story.answerBook[0]),false)
  assert.equal(sessionPreference({id:'draft:1',label:'Desired salary',value:'90000'}),false)
})
test('Answers | recheck drops old defaults after forget, retains manual edits and clears confirmation',()=>{
  const initial=check([pay,now,future],['','',''])
  const previous={...initial,answers:['85000','','Yes'],confirmed:true,edited:{0:true,1:true},restored:{0:true,1:true,2:true}}
  const fresh=recheckValues(previous,initial)
  assert.deepEqual(fresh.answers,['85000','',''])
  assert.equal(fresh.confirmed,false)
  assert.deepEqual(reuseAnswers(fresh,{sponsorNowUS:'Yes'},job).report.answers,fresh.answers)
  assert.deepEqual(restoreAnswers(job,fresh,answerIndex(save([pay,both],['70000','No']))).answers,['85000','','No'])
  assert.deepEqual(recheckValues(previous,{...initial,digest:'b'.repeat(64)}).answers,['','',''])
  for(const at of [0,Date.now()+60000]){
    const stale={...fresh,at}
    assert.equal(collectAnswers([{job,check:stale}],new Map()).count,0)
    assert.equal(restoreAnswers(job,stale,answerIndex(save([both],['No']))),stale)
  }
})

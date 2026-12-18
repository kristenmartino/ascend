import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {readBlank,describeBlank} from './blank-form.mjs'
import {comparePublicForm,eligibleReview} from './public-comparison.mjs'
import {sha,training} from './signed-materials.mjs'

const url='https://example.invalid/fiction/apply'
const questions=['First?','Second?','Third?','Fourth?'].map(prompt=>({prompt}))
const options=[['Yes','No'],['Yes','No'],[],[]]
const role='Example job',notice='We may use artificial intelligence for a fictional purpose.'
const fields=questions.map(({prompt},i)=>'<div class="application-question"><span class="application-label">'+prompt+' ✱</span>'+
  (i<2?options[i].map(v=>'<label><input type="radio" name="r'+i+'" value="'+v+'">'+v+'</label>').join(''):'<textarea required></textarea>')+'</div>')
const html='<title>Example</title><h2>'+role+'</h2><form id="application-form">'+
  '<div class="application-question"><input></div>'.repeat(8)+fields.join('')+
  '<textarea></textarea><input type="hidden" value="nonce"></form><p>'+notice+'</p>'
const {shape,prompts}=describeBlank(html)
// Substitute only the two fixture pins, without an override in production.
const source=readFileSync(new URL('blank-form.mjs',import.meta.url),'utf8')
  .replace("from 'parse5'",'from '+JSON.stringify(import.meta.resolve('parse5')))
  .replace(/const destinationHash='[^']+'/, "const destinationHash='"+await sha(url)+"'")
  .replace(/const formHash='[^']+'/, "const formHash='"+shape+"'")
const fixture=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
function response(body,code=200,mime='text/html',address=url){
  return Object.defineProperty(new Response(body,{status:code,headers:{'Content-Type':mime}}),'url',{value:address})
}
test('exact destination, anonymous GET, bounded result, no redirects or submitted values',async()=>{
  let calls=0
  const get=async(address,init)=>{
    calls++
    assert.equal(address,url)
    assert.deepEqual({...init,signal:null},{method:'GET',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
      cache:'no-store',signal:null,headers:{Accept:'text/html'}})
    return response(html.replace('nonce','random'))
  }
  await assert.rejects(readBlank(url,get))
  for(const s of [url+'?extra',url+'#fragment',null,{},'http://localhost/'])await assert.rejects(fixture.readBlank(s,get))
  assert.equal(calls,0)
  const result=await fixture.readBlank(url,get)
  assert.deepEqual(Object.keys(result).sort(),['checkedAt','prompts'])
  assert.equal(result.prompts,prompts)
  assert.equal(calls,1)
})
test('refuse changed fields, choices, labels, markup, notice and bad responses',async()=>{
  for(const [a,b] of [['First?','Reworded?'],['Yes','Maybe'],['required',''],['<input>','<input><input>'],
    ['<input>','<custom-picker></custom-picker>'],['Example job','New job'],['fictional','different'],['</form>','</form><iframe></iframe>']]){
    await assert.rejects(fixture.readBlank(url,async()=>response(html.replace(a,b))))
  }
  for(const r of [response(html,403),response(html,302),response(html,200,'text/plain'),
    response(html,200,'text/html',url+'/'),response(' '.repeat(1500001)+html)]){
    await assert.rejects(fixture.readBlank(url,async()=>r))
  }
})
const entry={packet:{source:training.source,options,notice,draft:{destination:url,role,questions,resume:{sha256:training.pdf}}},
  state:{revision:8,parentRevision:2,approval:{at:42,digest:'f'.repeat(64)},answers:['Yes','No','Example','Fiction']}}
test('read current approval before and after, compare exact wording and only send the destination to lookup',async()=>{
  const original=structuredClone(entry)
  const seen=[]
  const current=async()=>{seen.push('read');return structuredClone(entry)}
  const stamp=await comparePublicForm(entry,current,async(...args)=>{seen.push(args);return {prompts,checkedAt:42}})
  assert.equal(stamp,42)
  assert.deepEqual(seen,['read',[url],'read'])
  assert.deepEqual(entry,original)
})
test('reject wrong version, conflict, revoked approval, changed review and mismatched result',async()=>{
  for(const edit of [e=>e.state.revision++,e=>e.state.revision=5,e=>e.state.revision=7,
    e=>e.state.parentRevision=1,e=>delete e.state.approval.at,e=>e.state.approval.digest='bad',e=>e.conflict={},e=>e.state.approval=null,e=>e.packet.source='old',
    e=>e.state.answers[2]='',e=>e.packet.draft.resume.sha256='other']){
    const stale=structuredClone(entry)
    edit(stale)
    assert.equal(!!eligibleReview(stale),false)
    let requests=0
    const read=async()=>{requests++;return {prompts,checkedAt:42}}
    await assert.rejects(comparePublicForm(entry,async()=>stale,read))
    assert.equal(requests,0)
    let reads=0
    await assert.rejects(comparePublicForm(entry,async()=>reads++?stale:entry,read))
    assert.equal(requests,1)
  }
  for(const result of [{prompts:'different',checkedAt:42},{prompts},null])
    await assert.rejects(comparePublicForm(entry,async()=>entry,async()=>result))
})
test('withhold comparison when a choice or the notice changes during a check',async()=>{
  for(const edit of [e=>e.packet.options[0].reverse(),e=>e.packet.notice+=' Updated']){
    const changed=structuredClone(entry)
    edit(changed)
    let reads=0,requests=0
    const current=async()=>reads++?changed:entry
    await assert.rejects(comparePublicForm(entry,current,async()=>{requests++;return {prompts,checkedAt:42}}))
    assert.equal(reads,2)
    assert.equal(requests,1)
  }
})

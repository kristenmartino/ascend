import test from 'node:test'
import assert from 'node:assert/strict'
import {originalDraft,sourceBrief,browserGenerator,availableWriter,prospective} from './original.mjs'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'
import {previewPlan} from './selection.mjs'
import {prepareDay} from '../daily.mjs'
import {fictional} from '../history/fictional.mjs'
import {workspace} from '../workflow.mjs'
const job={...sampleJobs[0],descriptionKind:'full',id:'test',status:'Saved',notes:'privateNote',answers:'oldAnswers'}
const profile={...sampleProfile,items:sampleProfile.items.map(i=>({...i,contribution:'personal'}))}
const plan=previewPlan(profile,job)
const source={message:'Posting only.'}
const choice={key:'report',duty:'0'}
const wording={first:'Could a return processed in the following week change which stores appear to miss their targets at Sample Markets?',
 next:'I built sales reports for managers at Example Retail. Reporting by week made me think about the time between a purchase and a return.',
 last:'I would compare both dates on a recent example and ask the manager which period should reflect the change.'}
const line={summary:'Built reports that helped store managers compare sales against their weekly targets.'}
const history={personal:wording.next},future={first:wording.first,last:wording.last}
const ok={reason:'The report and target are documented. The comparison is proposed.',supported:true,relevant:true}
test('free wording uses separate browser sessions and independent sources without private history',async()=>{
 const replies=[choice,line,ok,history,future,ok],inputs=[]
 let closed=0
 const model={availability:async()=>'available',create:async()=>({prompt:async(text,{responseConstraint})=>{
    assert.ok(responseConstraint)
    assert.doesNotMatch(text,/privateNote|oldAnswers|ALEX TAYLOR|example\.org|@/)
    inputs.push(JSON.parse(text))
    return JSON.stringify(replies.shift())
  },destroy(){closed++}})}
 const result=await originalDraft(profile,job,plan,source,{generate:await availableWriter(model)})
 assert.equal(closed,6)
 assert.deepEqual(Object.keys(inputs[1]),['record'])
 assert.doesNotMatch(JSON.stringify(inputs.slice(1,3)),/Sample Markets/)
 assert.ok(!inputs[3].assignment&&!inputs[5].correction&&!inputs[3].context)
 assert.equal(inputs[2].verifiedHistory.key,choice.key)
 assert.ok(inputs[4].role===job.title&&!inputs[4].personal&&!inputs[4].skills)
 assert.doesNotMatch(JSON.stringify(inputs[4]),/Example Retail/)
 assert.ok(!inputs[2].preferences&&!inputs[2].correction)
 assert.ok(result.resume.includes(line.summary))
 assert.ok(result.coverLetter.includes(wording.next))
 assert.equal(result.trace.letter.length,3)
 assert.ok(plan.selected.every(x=>result.resume.includes('• '+x.text)))
})
test('missing, copied, unsupported, private and rejected writing never supply a letter or summary',async()=>{
 for(const values of [[],[{key:'removed',duty:'0'}],[choice,null,{personal:profile.items[0].text}],
   [choice,null,history,{...future,first:'I saved $200 for Sample Markets.'}],[choice,null,{personal:'Contact me at name@example.org'}],
   [choice,null,history,future,{...ok,supported:false},null,future,{...ok,relevant:false}]]){
   const draft=await originalDraft(profile,job,plan,source,{generate:async()=>values.shift()})
   assert.equal(draft.coverLetter,'')
   assert.ok(draft.notice&&!draft.resume.includes(line.summary))
   assert.deepEqual(draft.trace.letter,[])
 }
 assert.equal(await availableWriter({availability:async()=>'downloadable'}),undefined)
 assert.ok(!sourceBrief(profile,job,{...plan,selected:plan.selected.filter(i=>i.id!=='report')},source,{preferredId:'report'}).examples.length)
})
test('a stopped writer closes its session without showing or saving a fallback',async()=>{
 const controller=new AbortController()
 let closed=false
 const generate=browserGenerator({create:async()=>({prompt:async()=>{controller.abort();throw Error()},destroy(){closed=true}})})
 await assert.rejects(originalDraft(profile,job,plan,source,{generate,signal:controller.signal}),{name:'AbortError'})
 assert.ok(closed)
})
test('batch and quick drafts share the writer, guard history and keep a failed letter separate',async()=>{
 const existing={...job,id:'existing',company:'Other',coverLetter:'Hand-edited letter',answers:''}
 const input=fictional(workspace({jobs:[{...job,answers:''},existing]}))
 for(const values of [[choice,line,ok,history,future,ok],[]]){
   const success=values.length>0
   const next=await prepareDay(input,[job.id,existing.id],profile,'actor',{generate:async()=>values.shift()})
   assert.equal(next.jobs[0].coverLetter.includes(wording.first),success)
   assert.equal(next.jobs[1].coverLetter,existing.coverLetter)
   assert.equal(next.jobs[0].versions[0].approvedAt,undefined)
   assert.equal(next.jobs[0].tailoring.sections.includes('Cover letter'),success)
 }
})

test('a bad résumé line cannot contaminate or block the letter',async()=>{
 const replies=[choice,{summary:'Owned the launch at Sample Markets.'},history,future,ok]
 const draft=await originalDraft(profile,job,plan,source,{generate:async()=>replies.shift()})
 assert.ok(draft.coverLetter.includes(wording.first))
 assert.ok(!draft.resume.includes('Owned the launch'))
 assert.deepEqual(draft.trace.letter[0],[choice.key])
})
test('a disputed sentence is bound to the actual draft and stays out of saved history',async()=>{
 const flag={disputed:'2',gap:'No evidence of a complete product launch.'}
 const refusal={supported:false,relevant:true,reason:'The record omits responsibility for the entire launch.'}
 const replies=[choice,line,ok,history,future,refusal,flag,history,future,refusal,flag],packets=[]
 const draft=await originalDraft(profile,job,plan,source,{generate:async args=>{
  packets.push(JSON.parse(args.data))
  return replies.shift()
 }})
 assert.equal(packets[8].correction.sentence,'I built sales reports for managers at Example Retail.')
 assert.equal(draft.coverLetter,'')
 assert.match(draft.notice,/sentence 2/)
 assert.ok(draft.resume.includes(line.summary))
 assert.ok(!JSON.stringify(draft.trace).includes(refusal.reason))
})
test('missing and contradictory verdicts cannot clear a letter',async()=>{
 for(const disputed of ['1','900','',undefined,'__proto__']){
  const reply={...ok,disputed}
  const values=[choice,line,ok,history,future,reply,future,reply]
  const result=await originalDraft(profile,job,plan,source,{generate:async()=>values.shift()})
  assert.equal(result.coverLetter,'')
  assert.ok(result.resume.includes(line.summary))
 }
})

test('duty language cannot leak into personal writing and an unsupported action blocks even a positive reviewer',async()=>{
 const invented={personal:'I implemented the store platform at Example Retail.'}
 const proposals=[choice,line,ok,invented,invented,ok]
 const seen=[]
 const result=await originalDraft(profile,job,plan,source,{generate:async args=>{
  seen.push(JSON.parse(args.data))
  return proposals.shift()
 }})
 assert.ok(seen.filter(p=>p.record).every(p=>!JSON.stringify(p).includes('Sample Markets')))
 assert.equal(result.coverLetter,'')
 assert.ok(!result.resume.includes('implemented the store platform'))
 assert.equal(proposals.length,1)
})
test('a past assertion after a proposal cannot be smuggled into the note',async()=>{
 const bad={...future,last:'I would check both dates. I wrote the entire system.'}
 const values=[choice,line,ok,history,bad,bad,ok]
 const result=await originalDraft(profile,job,plan,source,{generate:async()=>values.shift()})
 assert.equal(result.coverLetter,'')
 assert.ok(result.resume.includes(line.summary))
 assert.equal(values.length,1)
})
test('reviewer objections stay in the preview and a fabricated amount never enters the correction',async()=>{
 const refusal={supported:false,relevant:true,reason:'The amount is unverified.'}
 const flag={disputed:'2',gap:'The candidate claims to have saved $900 without proof.'}
 const replies=[choice,line,ok,history,future,refusal,flag,future,refusal,flag],packets=[]
 const draft=await originalDraft(profile,job,plan,source,{generate:async args=>{
  packets.push(JSON.parse(args.data))
  return replies.shift()
 }})
 assert.equal(draft.coverLetter,'')
 assert.equal(draft.letterIssue,undefined)
 assert.doesNotMatch(JSON.stringify([packets,draft]),/900/)
})
test('the separate writer can use a source participle without claiming a planned outcome',async()=>{
 const updated={...plan,selected:plan.selected.map(x=>x.id==='report'?{...x,text:'Supported store managers by coordinating reporting to resolve delays.'}:x)}
 for(const [verb,allowed] of [['coordinated',true],['resolved',false]]){
  const v={personal:'At Example Retail, I '+verb+' reporting for store managers.'}
  const replies=[choice,null,v,...(allowed?[future,ok]:[v])]
  const result=await originalDraft(profile,job,updated,source,{generate:async()=>replies.shift()})
  assert.equal(!!result.coverLetter,allowed)
 }
})
test('a conditional may describe a future check but cannot hide past claims or invented colleagues',()=>{
 assert.ok(prospective('If I were testing a change at Sample Markets, I would check the cutoff.','Sample Markets'))
 assert.ok(!prospective('If I were asked, I would describe how I led the launch.',''))
 assert.ok(!prospective('I would ask Taylor Morgan to review it.',''))
})
test('an invented title never passes and a starred opening keeps the actual experience together',async()=>{
 const wrong={personal:'As a software tester at Example Retail, I built reports.'}
 const replies=[choice,line,ok,wrong,history,future,ok]
 const result=await originalDraft(profile,job,plan,source,{style:['Open with one supported moment from my work.'],generate:async()=>replies.shift()})
 assert.ok(result.coverLetter.split('\n\n')[1]===history.personal)
 assert.ok(!result.coverLetter.includes('software tester'))
})

test('the full constrained response reaches independent review with only publishable paragraphs',async()=>{
 for(const supported of [true,false]){
  const full={subject:'private planning object',reader:'private planning audience',...future}
  const replies=[choice,line,ok,history,full,{...ok,supported}]
  const inputs=[]
  const draft=await originalDraft(profile,job,plan,source,{generate:async ({data,format})=>{
    if(inputs.length===4)assert.deepEqual(format.required,Object.keys(full))
    inputs.push(JSON.parse(data))
    return replies.shift()
  }})
  assert.ok(inputs[5].sentences)
  assert.ok(Object.values(inputs[5].sentences).includes(wording.first))
  assert.doesNotMatch(JSON.stringify([inputs[5],draft]),/private planning/)
  assert.equal(!!draft.coverLetter,supported)
 }
})

test('a paragraph repeated in the close is withheld before factual review',async()=>{
 const duplicate='At Sample Markets I would check which week the return should affect for the manager.'
 const repeat={...future,first:duplicate,last:duplicate+' I would check the dates.'}
 const replies=[choice,line,ok,history,repeat,repeat,ok]
 const draft=await originalDraft(profile,job,plan,source,{generate:async()=>replies.shift()})
 assert.equal(draft.coverLetter,'')
 assert.deepEqual(replies,[ok])
})

test('a copied opening allows one fresh paraphrase with only the same record and full review',async()=>{
 const reference={company:job.company,checkedOn:'2026-01-01',note:'Store managers compare weekly sales against targets.'}
 const copy={summary:profile.items.find(i=>i.id==='report').text}
 for(const retry of [line,copy]){
  const inputs=[],replies=[choice,copy,retry,...(retry===line?[ok]:[]),history,future,ok]
  const draft=await originalDraft(profile,job,plan,{reference},{preferredId:'report',generate:async args=>{
   inputs.push(args)
   return replies.shift()
  }})
  assert.equal(inputs[1].data,inputs[2].data)
  assert.deepEqual(Object.keys(JSON.parse(inputs[2].data)),['record'])
  assert.equal(inputs.filter(r=>r.format.properties.summary).length,2)
  assert.equal(draft.resume.includes(line.summary),retry===line)
  if(retry===line)assert.equal(JSON.parse(inputs[3].data).sentences['1'],line.summary)
 }
})

import {supportedCollaborations} from './original.mjs'
test('a second action can involve a different collaborator, without transferring shared credit',()=>{
 const record={text:'Designed test cases; worked with the vendor to resolve data issues.'}
 assert.ok(supportedCollaborations('I designed tests. Before launch, I worked with the vendor on mapping.',record))
 assert.ok(!supportedCollaborations('I worked on mapping. I designed tests with the vendor.',record))
 assert.ok(!supportedCollaborations('I worked with the vendor. I worked with Finance.',record))
})

test('posting-only letters replace a stock title opening and still require a separate factual verdict',async()=>{
 const title={...future,first:'As a business analyst at Sample Markets, I would check the dates on a return.'}
 for(const [revision,accepted] of [[title,false],[future,true],[{...future,last:'I saved Sample Markets $200.'},false]]){
   const replies=[choice,line,ok,history,title,revision,ok],requests=[]
   const result=await originalDraft(profile,job,plan,null,{generate:async({data})=>{
     requests.push(JSON.parse(data))
     return replies.shift()
   }})
   assert.match(requests[5].correction,/title/)
   assert.equal(Boolean(result.coverLetter),accepted)
   assert.doesNotMatch(result.coverLetter,/As a business analyst|saved Sample/)
   if(accepted){
     assert.ok(JSON.stringify(requests[6]).includes(future.first))
     assert.ok(result.coverLetter.includes(future.last))
   }else assert.deepEqual(result.trace.letter,[])
 }
})
test('the posting and decision prompt never enter a personal record or become proof of past work',async()=>{
 const invalid={personal:'I implemented the store checkout at Example Retail.'}
 const replies=[choice,line,ok,invalid,invalid],packets=[]
 const result=await originalDraft(profile,job,plan,null,{generate:async({data})=>{
   packets.push(JSON.parse(data))
   return replies.shift()
 }})
 assert.equal(result.coverLetter,'')
 assert.equal(packets.length,5)
 for(const p of [packets[1],...packets.slice(3)])assert.ok(!p.choice&&!p.assignment&&!p.posting)
})
test('a repeated backlog example yields only to unambiguous, selected personal ownership',async()=>{
 const role={...job,description:'Own the product backlog and refine stories with the engineering team. '+job.description}
 const old={...profile.items[0],text:'Refined product backlog stories with the engineering team and reviewed engineering priorities.'}
 const fresh={...profile.items[1],text:'Owned the backlog for returns.'}
 for(const [options,second,expected] of [[{},fresh,fresh.id],[{preferredId:old.id},fresh,old.id],[{focus:'Prioritize refinement'},fresh,old.id],[{},{...fresh,contribution:'team'},old.id]]){
   const selected=[old,second],input={...profile,items:selected},packets=[]
   await originalDraft(input,role,{...plan,selected},null,{...options,usedExamples:new Set([old.id]),generate:async({data})=>{
     const packet=JSON.parse(data)
     packets.push(packet)
     if(packet.duties)return {key:old.id,duty:Object.keys(packet.duties).find(k=>packet.duties[k].includes('Own the product'))}
     return null
   }})
   assert.equal(packets[1]?.record?.key,expected)
 }
})

test('a positive reviewer cannot authorize invented causal results with or without research',async()=>{
 const research={reference:{company:job.company,checkedOn:'2026-01-01',note:'Store managers compare weekly sales against targets.'}}
 for(const context of [null,research]){
   for(const claim of ['As a result sales for all stores doubled.','As a result, sales doubled.','Sales doubled as a result.','That led to sales doubling.','']){
     const detail={personal:claim?'I built reports at Example Retail. '+claim:history.personal}
     const replies=[choice,line,ok,detail,future,ok]
     const draft=await originalDraft(profile,job,plan,context,{preferredId:'report',generate:async()=>replies.shift()})
     if(claim){
       assert.equal(draft.coverLetter,'')
       assert.deepEqual(draft.trace.letter,[])
     }else assert.ok(draft.coverLetter.includes(history.personal))
   }
 }
})

test('a conditional check cannot assume a particular employer dashboard exists',async()=>{
 const listing={...job,description:job.description.replace(/dashboards?/gi,'reports')}
 for(const last of ["I'd check the Central Account Services dashboard first.","I'd check their dashboard first."]){
   const replies=[choice,line,ok,history,{...future,last},{...future,last},ok]
   const draft=await originalDraft(profile,listing,plan,null,{generate:async()=>replies.shift()})
   assert.equal(draft.coverLetter,'')
   assert.equal(replies.length,1)
 }
})
test('dashboard possession requires evidence of use, including when the employer is named',async()=>{
 const base=job.description.replace(/dashboards?/gi,'reports')
 for(const [context,last,accepted] of [
   ['', "I'd check Sample Markets’ dashboard first.",false],
   ['Experience creating dashboards for sales teams is preferred.',"I would check your dashboard first.",false],
   ['Our store managers use a sales dashboard each week.',"I would check your sales dashboard first.",true],
   ['Our store managers use a sales dashboard each week.',"I would check your operations dashboard first.",false],
   ['', "I would propose a new dashboard to compare returns.",true],
   ['', future.last,true]
 ]){
  const replies=[choice,line,history,{...future,last},{...future,last}]
  const draft=await originalDraft(profile,{...job,description:base+' '+context},plan,null,{generate:async({data})=>JSON.parse(data).sentences?ok:replies.shift()})
  assert.equal(Boolean(draft.coverLetter),accepted,last)
 }
})

test('a proposed dashboard can reach independent review but an existing one needs evidence',async()=>{
 const listing={...job,description:job.description.replace(/dashboards?/gi,'reports')+' Experience creating dashboards is preferred.'}
 for(const [last,eligible] of [
   ['I would build a sales dashboard to compare both dates.',true],
   ['I would build the sales dashboard to compare both dates.',true],
   ["I'd design the weekly sales dashboard for store managers.",true],
   ['I could create the dashboard to compare both dates.',true],
   ['I would check the sales dashboard to compare both dates.',false],
   ['I would rebuild the sales dashboard to compare both dates.',false],
   ['I would build the existing sales dashboard to compare both dates.',false],
   ['I would build the sales dashboard you already use.',false],
   ['I would build your sales dashboard to compare both dates.',false],
   ['I would build the sales dashboard and check your operations dashboard.',false],
   ['I would build the sales dashboard. I would check the operations dashboard.',false],
   ['I would check the dashboard and then build a report.',false],
   ['I would build a report using the sales dashboard.',false],
   ['I would build the report using the sales dashboard.',false],
   ['I would build the report around the sales dashboard.',false],
   ['I would create the dashboard for managers. I would compare your dashboard with it.',false]
 ]){
   let reviewed=0
   const replies=[choice,line,history,{...future,last},{...future,last}]
   const draft=await originalDraft(profile,listing,plan,null,{generate:async({data})=>{
     const packet=JSON.parse(data)
     if(!packet.sentences)return replies.shift()
     if(JSON.stringify(packet.sentences).includes(last.slice(0,-1)))reviewed++
     return ok
   }})
   assert.equal(Boolean(draft.coverLetter),eligible,last)
   assert.equal(reviewed,eligible?1:0,last)
 }
})
test('a proposed dashboard remains subject to a factual veto',async()=>{
 const listing={...job,description:job.description.replace(/dashboards?/gi,'reports')}
 const proposed={...future,last:'I would build the sales dashboard to compare both dates.'}
 const replies=[choice,line,ok,history,proposed,{...ok,supported:false},null,proposed,{...ok,supported:false},null]
 const draft=await originalDraft(profile,listing,plan,null,{generate:async()=>replies.shift()})
 assert.equal(draft.coverLetter,'')
 assert.deepEqual(draft.trace.letter,[])
})

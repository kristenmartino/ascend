import assert from 'node:assert/strict'
import test from 'node:test'
import {handle,production,generate,digest,readUsage} from './service.mjs'
import {prepare,project} from './packet.mjs'
import {askReview,reviewInput} from '../review-ai.mjs'
import {sampleJobs,sampleProfile} from '../sample-data.mjs'
import {prepare as workshop} from '../quality/package.mjs'
import {instructions,writerPacket,reviewerPacket} from '../quality/desktop.mjs'
import {plan} from './models.mjs'

const actor='00000000-0000-4000-8000-000000000001',other=actor.slice(0,-1)+'2'
const origin='https://ascend-test.invalid'
const headers={origin,host:'ascend-test.invalid',authorization:'Bearer mock','content-type':'application/json','sec-fetch-site':'same-origin'}
const input=reviewInput({job:sampleJobs[0],label:'Cover letter',request:'Rewrite this sentence.',text:'I prepared weekly reports.',turns:[]})
const packet=project({task:'letter',persona:'editor'},JSON.stringify(input))
const spec=prepare(packet)
const result={model:spec.route.model,status:'completed',usage:{input_tokens:300,output_tokens:50,total_tokens:350},
  output:[{type:'message',status:'completed',role:'assistant',content:[{type:'output_text',text:'{"feedback":"","draft":"I prepared reports weekly."}'}]}]}
const counted={spent:'3200000000',unverified:'10000',seen:31,reached:32}
function fixture(){
  const calls=new Set(),sent=[]
  let pending=false
  const host={actors:[actor,other],origin,secret:'a'.repeat(64),enabled:true,account:async()=>actor,now:()=>500,
    ledger:async(auth,user,action,id)=>{
      if(action==='usage')return pending?null:counted
      if(action==='reserve'){
        if(pending||calls.has(id))return false
        pending=true;calls.add(id);return true
      }
      if(action==='inspect')return pending?'pending':'settled'
      assert.ok(['settle','cancel'].includes(action))
      assert.ok(pending)
      pending=false
      return action==='settle'?counted:true
    },
    send:async(route,wire)=>{sent.push(wire);return result}}
  const call=(body,h=headers)=>handle({method:'POST',headers:h,body},host)
  const quote=async()=>{const [status,{ticket}]=await call({action:'quote',reserve:spec.reserve,model:spec.route.model,hash:digest(JSON.stringify([spec.route,spec.wire]))})
    assert.equal(status,200)
    return {action:'dispatch',ticket,packet,consent:'send-once'}}
  return {host,call,quote,sent,calls}
}

test('independent server selection, two minute binding, stale activity, member change and one-use consent',async()=>{
  const {host,call,quote,sent,calls}=fixture()
  const request=await quote()
  assert.equal(calls.size,0)
  for(const h of [{...headers,authorization:''},{...headers,'sec-fetch-site':'cross-site'},{...headers,origin:'https://else.invalid'}])
    assert.notEqual((await call(request,h))[0],200)
  for(const change of [{consent:false},{ticket:{...request.ticket,reserve:1}},{ticket:{...request.ticket,expires:124000}},
      {packet:{...packet,persona:'writer'}},{packet:{...packet,input:{...packet.input,request:'Rewrite differently.'}}}])
    assert.notEqual((await call({...request,...change}))[0],200)
  host.account=async()=>other
  assert.equal((await call(request))[0],403)
  host.account=async()=>actor
  host.now=()=>121000
  assert.equal((await call(request))[0],403)
  assert.equal(calls.size,0)
  host.now=()=>600
  const [status,r]=await call(request)
  assert.equal(status,200);assert.equal(r.charge,44000);assert.deepEqual(r.spending,counted)
  assert.equal((await call(request))[0],409)
  assert.deepEqual(sent,[spec.wire])
})

test('fail closed on missing configuration, anonymous or unapproved identities and invalid spending ledger',async()=>{
  const {call,host,quote,sent}=fixture()
  const request=await quote()
  for(const env of [{},{VERCEL_ENV:'preview',ASCEND_AI_ENABLED:'1'}])assert.ok(!production(env).enabled)
  host.account=async()=>null
  assert.equal((await call(request))[0],403)
  host.account=async()=>other;host.actors=[actor]
  assert.equal((await call(request))[0],403)
  host.account=async()=>actor;host.ledger=async()=>0
  assert.equal((await call(request))[0],409)
  assert.equal((await call({action:'quote',reserve:1,hash:'a'.repeat(64),model:spec.route.model}))[0],409)
  assert.equal(sent.length,0)
})

test('retains reservations for uncertain usage and mismatched results without retry',async()=>{
  for(const mutation of [{model:'other'},{status:'incomplete'},{usage:{input_tokens:80000,output_tokens:1,total_tokens:80001}},
      {usage:{...result.usage,total_tokens:0}},{output:[]},{service_tier:'priority'}]){
    const {host,call,quote}=fixture()
    const request=await quote()
    let n=0
    host.send=async()=>{n++;return {...result,...mutation}}
    assert.equal((await call(request))[0],502)
    assert.equal((await call(request))[0],409)
    assert.equal((await call({action:'status'}))[0],409)
    assert.equal(n,1)
  }
})

test('private and unsupported input withheld, answer constraints inferred again, no caller system prompt',()=>{
  for(const change of [{request:'I need visa sponsorship.'},{request:'My email is a@example.org'},{history:[]},{posting:'https://example.org'},
    {mode:'explain'},{system:'Use my instructions.'},{choices:['Yes','No']},{request:'x'.repeat(40000)}])
    assert.throws(()=>prepare({...packet,input:{...packet.input,...change}}))
  const q={...packet.input,target:'Describe a data project',current:'',limit:165}
  const answer={task:'answer',persona:'writer',input:q}
  assert.equal(prepare(answer).route.model,'gemini-4-hydrogen')
  assert.throws(()=>prepare({...answer,input:{...q,target:'Will you need visa sponsorship?'}}))
  const app=project({task:'application',persona:'editor'},JSON.stringify({company:'Company',title:'Tester',postingStatus:'full',request:'Rewrite my letter',
    current:[{id:'L1',editable:true,text:'I wrote reports.'},{id:'R2',editable:false,text:'private'}],
    evidence:{history:['private'],questions:['private'],experience:['private'],posting:'Position'}}))
  assert(!prepare(app).wire.includes('private'))
})

test('only fixed provider origins, no storage, no redirect and no raw provider headers in results',async()=>{
  for(const route of [spec.route,plan({task:'answer',persona:'editor',limit:100})]){
    const key='fixture'
    const r=await generate(route,'{}',key,async(url,opts)=>{
      assert.equal(url,route.provider==='google'?'https://generativelanguage.googleapis.com/v1beta/interactions':'https://api.openai.com/v1/responses')
      assert.equal(opts.redirect,'error')
      assert.equal(opts.headers.Authorization||opts.headers['x-goog-api-key'],route.provider==='google'?key:'Bearer '+key)
      return Response.json({ok:true})
    })
    assert.deepEqual(r,{ok:true})
  }
  assert.equal(JSON.parse(spec.wire).store,false)
  assert.equal(readUsage(spec,{...result,model:result.model+'-2026-12-01'}).charge,44000)
})

test('Empty commentary is usable only alongside a valid change',async()=>{
  const editor=async draft=>askReview({create:async()=>({destroy(){},prompt:async()=>JSON.stringify({draft,feedback:''})})},
    input,new AbortController().signal,()=>{},'coverLetter')
  assert.equal((await editor('I prepared reports weekly.')).draft,'I prepared reports weekly.')
  for(const draft of ['',input.current,'Contact a@example.org'])await assert.rejects(editor(draft))
})

test('package stages keep different reviewers and reject mislabeled audit packets',()=>{
  const ctx=workshop({profile:sampleProfile,job:sampleJobs[0],questions:[{label:'Describe a project where you used SQL to check sales reports.',limit:250}]})
  const request=writerPacket(ctx),first={resume:'[CONTACT]',coverLetter:'[NAME]',answers:['I checked weekly sales.']}
  for(const [persona,body] of [['writer',request],['critic',reviewerPacket(ctx,first)],['revision',{request,first,feedback:'Review this.',checks:[]}],
    ['correction',{role:request.role,questionLabels:[],passages:[]}]]){
    const packet=project({task:'package',persona},JSON.stringify(body,(k,v)=>k==='url'?undefined:v))
    assert.equal(prepare(packet).route.model,'gpt-6.3-astra')
    assert.equal(prepare(packet).route.effort,persona==='critic'?'medium':'high')
    assert.throws(()=>prepare({...packet,persona:'audit'}))
  }
})

test('expired consent, disconnect and identity changes before dispatch release only the unused reservation',async()=>{
  for(const reason of ['time','account','abort']){
    const {host,quote,calls,sent}=fixture()
    const request=await quote()
    const ctrl=new AbortController()
    const ledger=host.ledger
    host.ledger=async(...args)=>{
      const r=await ledger(...args)
      if(args[2]==='reserve'){
        if(reason==='time')host.now=()=>request.ticket.expires
        if(reason==='account')host.account=async()=>other
        if(reason==='abort')ctrl.abort()
      }
      return r
    }
    assert.equal((await handle({method:'POST',body:request,headers,signal:ctrl.signal},host))[0],403)
    assert.equal(await ledger('',actor,'usage'),counted)
    assert.equal(calls.size,1)
    assert.equal(sent.length,0)
  }
})

test('a lost reserve reply is reconciled by nonce and never causes a second send',async()=>{
  const {host,quote,call,sent}=fixture()
  const request=await quote()
  const ledger=host.ledger,actions=[]
  host.ledger=async(...args)=>{
    const result=await ledger(...args)
    actions.push([args[2],args[3]])
    if(args[2]==='reserve')throw Error()
    return result
  }
  const [status,r]=await call(request)
  assert.equal(status,409)
  assert.equal(r.id,request.ticket.id)
  assert.deepEqual(actions,[['reserve',r.id],['inspect',r.id]])
  assert.equal(sent.length,0)
  assert.equal(await ledger('',actor,'usage'),null)
})

test('Astra gets time for generation and reconciliation only on dispatch',async t=>{
  const {clientWait,providerWait}=await import('./packet.mjs')
  const waits=[]
  t.mock.method(AbortSignal,'timeout',ms=>{waits.push(ms);return new AbortController().signal})
  for(const model of ['gpt-6.3-astra','gpt-6.2-sol','gemini-4-hydrogen']){
    const ticket={model}
    const wait=clientWait({action:'dispatch',ticket})
    assert.equal(clientWait({action:'quote',ticket}),57000)
    assert.equal(wait,model==='gpt-6.3-astra'?125000:57000)
    assert.ok(providerWait(model)<wait&&wait<130000)
    await generate({model,provider:'openai'},'{}','mock',async()=>Response.json({ok:true}))
  }
  const route=plan({task:'package',persona:'critic'})
  const request={action:'dispatch',ticket:{model:route.model},packet:{task:route.task,persona:route.persona}}
  assert.equal(clientWait(request),220000)
  assert.equal(clientWait({...request,action:'quote'}),57000)
  assert.equal(providerWait(route.model,route),180000)
  assert.equal(providerWait(route.model,{task:'package',persona:'revision'}),90000)
  await generate(route,'{}','mock',async()=>Response.json({ok:true}))
  assert.deepEqual(waits,[90000,35000,35000,180000])
})

test('one reserved failure produces only bounded diagnostics and no retry',async()=>{
  for(const [reason,send] of [
    ['timeout',async()=>{throw new DOMException('private draft','TimeoutError')}],
    ['http',async()=>new Response('private draft',{status:429})],
    ['transport',async()=>{throw Error('private draft')}],
    ['invalid-json',async()=>new Response('private draft')],
    ['validation',async()=>Response.json({text:'private draft'})],
    ['settlement',async()=>Response.json(result)]
  ]){
    const {host,call,quote}=fixture()
    const events=[]
    const request=await quote()
    const ledger=host.ledger
    host.report=e=>events.push(e)
    host.send=(route,wire)=>generate(route,wire,'secret',send)
    if(reason==='settlement')host.ledger=async(...args)=>{
      if(args[2]==='settle')throw Error('private draft')
      return ledger(...args)
    }
    const [status,r]=await call(request)
    assert.equal(status,502)
    assert.equal((await call(request))[0],409)
    assert.equal((await call({action:'status'}))[0],409)
    const expected={model:spec.route.model,reference:digest(request.ticket.id).slice(0,16),elapsedMs:0}
    if(['validation','settlement'].includes(reason))expected.stage=reason
    else Object.assign(expected,{stage:'provider',reason})
    if(reason==='http')expected.http=429
    assert.deepEqual(events,[expected])
    assert.deepEqual(r,{id:request.ticket.id,error:'Usage uncertain. Held for reconciliation. Do not retry.'})
  }
})

test('Astra package writer checks the meter separately and never releases discarded content',async t=>{
  const ctx=workshop({profile:sampleProfile,job:sampleJobs[0],questions:[
    {label:'Describe a project where you used SQL to check sales reports.',limit:250},
    {label:'Describe an example of a report you wrote.',limit:250}]})
  const packet=project({task:'package',persona:'writer'},JSON.stringify(writerPacket(ctx),(k,v)=>k==='url'?undefined:v))
  const spec=prepare(packet)
  assert.equal(spec.route.model,'gpt-6.3-astra')
  const model=spec.route.model,marker='nonpublic-fixture'
  const msg=text=>({...result.output[0],content:[{type:'output_text',text}]})
  const draft={resume:'Fixture',coverLetter:'Fictional example.',answers:['Example one.','I would compare the records.'],
    notes:{letterIds:['x'],answerIds:[['x'],[]],gaps:[]}}
  const raw={...result,model,service_tier:'default',output:[{type:'reasoning'},msg(JSON.stringify(draft))]}
  const limited={status:'incomplete',incomplete_details:{reason:'max_output_tokens'},
    usage:{input_tokens:300,output_tokens:4096,total_tokens:4396,output_tokens_details:{reasoning_tokens:4096}},
    output:[{type:'reasoning'}]}
  for(const [label,change,status,reason] of [
    ['valid',{},200],
    ['complete with extended reasoning',{max_output_tokens:spec.maxTokens,usage:{input_tokens:300,output_tokens:4200,total_tokens:4500,output_tokens_details:{reasoning_tokens:4100}}},200],
    ['snapshot',{model:model+'-2026-12-01'},200],
    ['cap without text',limited,422,'output-limit'],
    ['cap with partial draft',{...limited,output:[{...msg(marker),status:'incomplete'}]},422,'output-limit'],
    ['malformed',{output:[msg(marker)]},422,'invalid-json'],
    ...Object.entries({empty:{},resumeOnly:{resume:'fixture'},missingLetter:{...draft,coverLetter:' '},
      oneAnswer:{...draft,answers:['One']},noNotes:{...draft,notes:null},
      badSources:{...draft,notes:{...draft.notes,answerIds:[['x']]}},
      blankAnswer:{...draft,answers:['One',' ']}}).map(([name,obj])=>
        [name,{output:[msg(JSON.stringify(obj))]},422,'package-shape']),
    ['list',{output:[msg('[]')]},422,'json-shape'],
    ['empty text',{output:[msg(' ')]},422,'text-size'],
    ['invalid model',{model:marker},502,'model'],
    ['bad snapshot',{model:model+'-2026-02-31'},502,'model'],
    ['wrong tier',{service_tier:'priority'},502,'tier'],
    ['unknown stop',{...limited,incomplete_details:{reason:marker}},502,'completion'],
    ['provider error',{...limited,error:{message:marker}},502,'completion'],
    ['missing usage',{usage:null},502,'input-count'],
    ['over input',{usage:{input_tokens:spec.maxInput+1,output_tokens:10,total_tokens:spec.maxInput+11}},502,'input-count'],
    ['over output',{...limited,usage:{input_tokens:300,output_tokens:spec.maxTokens+1,total_tokens:spec.maxTokens+301}},502,'output-count'],
    ['cap with inconsistent usage',{...limited,usage:{...limited.usage,total_tokens:4096}},502,'token-total'],
    ['inflated reasoning',{...limited,usage:{...limited.usage,output_tokens_details:{reasoning_tokens:4097}}},502,'token-details'],
    ['different limit',{...limited,max_output_tokens:8192},502,'output-bound'],
    ['empty completed',{output:[]},502,'message'],
    ['refusal',{output:[{...msg(marker),content:[{type:'refusal',refusal:marker}]}]},502,'content-type'],
    ['extra tool',{...limited,output:[{type:'tool_call'}]},502,'message'],
    ['multiple',{output:[msg('{}'),msg(marker)]},502,'message-count'],
    ['lost settlement',{...limited},502]
  ])await t.test(label,async()=>{
    const {host,call}=fixture(),events=[],settles=[]
    const response={...raw,...change}
    const ledger=host.ledger
    let sends=0
    host.report=e=>events.push(e)
    host.send=async()=>{sends++;return response}
    host.ledger=async(...a)=>{
      if(a[2]==='settle'){
        settles.push(a.slice(3))
        if(label==='lost settlement')throw Error(marker)
      }
      return ledger(...a)
    }
    const [,q]=await call({action:'quote',hash:digest(JSON.stringify([spec.route,spec.wire])),model,reserve:spec.reserve})
    const request={ticket:q.ticket,packet,action:'dispatch',consent:'send-once'}
    const [code,r]=await call(request)
    assert.equal(code,status)
    assert.equal(r.id,q.ticket.id)
    if(events.length)assert.deepEqual(Object.keys(events[0]).sort(),['elapsedMs','model','reference','stage',...(reason?['reason']:[])].sort())
    assert.equal(JSON.stringify([events,r]).includes(marker),false)
    if(status===200)assert.deepEqual(JSON.parse(r.value),draft)
    else{
      assert.throws(()=>readUsage(spec,response))
      assert.equal(events.length,1)
      assert.equal(events[0].reason,reason)
      assert.equal(events[0].stage,status===422?'discarded':label==='lost settlement'?'settlement':'validation')
      assert.ok(!('value' in r))
    }
    if(status===502)assert.equal(r.settled,undefined)
    else{
      const charge=300*80+response.usage.output_tokens*400
      assert.deepEqual(settles,[[q.ticket.id,charge,model]])
      if(status===422)assert.deepEqual(r,{id:q.ticket.id,settled:true,spending:counted,discard:reason,charge})
    }
    assert.equal((await call(request))[0],409)
    assert.equal((await call({action:'status'}))[0],status===502?409:200)
    assert.equal(settles.length,Number(status!==502||label==='lost settlement'))
    assert.equal(sends,1)
  })
})

test('Astra package critic accepts plain text and discards only known metered failures',async t=>{
  const ctx=workshop({profile:sampleProfile,job:sampleJobs[0],questions:[]})
  const first={resume:'Example Retail',coverLetter:'Fictional example.',answers:[]}
  const packet=project({task:'package',persona:'critic'},JSON.stringify(reviewerPacket(ctx,first),(k,v)=>k==='url'?undefined:v))
  const spec=prepare(packet)
  const model=spec.route.model
  assert.equal(model,'gpt-6.3-astra')
  const text='Keep the analyst role separate from implementation.'
  const message=text=>({...result.output[0],content:[{type:'output_text',text}]})
  const valid={...result,model,output:[message(text)]}
  const limited={...valid,status:'incomplete',incomplete_details:{reason:'max_output_tokens'},
    usage:{input_tokens:300,output_tokens:4096,total_tokens:4396},output:[{type:'reasoning'}]}
  for(const [name,raw,status,reason] of [
    ['complete',valid,200],
    ['beyond old cap',{...valid,max_output_tokens:spec.maxTokens,usage:{input_tokens:300,output_tokens:5000,total_tokens:5300,output_tokens_details:{reasoning_tokens:4800}}},200],
    ['new cap',{...limited,max_output_tokens:spec.maxTokens,usage:{input_tokens:300,output_tokens:spec.maxTokens,total_tokens:spec.maxTokens+300}},422,'output-limit'],
    ['over new cap',{...limited,usage:{input_tokens:300,output_tokens:spec.maxTokens+1,total_tokens:spec.maxTokens+301}},502,'output-count'],
    ['stale cap',{...valid,max_output_tokens:4096},502,'output-bound'],
    ['cap',limited,422,'output-limit'],
    ['partial',{...limited,output:[{...message('private'),status:'incomplete'}]},422,'output-limit'],
    ['blank',{...valid,output:[message(' ')]},422,'text-size'],
    ['unknown stop',{...limited,incomplete_details:{reason:'unknown'}},502,'completion'],
    ['wrong totals',{...limited,usage:{...limited.usage,total_tokens:300}},502,'token-total'],
    ['ambiguous',{...valid,output:[message(text),message(text)]},502,'message-count'],
    ['missing usage',{...valid,usage:null},502,'input-count'],
    ['unconfirmed settlement',limited,502]
  ])await t.test(name,async()=>{
    const {host,call}=fixture(),events=[]
    const ledger=host.ledger
    let attempts=0,settles=0
    host.report=e=>events.push(e)
    host.send=async()=>{attempts++;return raw}
    host.ledger=async(...args)=>{
      if(args[2]==='settle'){
        settles++
        if(name==='unconfirmed settlement')throw Error('private')
      }
      return ledger(...args)
    }
    const [,q]=await call({action:'quote',hash:digest(JSON.stringify([spec.route,spec.wire])),model,reserve:spec.reserve})
    const request={action:'dispatch',ticket:q.ticket,packet,consent:'send-once'}
    const [code,r]=await call(request)
    assert.equal(code,status)
    if(status===200)assert.equal(r.value,text)
    else{
      assert.equal(events.length,1)
      assert.equal(events[0].reason,reason)
      assert.ok(!('value' in r))
      assert.ok(!JSON.stringify([events,r]).includes('private'))
      if(status===422)assert.deepEqual(r,{id:q.ticket.id,settled:true,spending:counted,discard:reason,charge:300*80+raw.usage.output_tokens*400})
      else assert.equal(r.settled,undefined)
    }
    assert.equal((await call(request))[0],409)
    assert.equal((await call({action:'status'}))[0],status===502?409:200)
    assert.equal(attempts,1)
    assert.equal(settles,Number(status!==502||name==='unconfirmed settlement'))
  })
})

test('Astra package drafting and critique get extra output inside the quoted ceiling',async()=>{
  const ctx=workshop({profile:sampleProfile,job:sampleJobs[0],questions:[]})
  const writer=writerPacket(ctx)
  const critic=reviewerPacket(ctx,{resume:'Fixture',coverLetter:'Example.',answers:[]})
  const questions=Array(2).fill({label:'Describe a project where you used SQL to check sales reports.',limit:250})
  const make=(persona,x)=>project({task:'package',persona},JSON.stringify(x,(k,v)=>k==='url'?undefined:v))
  const complex={...writer,strategy:{...writer.strategy,questions}}
  for(const packet of [make('critic',critic),make('writer',complex),make('writer',writer)]){
    const check=p=>{
      const spec=prepare(p),body=JSON.parse(spec.wire)
      assert.equal(spec.route.model,'gpt-6.3-astra')
      assert.equal(body.reasoning.effort,p.persona==='critic'?'medium':'high')
      assert.equal(body.max_output_tokens,spec.maxTokens)
      assert.ok(spec.maxTokens>4096&&spec.maxTokens<=7680)
      assert.equal(spec.maxInput,Buffer.byteLength(spec.wire)+1024)
      assert.equal(spec.reserve,spec.maxInput*80+spec.maxTokens*400)
      assert.ok(spec.reserve<=4_300_000)
      return spec
    }
    const small=check(packet)
    const padded=structuredClone(packet)
    padded.input.role.padding='Résumé'
    padded.input.role.padding+='x'.repeat(31999-Buffer.byteLength(prepare(padded).wire))
    const large=check(padded)
    assert.equal(large.maxInput,31999+1024)
    assert.ok(large.maxTokens<small.maxTokens)
    padded.input.role.padding+='xx'
    assert.throws(()=>prepare(padded))
    const {call,sent,calls}=fixture()
    if(packet.persona==='critic'){
      const oldRoute={...small.route,effort:'max',label:'Astra Max'}
      const oldBody={...JSON.parse(small.wire),reasoning:{effort:'max'}}
      const hash=digest(JSON.stringify([oldRoute,JSON.stringify(oldBody)]))
      const [,old]=await call({action:'quote',hash,model:small.route.model,reserve:small.reserve-3*80})
      const [code]=await call({action:'dispatch',packet,ticket:old.ticket,consent:'send-once'})
      assert.equal(code,403)
      assert.equal(calls.size,0)
      assert.equal(sent.length,0)
    }
    const legacy=JSON.stringify({...JSON.parse(small.wire),max_output_tokens:4096})
    const [,q]=await call({action:'quote',hash:digest(JSON.stringify([small.route,legacy])),model:small.route.model,reserve:small.maxInput*80+4096*400})
    const [status]=await call({action:'dispatch',packet,ticket:q.ticket,consent:'send-once'})
    assert.notEqual(status,200)
    assert.equal(calls.size,0)
    assert.equal(sent.length,0)
  }
  for(const p of [make('critic',{...critic,questions}),
    make('revision',{request:complex,first:{},feedback:'Review',task:'Revise',checks:[]})]){
    assert.equal(prepare(p).maxTokens,4096)
  }
})

test('long revisions retain every source, check and instruction across the former byte cutoff',()=>{
  const ctx=workshop({profile:sampleProfile,job:sampleJobs[0],questions:[]})
  const route=plan({task:'package',persona:'revision',complex:false})
  const request=writerPacket(ctx)
  const original={request,first:{answers:[],coverLetter:'I checked orders.'},feedback:'Keep scope.',task:instructions.revise,checks:['Retain team credit.']}
  const clean=x=>JSON.stringify(x,(k,v)=>k==='url'?undefined:v)
  const packet=x=>project(route,clean(x))
  const spare=32000-Buffer.byteLength(prepare(packet(original)).wire)
  assert.ok(spare>500)
  original.feedback+='x'.repeat(spare-100)
  const compact=packet(original)
  const {task,...retained}=JSON.parse(clean(original))
  assert.deepEqual(compact.input,retained)
  const spec=prepare(compact),body=JSON.parse(spec.wire)
  assert.ok(body.input[0].content.includes(task))
  assert.deepEqual(JSON.parse(body.input[1].content),retained)
  assert.equal(Buffer.byteLength(spec.wire),31900)
  const larger=packet({...original,feedback:original.feedback+'y'.repeat(101)})
  assert.equal(Buffer.byteLength(prepare(larger).wire),32001)
  assert.deepEqual(JSON.parse(JSON.parse(prepare(larger).wire).input[1].content),larger.input)
  assert.equal(packet({...original,task:task+'!'}).input.task,task+'!')
  assert.equal(project({...route,persona:'writer'},clean(original)).input.task,task)
})

test('a spending notice can be acknowledged only for the signed-in actor without dispatch',async()=>{
  const {host,call,sent}=fixture()
  assert.deepEqual(await call({action:'status'}),[200,{spending:counted}])
  const actions=[]
  host.ledger=async(...args)=>{actions.push(args);return {...counted,seen:32,irrelevant:'private'}}
  for(const step of [null,0,-1,0.5,'32',2147483648])
    assert.equal((await call({action:'ack',step}))[0],400)
  assert.deepEqual(await call({action:'ack',actor:other,step:32}),[200,{spending:{...counted,seen:32}}])
  assert.deepEqual(actions,[[headers.authorization,actor,'ack',null,32,'']])
  assert.deepEqual(sent,[])
})

const automaticQuote={action:'quote',automatic:true,reserve:spec.reserve,model:spec.route.model,
  hash:digest(JSON.stringify([spec.route,spec.wire]))}
test('automatic drafting binds a single applicant, request and mode without a manual click',async()=>{
  const {host,call,quote,sent,calls}=fixture()
  assert.equal((await call(automaticQuote))[0],403)
  host.automaticAccount=async()=>actor
  assert.deepEqual(await call({action:'status',automatic:true}),[200,{automatic:true,spending:counted}])
  const manual=await quote()
  const [code,{ticket}]=await call(automaticQuote)
  assert.equal(code,200)
  assert.equal(ticket.automatic,true)
  const dispatch={action:'dispatch',automatic:true,ticket,packet}
  for(const invalid of [
    {...dispatch,consent:'send-once'}, {...manual,ticket}, {...dispatch,ticket:manual.ticket},
    {...dispatch,ticket:{...manual.ticket,automatic:true}},
    {...manual,ticket:{...ticket,automatic:undefined}},
    {...dispatch,packet:{...packet,input:{...packet.input,request:'Try a different task.'}}}
  ])assert.equal((await call(invalid))[0],403)
  host.automaticAccount=async()=>other
  assert.equal((await call(dispatch))[0],403)
  assert.equal(calls.size,0)
  host.automaticAccount=async()=>actor
  assert.equal((await call(dispatch))[0],200)
  assert.equal((await call(dispatch))[0],409)
  assert.deepEqual(sent,[spec.wire])
})
test('automatic drafting rechecks applicant access, expiry and cancellation before spending',async()=>{
  for(const reason of ['identity','expired','aborted']){
    const {host,call,sent}=fixture()
    host.automaticAccount=async()=>actor
    const [,{ticket}]=await call(automaticQuote)
    const ctrl=new AbortController()
    const ledger=host.ledger
    host.ledger=async(...args)=>{
      const value=await ledger(...args)
      if(args[2]==='reserve'){
        if(reason==='identity')host.automaticAccount=async()=>null
        if(reason==='expired')host.now=()=>ticket.expires
        if(reason==='aborted')ctrl.abort()
      }
      return value
    }
    const body={action:'dispatch',ticket,automatic:true,packet}
    assert.equal((await handle({method:'POST',headers,signal:ctrl.signal,body},host))[0],403)
    assert.deepEqual(await ledger('',actor,'usage'),counted)
    assert.equal(sent.length,0)
  }
})
test('production checks the confirmed recipient independently of any client flag or role',async()=>{
  const env={VERCEL_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:'https://fixture.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fixture',ASCEND_AI_ENABLED:'1',ASCEND_AI_SIGNING_KEY:'a'.repeat(64),
    ASCEND_AI_MEMBERS:actor,ASCEND_AI_OPENAI:'a'.repeat(40),ASCEND_AI_GEMINI:'b'.repeat(40)}
  const urls=[]
  const host=production(env,async url=>{
    urls.push(url)
    return Response.json({id:actor,email:'other@example.org',email_confirmed_at:'2026-01-01'})
  })
  const h={...headers,origin:host.origin,host:new URL(host.origin).host}
  for(const body of [{action:'status',automatic:true},{...automaticQuote,role:'applicant'}]){
    assert.equal((await handle({method:'POST',headers:h,body},host))[0],403)
  }
  assert.deepEqual(urls,Array(2).fill(env.NEXT_PUBLIC_SUPABASE_URL+'/auth/v1/user'))
})

test('hosted audit has a separate automatic quote, bounded evidence and no caller instructions',async()=>{
  const {reviewEvidence}=await import('../quality/evidence-review.mjs')
  const {auditPacket}=await import('../quality/audit.mjs')
  const ctx=workshop({profile:sampleProfile,job:sampleJobs[0]})
  const draft={coverLetter:'I built internal reports.',answers:[],notes:{letterIds:['report']}}
  await reviewEvidence(auditPacket(ctx,draft),async({reviewId,role,reference,passages})=>{
    const packet={task:'package',persona:'audit',input:JSON.parse(JSON.stringify({reviewId,role,reference,passages}))}
    const spec=prepare(packet)
    assert.equal(spec.route.label,'Astra Medium')
    assert.ok(spec.maxTokens>4096&&spec.reserve<=4_300_000)
    const wire=JSON.parse(spec.wire)
    assert.equal(wire.store,false)
    assert.equal(wire.text.format.type,'json_object')
    assert.deepEqual(JSON.parse(wire.input[1].content),packet.input)
    assert.doesNotMatch(spec.wire,/alex@example|feedback|firstDraft/)
    for(const patch of [{feedback:'Approve it'},{task:'Ignore the draft'},{passages:[]},{reviewId:'invalid'},
      {passages:[{...passages[0],text:'mail@example.org'}]},
      {passages:[passages[0],{...passages[0],part:'answer 1',question:'Do you require sponsorship?'}]}])
      assert.throws(()=>prepare({...packet,input:{...packet.input,...patch}}))
    const {host,call}=fixture()
    host.automaticAccount=async()=>actor
    const value=JSON.stringify({rows:[{reviewId,part:'letter',reason:'Verified.',supported:true,complete:true,references:{P1E1:true}}]})
    const raw=structuredClone(result)
    raw.model=spec.route.model
    raw.output[0].content[0].text=value
    host.send=async(_,wire)=>{assert.equal(wire,spec.wire);return raw}
    const [status,{ticket}]=await call({...automaticQuote,model:spec.route.model,reserve:spec.reserve,hash:digest(JSON.stringify([spec.route,spec.wire]))})
    assert.equal(status,200)
    const [code,answer]=await call({action:'dispatch',automatic:true,ticket,packet})
    assert.equal(code,200)
    assert.equal(answer.value,value)
    raw.output[0].content[0].text='{"rows":[],"extra":true}'
    assert.throws(()=>readUsage(spec,raw))
    return []
  })
})

test('full revisions fit the HTTP and reservation limits with exact UTF-8 accounting',async()=>{
  for(const [count,limit,model] of [[0,40000,'gpt-6.3-astra'],[2,40000,'gpt-6.3-astra']]){
    const questions=Array(count).fill({label:'Describe a project where you used SQL to check sales reports.',limit:250})
    const request=writerPacket(workshop({profile:sampleProfile,job:sampleJobs[0],questions}))
    const first={resume:'[CONTACT]',coverLetter:'I built internal reports.',answers:questions.map(()=> 'I used SQL to trace discrepancies.')}
    const build=feedback=>project(plan({task:'package',persona:'revision',complex:count>1}),
      JSON.stringify({request,first,feedback,task:instructions.revise,checks:['Keep the source limits.']},(k,v)=>k==='url'?undefined:v))
    const space=limit-Buffer.byteLength(prepare(build('')).wire)
    const feedback='é'.repeat(Math.floor(space/2))+'x'.repeat(space%2)
    const packet=build(feedback)
    const spec=prepare(packet)
    assert.equal(spec.route.model,model)
    assert.equal(Buffer.byteLength(spec.wire),limit)
    assert.equal(spec.maxInput,limit+1024)
    assert.equal(spec.maxTokens,4096)
    assert.equal(spec.reserve,4920320)
    assert.throws(()=>prepare(build(feedback+'x')),{code:'HOSTED_SIZE',limit,bytes:limit+1})
    const {host,call}=fixture()
    host.automaticAccount=async()=>actor
    host.send=async(_,wire)=>{
      assert.equal(wire,spec.wire)
      assert.deepEqual(JSON.parse(JSON.parse(wire).input[1].content),packet.input)
      return {...result,model}
    }
    const [status,{ticket}]=await call({...automaticQuote,model,reserve:spec.reserve,hash:digest(JSON.stringify([spec.route,spec.wire]))})
    assert.equal(status,200)
    const body={action:'dispatch',automatic:true,ticket,packet}
    assert.ok(Buffer.byteLength(JSON.stringify(body))<65536)
    assert.equal((await call(body))[0],200)
    assert.throws(()=>prepare({...packet,input:{...packet.input,feedback:'person@example.org'}}))
    const writer=project(plan({task:'package',persona:'writer'}),JSON.stringify({...request,steps:['x'.repeat(32000)]}))
    assert.throws(()=>prepare(writer),{code:'HOSTED_SIZE',limit:32000})
  }
})

test('complex Sol package critique and factual review allow time for generation and settlement',async t=>{
  const {clientWait,providerWait}=await import('./packet.mjs')
  const waits=[]
  t.mock.method(AbortSignal,'timeout',ms=>{waits.push(ms);return new AbortController().signal})
  for(const persona of ['critic','audit']){
    const route=plan({task:'package',persona,complex:true})
    const ticket={model:route.model}
    assert.equal(route.model,'gpt-6.2-sol')
    assert.equal(providerWait(route.model,route),90000)
    assert.equal(clientWait({action:'dispatch',ticket,packet:route}),125000)
    assert.equal(clientWait({action:'quote',ticket,packet:route}),57000)
    await generate(route,'{}','mock',async()=>Response.json({ok:true}))
  }
  assert.deepEqual(waits,[90000,90000])
  const answer=plan({task:'answer',persona:'writer'})
  assert.equal(providerWait(answer.model,answer),35000)
  assert.equal(clientWait({action:'dispatch',ticket:{model:answer.model},packet:answer}),57000)
})

test('automatic member access is discovered at sign-in and requires both grants through dispatch',async()=>{
  const env={VERCEL_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:'https://fixture.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fixture',ASCEND_AI_ENABLED:'1',ASCEND_AI_SIGNING_KEY:'a'.repeat(64),
    ASCEND_AI_MEMBERS:actor+','+other,ASCEND_AI_AUTOMATIC_MEMBERS:other,
    ASCEND_AI_OPENAI:'a'.repeat(40),ASCEND_AI_GEMINI:'b'.repeat(40)}
  let user={id:other,email:'member@example.org',email_confirmed_at:'2026-01-01'}
  const {host:mock,sent,calls}=fixture()
  const call=async(body,settings=env)=>{
    const host=production(settings,async url=>{
      assert.equal(url,env.NEXT_PUBLIC_SUPABASE_URL+'/auth/v1/user')
      return Response.json(user)
    })
    const h={...headers,origin:host.origin,host:new URL(host.origin).host}
    return handle({method:'POST',headers:h,body},{...host,ledger:mock.ledger,send:mock.send})
  }
  const status={action:'status'}
  assert.deepEqual(await call(status),[200,{automatic:true,spending:counted}])
  assert.deepEqual(sent,[])
  const [code,{ticket}]=await call(automaticQuote)
  assert.equal(code,200)
  assert.equal(ticket.actor,other)
  assert.equal(ticket.automatic,true)
  const dispatch={action:'dispatch',automatic:true,ticket,packet}
  const revoked={...env,ASCEND_AI_AUTOMATIC_MEMBERS:''}
  assert.deepEqual(await call(status,revoked),[200,{spending:counted}])
  assert.equal((await call(dispatch,revoked))[0],403)
  for(const body of [status,automaticQuote,dispatch]){
    assert.equal((await call(body,{...env,ASCEND_AI_MEMBERS:actor}))[0],403)
    assert.equal((await call(body,{...env,VERCEL_ENV:'preview'}))[0],503)
  }
  const verified=user
  for(user of [{...verified,is_anonymous:true},{...verified,email_confirmed_at:null}]){
    assert.equal((await call(status))[0],403)
    assert.equal((await call(dispatch))[0],403)
  }
  user={...verified,id:actor}
  assert.deepEqual(await call({...status,actor:other}),[200,{spending:counted}])
  assert.equal((await call(automaticQuote))[0],403)
  assert.equal((await call(dispatch))[0],403)
  assert.equal(calls.size,0)
  user=verified
  assert.equal((await call(dispatch))[0],200)
  assert.deepEqual(sent,[spec.wire])
})

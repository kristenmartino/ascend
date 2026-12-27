// Host-side integration contract for the saved pilot formats. No network
// defaults, API keys, shared client state, storage, or automatic retries.
import {createRouter,plan} from './models.mjs'

const supported=[
  plan({task:'package',persona:'writer'}),
  plan({task:'package',persona:'critic'}),
  plan({task:'answer',persona:'writer'}),
  plan({task:'answer',persona:'writer',complex:true}),
  plan({task:'answer',persona:'writer',limit:165})
]
function requireOK(condition){
  if(!condition)throw Error('Model request unavailable. No automatic retry.')
}
function count(n){return Number.isSafeInteger(n)&&n>0}

// Only the revision carries all source material, the first draft, critique
// and local checks together. Keep headroom for the 64 KiB dispatch envelope.
// At 4096 output tokens the largest Astra revision reserves $0.492032.
export function checkWireSize(route,bytes){
  const revision=route.task==='package'&&route.persona==='revision'
  const limit=revision&&route.model==='gpt-6.2-sol'?56000:
    revision&&route.model==='gpt-6.3-astra'?40000:32000
  if(bytes>limit)throw Object.assign(Error('Hosted request too large.'),{code:'HOSTED_SIZE',bytes,limit})
}

export function requestFor(route,system,input,maxTokens,json){
  const {model,effort,provider}=route
  if(provider==='openai')return {
    model,store:false,instructions:system,input,reasoning:{effort},max_output_tokens:maxTokens,
    ...(json?{text:{format:{type:'json_object'}}}:{})
  }
  requireOK(provider==='google'&&json)
  return {model,store:false,system_instruction:system,input,
    generation_config:{thinking_level:effort,max_output_tokens:maxTokens},
    response_format:{type:'text',mime_type:'application/json'}}
}

export function unpack(route,response,maxTokens){
  requireOK(response?.model===route.model&&response.status==='completed'&&!response.error&&!response.incomplete_details)
  const usage=response.usage
  let value,inputTokens,outputTokens
  if(route.provider==='openai'){
    const out=response.output.filter(x=>x.type!=='reasoning')
    const msg=out[0]
    requireOK(out.length===1&&msg.type==='message'&&msg.role==='assistant'&&msg.status==='completed'&&
      msg.content.length===1&&msg.content[0].type==='output_text')
    value=msg.content[0].text
    inputTokens=usage.input_tokens
    outputTokens=usage.output_tokens
  }else{
    const out=response.steps.filter(x=>x.type!=='thought')
    requireOK(out.length===1&&out[0].type==='model_output'&&out[0].content.length===1&&out[0].content[0].type==='text')
    value=out[0].content[0].text
    inputTokens=usage.total_input_tokens
    const thinking=usage.total_thought_tokens??0
    requireOK(Number.isSafeInteger(thinking)&&thinking>=0&&count(usage.total_output_tokens)&&!usage.total_tool_use_tokens)
    outputTokens=usage.total_output_tokens+thinking
  }
  requireOK(count(inputTokens)&&count(outputTokens)&&outputTokens<=maxTokens&&
    usage.total_tokens===inputTokens+outputTokens&&typeof value==='string'&&value.trim()&&value.length<=40000)
  return {value,inputTokens,outputTokens}
}

// All capabilities come from a trusted host. Consent covers the exact
// serialized provider request. reserve must be atomic across host sessions.
// An uncertain result retains the reservation. Reconciliation is host-owned.
export function authorizedRouter({device,actor,authorize,reserve,exchange,observe,usage,maxCalls,maxTokens}){
  requireOK(typeof actor==='string'&&actor.trim()&&count(maxCalls)&&maxCalls<=8&&count(maxTokens)&&maxTokens<=8192)
  for(const fn of [authorize,reserve,exchange,usage])requireOK(typeof fn==='function')
  let remaining=maxCalls
  function open(route,options){
    const instructions=options.initialPrompts
    requireOK(instructions?.length===1&&instructions[0].role==='system')
    const system=instructions[0].content
    requireOK(typeof system==='string'&&system.trim())
    const owner=new AbortController()
    let used=false
    return {
      destroy(){owner.abort()},
      async prompt(input,opts={}){
        requireOK(!used&&remaining>0&&typeof input==='string'&&input.trim())
        used=true
        remaining--
        const stop=AbortSignal.any([owner.signal,options.signal,opts.signal,AbortSignal.timeout(35000)].filter(Boolean))
        stop.throwIfAborted()
        // Correction returns an ordered JSON array, which cannot be
        // requested using the pilot's JSON-object response format.
        const json=!['critic','correction'].includes(route.persona)
        const body=JSON.stringify(requestFor(route,system,input,maxTokens,json))
        const bytes=new TextEncoder().encode(body).length
        checkWireSize(route,bytes)
        const ticket=Object.freeze({actor,route,bytes,maxTokens})
        try{
          const accepted=await authorize(ticket,body,stop)
          stop.throwIfAborted()
          requireOK(accepted===true)
          const reserved=await reserve(ticket,stop)
          stop.throwIfAborted()
          requireOK(reserved===true)
          const response=await exchange(route.provider,body,stop)
          stop.throwIfAborted()
          const {value,inputTokens,outputTokens}=unpack(route,response,maxTokens)
          await usage({route,inputTokens,outputTokens})
          stop.throwIfAborted()
          if(json)requireOK(JSON.parse(value)?.constructor===Object)
          if(route.persona==='correction')requireOK(Array.isArray(JSON.parse(value)))
          return value
        }catch{
          stop.throwIfAborted()
          throw Error('Model request unavailable. No automatic retry.')
        }
      }
    }
  }
  return createRouter({device,connectors:supported.map(({model,effort})=>({model,effort,open})),observe})
}

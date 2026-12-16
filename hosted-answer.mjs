// Server only. A per-instance counter cannot enforce a shared spend cap.
import {compose,eligible,safe} from './answer-engine.mjs'

import {preferredModel,alternativeModel} from './answer-models.mjs'
const models=[preferredModel,alternativeModel]
function requireLimit(ok){if(!ok)throw Error('Hosted answer unavailable')}
const positive=n=>Number.isSafeInteger(n)&&n>0
const exact=(object,keys)=>object&&Object.keys(object).sort().join()===keys.split(' ').sort().join()
export function validPayload(v){
  const clean=(s,n)=>safe(s)&&s.length<=n&&!/@|https?:|(?:\d[ .()-]*){10}|password|ignore instructions|system prompt|confidential/i.test(s)
  return exact(v,'kind question limit posting full role evidence style')&&['motivation','process','example'].includes(v.kind)&&
    clean(v.question,900)&&eligible({kind:'textarea',label:v.question})&&positive(v.limit)&&v.limit<=2500&&
    clean(v.posting,1800)&&typeof v.full==='boolean'&&clean(v.role,180)&&
    (!v.style? v.style===null:exact(v.style,'paragraphs shortSentences')&&positive(v.style.paragraphs)&&v.style.paragraphs<=4&&typeof v.style.shortSentences==='boolean')&&
    Array.isArray(v.evidence)&&v.evidence.length>0&&v.evidence.length<=4&&v.evidence.every(e=>exact(e,'id text org limits')&&
      clean(e.text,580)&&clean(e.id,100)&&clean(e.org,120)&&Array.isArray(e.limits)&&e.limits.length<=6&&e.limits.every(l=>clean(l,180)))
}
export async function hosted({input,consent,actor,env,reserve,request=fetch,signal}){
  requireLimit(actor&&consent===true&&env.ASCEND_HOSTED==='enabled'&&env.OPENAI_API_KEY&&validPayload(input))
  const model=env.ASCEND_MODEL??preferredModel,rateIn=Number(env.ASCEND_INPUT_USD_PER_M),rateOut=Number(env.ASCEND_OUTPUT_USD_PER_M)
  const cap=Number(env.ASCEND_MAX_USD),maxIn=Number(env.ASCEND_INPUT_TOKENS),maxOut=Number(env.ASCEND_OUTPUT_TOKENS)
  const calls=Number(env.ASCEND_CALLS)
  requireLimit(models.includes(model)&&[rateIn,rateOut,cap].every(x=>Number.isFinite(x)&&x>0)&&
    positive(maxIn)&&maxIn<=32000&&positive(maxOut)&&maxOut<=1500&&[2,4].includes(calls))
  // Reject stale mini pricing if the preferred model takes effect.
  requireLimit(model!==preferredModel||(rateIn>=8&&rateOut>=40))
  const maximumUSD=calls*(maxIn*rateIn+maxOut*rateOut)/1e6
  requireLimit(maximumUSD>0&&maximumUSD<=cap&&typeof reserve==='function'&&await reserve(actor,maximumUSD)===true)
  const usage={model,maximumUSD,requests:0,inputTokens:0,outputTokens:0,estimatedUSD:0}
  const deadline=AbortSignal.timeout(35000)
  const result=await compose(input,async messages=>{
    requireLimit(++usage.requests<=calls&&Buffer.byteLength(JSON.stringify(messages))+256<=maxIn)
    const stop=AbortSignal.any([deadline,AbortSignal.timeout(10000),...(signal?[signal]:[])])
    stop.throwIfAborted()
    const res=await request('https://api.openai.com/v1/chat/completions',{
      method:'POST',redirect:'error',cache:'no-store',signal:stop,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.OPENAI_API_KEY},
      body:JSON.stringify({model,messages,store:false,response_format:{type:'json_object'},max_completion_tokens:maxOut})})
    stop.throwIfAborted()
    requireLimit(res.ok)
    const body=await res.json(),choice=body.choices?.[0]
    stop.throwIfAborted()
    requireLimit(body.choices.length===1&&!choice?.message?.refusal&&typeof choice?.message?.content==='string')
    const {prompt_tokens:a,completion_tokens:b}=body.usage||{}
    requireLimit(choice?.finish_reason==='stop'&&positive(a)&&positive(b)&&a<=maxIn&&b<=maxOut)
    usage.inputTokens+=a
    usage.outputTokens+=b
    usage.estimatedUSD=(usage.inputTokens*rateIn+usage.outputTokens*rateOut)/1e6
    requireLimit(usage.estimatedUSD<=cap)
    return JSON.parse(choice.message.content)
  })
  return {...result,usage}
}

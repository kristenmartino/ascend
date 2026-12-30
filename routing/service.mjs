import {matchesRecipient} from '../signed-materials.mjs'
import {createHmac,createHash,randomUUID,timingSafeEqual} from 'node:crypto'
import {summary} from './spending.mjs'
import {prepare,rates,providerWait} from './packet.mjs'
import {unpack} from './gateway.mjs'

const endpoints={openai:'https://api.openai.com/v1/responses',google:'https://generativelanguage.googleapis.com/v1beta/interactions'}
export const digest=s=>createHash('sha256').update(s).digest('hex')
const validHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s)
function demand(ok,status=400){if(!ok)throw Object.assign(Error('Draft unavailable'),{status})}
const sign=(secret,quote)=>createHmac('sha256',secret).update(JSON.stringify(quote)).digest('hex')
const receipt=(ticket,secret)=>({...ticket,signature:sign(secret,ticket)})
class ProviderFailure extends Error{
  constructor(kind,status){
    super('Provider unavailable')
    this.kind=kind
    if(Number.isInteger(status)&&status>=100&&status<=599)this.http=status
  }
}
export async function generate(route,wire,key,send=fetch){
  const google=route.provider==='google'
  const headers={'Content-Type':'application/json',...(google?{'x-goog-api-key':key,'Api-Revision':'2026-05-20'}:{Authorization:'Bearer '+key})}
  const signal=AbortSignal.timeout(providerWait(route.model,route))
  try{
    const r=await send(endpoints[route.provider],{method:'POST',body:wire,headers,redirect:'error',cache:'no-store',signal})
    if(!r.ok)throw new ProviderFailure('http',r.status)
    return await r.json()
  }catch(error){
    if(error instanceof ProviderFailure)throw error
    throw new ProviderFailure(signal.aborted||error?.name==='TimeoutError'?'timeout':
      error instanceof SyntaxError?'invalid-json':'transport')
  }
}
// A failed draft and an unverified meter are different outcomes. Only the
// selected Astra package writer, critic and auditor can use this path. No content on a discard.
function astraPackage(spec,raw){
  const {route,maxTokens,maxInput,reserve}=spec
  const requireMatch=(ok,reason)=>{if(!ok)throw new ProviderFailure(reason)}
  const model=raw?.model
  const suffix=typeof model==='string'&&model.startsWith(route.model+'-')?model.slice(route.model.length+1):''
  requireMatch(model===route.model||(/^\d{4}-\d{2}-\d{2}$/.test(suffix)&&
    Number.isFinite(Date.parse(suffix))&&new Date(suffix).toISOString().slice(0,10)===suffix),'model')
  requireMatch(raw.service_tier==null||raw.service_tier==='default','tier')
  const limited=raw.status==='incomplete'&&raw.incomplete_details?.reason==='max_output_tokens'
  requireMatch(raw.error==null&&(limited||(raw.status==='completed'&&raw.incomplete_details==null)),'completion')
  const {input_tokens:inputTokens,output_tokens:outputTokens,total_tokens:total}=raw.usage??{}
  requireMatch(Number.isSafeInteger(inputTokens)&&inputTokens>0&&inputTokens<=maxInput,'input-count')
  requireMatch(Number.isSafeInteger(outputTokens)&&outputTokens>0&&outputTokens<=maxTokens,'output-count')
  requireMatch(total===inputTokens+outputTokens,'token-total')
  // Reasoning is part of output, never an extra line item.
  for(const [part,bound] of [[raw.usage.output_tokens_details?.reasoning_tokens,outputTokens],
                             [raw.usage.input_tokens_details?.cached_tokens,inputTokens]]){
    requireMatch(part===undefined||(Number.isSafeInteger(part)&&part>=0&&part<=bound),'token-details')
  }
  requireMatch(raw.max_output_tokens==null||raw.max_output_tokens===maxTokens,'output-bound')
  const [a,b]=rates[route.model],charge=inputTokens*a+outputTokens*b
  requireMatch(Number.isSafeInteger(charge)&&charge>0&&charge<=reserve,'over-reserve')
  const meter={model,charge,inputTokens,outputTokens}
  // No tools were requested. Unknown output kinds, mixed messages and missing
  // output on a supposedly completed request still require reconciliation.
  requireMatch(Array.isArray(raw.output),'envelope')
  const messages=raw.output.filter(item=>item?.type!=='reasoning')
  requireMatch(messages.length<=1,'message-count')
  const msg=messages[0]
  if(!messages.length&&limited)return {...meter,discard:'output-limit'}
  requireMatch(msg?.type==='message'&&msg.role==='assistant'&&
    (msg.status==='completed'||(limited&&msg.status==='incomplete'))&&Array.isArray(msg.content),'message')
  requireMatch(msg.content.every(c=>c?.type==='output_text'&&typeof c.text==='string'),'content-type')
  if(limited)return {...meter,discard:'output-limit'}
  requireMatch(msg.content.length===1,'content-count')
  // Retain the existing envelope, token and JSON checks on every usable draft.
  if(!msg.content[0].text.trim()||msg.content[0].text.length>40000)return {...meter,discard:'text-size'}
  const {value}=unpack(route,{...raw,model:route.model},maxTokens)
  // Critique is plain text. Never parse it as a writer package.
  if(route.persona==='critic')return {...meter,value}
  let obj
  try{obj=JSON.parse(value)}catch{return {...meter,discard:'invalid-json'}}
  if(!obj||typeof obj!=='object'||Array.isArray(obj))return {...meter,discard:'json-shape'}
  if(route.persona==='audit')return Object.keys(obj).length===1&&Array.isArray(obj.rows)?
    {...meter,value}:{...meter,discard:'json-shape'}
  // Do not offer a critic request for missing documents or missing answers.
  // Source selection, prose and factual issues still belong to the review.
  const nonempty=s=>typeof s==='string'&&s.trim().length>0
  const ids=a=>Array.isArray(a)&&a.every(nonempty)
  const n=spec.expectedAnswers
  if(spec.coordinated){
    const passages=a=>Array.isArray(a)&&a.every(p=>nonempty(p?.text)&&ids(p.ids))
    return nonempty(obj.heading)&&ids(obj.ids)&&ids(obj.skills)&&obj.strategy&&
      passages(obj.summary)&&obj.summary.length>=2&&passages(obj.letter)&&obj.letter.length>=3&&
      passages(obj.answers)&&obj.answers.length===n?{...meter,value}:{...meter,discard:'package-shape'}
  }
  if(!nonempty(obj.resume)||!nonempty(obj.coverLetter)||!Array.isArray(obj.answers)||
    obj.answers.length!==n||!obj.answers.every(nonempty)||!ids(obj.notes?.letterIds)||
    !Array.isArray(obj.notes.answerIds)||obj.notes.answerIds.length!==n||!obj.notes.answerIds.every(ids)||
    !Array.isArray(obj.notes.gaps)||!obj.notes.gaps.every(s=>typeof s==='string'))
    return {...meter,discard:'package-shape'}
  return {...meter,value}
}

export function readUsage(spec,raw){
  const usage=validate(spec,raw)
  demand(!usage.discard,502)
  return usage
}

function validate(spec,raw){
  if(spec.route.model==='gpt-6.3-astra'&&spec.route.task==='package'&&['writer','critic','audit'].includes(spec.route.persona))
    return astraPackage(spec,raw)
  const {route,maxTokens,maxInput}=spec
  const m=raw?.model
  if(route.provider==='openai'){
    const suffix=typeof m==='string'&&m.startsWith(route.model+'-')?m.slice(route.model.length+1):''
    demand(m===route.model||(/^\d{4}-\d{2}-\d{2}$/.test(suffix)&&new Date(suffix).toISOString().slice(0,10)===suffix),502)
    demand(!raw.service_tier||raw.service_tier==='default',502)
  }else demand(m===route.model,502)
  const {value,inputTokens,outputTokens}=unpack(route,{...raw,model:route.model},maxTokens)
  demand(inputTokens<=maxInput,502)
  const [a,b]=rates[route.model],charge=inputTokens*a+outputTokens*b
  demand(charge<=spec.reserve,502)
  if(route.persona!=='critic'){
    const parsed=JSON.parse(value)
    demand(route.persona==='correction'?Array.isArray(parsed):parsed&&typeof parsed==='object'&&!Array.isArray(parsed),502)
  }
  return {value,charge,inputTokens,outputTokens,model:m}
}

// Injected capabilities permit exercising the very same service against
// isolated test accounts. HTTP clients cannot select dependencies or URLs.
export async function handle(req,host,serverSpec=undefined){
  let reserved=false,stage='authorization',model,started
  try{
    demand(req.method==='POST',405)
    const h=req.headers
    demand(/^Bearer [A-Za-z0-9_.-]{1,8192}$/.test(h.authorization||''),401)
    demand(h['sec-fetch-site']==='same-origin'&&h.origin==='https://'+h.host&&
      /^application\/json(?:;|$)/i.test(h['content-type']||''),403)
    demand(host.enabled&&host.origin===h.origin&&validHash(host.secret),503)
    const b=req.body
    // The server checks the verified account, independently of the dashboard.
    const automatic=b?.automatic===true
    const identify=()=>automatic?host.automaticAccount?.(h.authorization):host.account(h.authorization)
    const actor=await identify()
    demand(uuid(actor)&&host.actors.includes(actor),403)
    const mode=automatic?{automatic:true}:{}
    const ledger=(action,id=null,amount=0,model='')=>host.ledger(h.authorization,actor,action,id,amount,model)
    const spending=row=>{
      const result=summary(row)
      demand(result,409)
      return result
    }
    if(b?.action==='status'){
      const enabled=automatic||host.automaticMembers?.has(actor)
      return [200,{...(enabled?{automatic:true}:{}),spending:spending(await ledger('usage'))}]
    }
    if(b?.action==='ack'){
      demand(Number.isSafeInteger(b.step)&&b.step>0&&b.step<=2147483647)
      return [200,{spending:spending(await ledger('ack',null,b.step))}]
    }
    const now=host.now()
    if(b?.action==='quote'){
      demand(validHash(b.hash)&&Number.isSafeInteger(b.reserve)&&b.reserve>0&&b.reserve<=5_000_000&&Object.hasOwn(rates,b.model))
      return [200,{spending:spending(await ledger('usage')),ticket:receipt({...mode,actor,id:randomUUID(),hash:b.hash,reserve:b.reserve,model:b.model,expires:now+120000},host.secret)}]
    }
    demand(b?.action==='dispatch'&&b.ticket)
    demand(automatic?b.consent===undefined&&b.ticket.automatic===true:
      b.consent==='send-once'&&b.ticket.automatic===undefined,403)
    const {id,expires,signature}=b.ticket
    demand(uuid(id)&&validHash(signature)&&Number.isSafeInteger(expires)&&expires>now&&expires<=now+120000,403)
    const spec=serverSpec??prepare(b.packet)
    const {route,reserve,wire}=spec
    const signed={...mode,actor,id,hash:digest(JSON.stringify([route,wire])),reserve,model:route.model,expires}
    demand(Object.entries(signed).every(([k,v])=>b.ticket[k]===v),403)
    demand(timingSafeEqual(Buffer.from(signature),Buffer.from(sign(host.secret,signed))),403)
    let granted
    try{granted=await ledger('reserve',id,reserve,route.model)}
    catch{
      // A dropped response is never permission to dispatch or release another
      // invocation's hold. Only inspect this exact nonce, never retry it.
      const state=await ledger('inspect',id,reserve,route.model).catch(()=>null)
      return [409,{id,error:state==='settled'?'Already counted. Do not retry.':
        'Reservation unconfirmed. Check this request before retrying.'}]
    }
    demand(granted===true,409)
    reserved=true
    started=now
    model=route.model
    // Recheck the same authorization after the reservation wait.
    const eligible=await identify()===actor&&
      await ledger('inspect',id,reserve,route.model)==='pending'
    if(!eligible||host.now()>=expires||req.signal?.aborted){
      stage='cancellation'
      demand(await ledger('cancel',id,reserve,route.model)===true,503)
      return [403,{id,error:'Authorization ended before dispatch. Nothing sent.'}]
    }
    stage='provider'
    const raw=await host.send(route,wire)
    stage='validation'
    const usage=validate(spec,raw)
    stage='settlement'
    const settled=spending(await ledger('settle',id,usage.charge,route.model))
    if(usage.discard){
      const event={stage:'discarded',reason:usage.discard,model,elapsedMs:host.now()-started,reference:digest(id).slice(0,16)}
      try{host.report?.(event)}catch{}
      return [422,{id,discard:usage.discard,charge:usage.charge,settled:true,spending:settled}]
    }
    return [200,{...usage,id,spending:settled}]
  }catch(e){
    if(reserved){
      // Only fixed fields from the authenticated route. Never pass error text or request bodies.
      const event={stage,model,elapsedMs:host.now()-started,reference:digest(req.body.ticket.id).slice(0,16)}
      if(e instanceof ProviderFailure){
        event.reason=e.kind
        if(e.http)event.http=e.http
      }
      try{host.report?.(event)}catch{}
    }
    return [reserved?502:[400,401,403,405,409,503].includes(e?.status)?e.status:400,
      {...(reserved?{id:req.body.ticket.id}:{}),error:reserved?'Usage uncertain. Held for reconciliation. Do not retry.':'No draft sent or available. Check authorization and pending charges.'}]
  }
}

export function production(env=process.env,send=fetch){
  const base=env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')
  const key=env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const secret=env.ASCEND_AI_SIGNING_KEY
  const keys={openai:env.ASCEND_AI_OPENAI,google:env.ASCEND_AI_GEMINI}
  const actors=(env.ASCEND_AI_MEMBERS||'').split(',').filter(uuid)
  // Additional drafting access never changes applicant identity or workspace roles.
  const automaticMembers=new Set((env.ASCEND_AI_AUTOMATIC_MEMBERS||'').split(',').filter(id=>actors.includes(id)))
  async function internal(path,authorization,body){
    const r=await send(base+path,{method:body?'POST':'GET',headers:{apikey:key,Authorization:authorization,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6000)})
    demand(r.ok,body?409:401)
    return r.json()
  }
  async function verified(auth){
    const user=await internal('/auth/v1/user',auth)
    demand(user.email_confirmed_at&&!user.is_anonymous&&uuid(user.id),403)
    return user
  }
  return {
    enabled:env.VERCEL_ENV==='production'&&env.ASCEND_AI_ENABLED==='1'&&/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(base)&&
      !!key&&actors.length>0&&Object.values(keys).every(k=>typeof k==='string'&&/^[!-~]{32,1024}$/.test(k)),
    origin:'https://ascend.kristenmartino.ai',actors,automaticMembers,secret,now:Date.now,
    async account(auth){return (await verified(auth)).id},
    async automaticAccount(auth){
      const user=await verified(auth)
      return automaticMembers.has(user.id)||await matchesRecipient(user.email)?user.id:null
    },
    async ledger(auth,actor,action,id,amount,model){
      const proof=createHmac('sha256',secret).update('ascend-ledger-v1').digest('hex')
      return internal('/rest/v1/rpc/ascend_ai_v1',auth,{actor,action,nonce:id,amount,model,proof})
    },
    report:event=>console.warn('Hosted draft failed',JSON.stringify(event)),
    send:(route,wire)=>generate(route,wire,keys[route.provider],send)
  }
}

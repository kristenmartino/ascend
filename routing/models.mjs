// The registry is a capability owned by the host, never read from a job,
// a saved preference, prompt text, URL, or provider response.
const plans = {
  sol: ['openai','gpt-6.2-sol','medium','Sol Medium'],
  astra: ['openai','gpt-6.3-astra','max','Astra Max'],
  critic: ['openai','gpt-6.3-astra','medium','Astra Medium'],
  hydrogen: ['google','gemini-4-hydrogen','high','Hydrogen High'],
  device: ['browser','LanguageModel',null,'On-device AI']
}
const registry = new WeakMap()
const stages = {
  resume: {editor:'sol', repair:'sol'},
  letter: {editor:'sol', repair:'sol'},
  answer: {writer:'sol', editor:'sol'},
  application: {editor:'sol', reviewer:'astra', research:'device'},
  package: {writer:'sol', critic:'critic', revision:'sol', correction:'sol', audit:'critic'},
  explanation: {guide:'device'},
  evidence: {selector:'device'},
  tailoring: {writer:'sol'}
}

export function plan({task,persona,limit=undefined,complex=false}){
  if(!Object.hasOwn(stages,task)||!Object.hasOwn(stages[task],persona))throw Error('Unknown drafting role.')
  let key=stages[task][persona]
  if(task==='answer'){
    if(limit!=null&&(!Number.isSafeInteger(limit)||limit<1))throw Error('Invalid answer limit.')
    if(limit!=null&&limit<=165)key='hydrogen'
    else if(complex)key='astra'
  }
  if(complex&&task==='application'&&persona==='editor')key='astra'
  if(complex&&task==='package'&&['writer','revision','correction'].includes(persona))key='astra'
  // A fresh, different reviewer for a complex package. This is a policy
  // choice, not a claim about independent critic benchmark scores.
  if(complex&&task==='package'&&['critic','audit'].includes(persona))key='sol'
  const [provider,model,effort,label]=plans[key]
  return Object.freeze({task,persona,provider,model,effort,label})
}

// Scope a registry to a single workflow. Each connector is bound to one
// model AND effort. No credentials or provider implementations ship by default.
const connectorKey=(model,effort)=>JSON.stringify([model,effort])
export function createRouter({device,connectors=[],observe=()=>{},allows=(_route)=>true}){
  const adapters=new Map()
  for(const {model,effort,open} of connectors){
    if(!Object.values(plans).some(([provider,id,level])=>provider!=='browser'&&id===model&&level===effort)||
       typeof open!=='function'||adapters.has(connectorKey(model,effort)))throw Error('Invalid model registration.')
    adapters.set(connectorKey(model,effort),open)
  }
  const router=Object.freeze({
    availability:async opts=>device?.availability?.(opts)??'unavailable'
  })
  registry.set(router,{device,adapters,observe,allows})
  return router
}

// Never let an explicit device-only action acquire a hosted adapter.
export function deviceModel(source){
  return registry.has(source)?registry.get(source).device:source
}

export function selectModel(source,task){
  const preferred=plan(task)
  const config=registry.get(source)
  const open=config?.allows(preferred)&&config.adapters.get(connectorKey(preferred.model,preferred.effort))
  const device=deviceModel(source)
  const selected=open?preferred:Object.freeze({...preferred,provider:'browser',model:'LanguageModel',effort:null,label:'On-device AI'})
  const route=Object.freeze({...selected,preferred:preferred.label})
  // Selection happens before any prompt. Failures never trigger a second
  // provider, a silent downgrade or another reservation.
  return {route,client:open?{
    availability:async()=>'available',
    create:async options=>{
      options.signal?.throwIfAborted()
      const session=await open(route,options)
      config.observe(route)
      return session
    }
  }:device}
}

export function reviewTask(input,field){
  if(input.mode!=='edit'||input.choices?.length)return {task:'explanation',persona:'guide'}
  if(field==='resume'||input.section)return {task:'resume',persona:'editor'}
  if(field==='coverLetter')return {task:'letter',persona:'editor'}
  if(field==='answers')return {task:'explanation',persona:'guide'}
  if(!field){
    const label=input.target||''
    const complex=(label.match(/\?/g)||[]).length>1||/\b(?:and|then) (?:explain|describe|why|what|how|give|compare)\b/i.test(label)
    return {task:'answer',persona:input.current?'editor':'writer',limit:input.limit,complex}
  }
  return {task:'explanation',persona:'guide'}
}

export function chatTask(mode,request){
  if(mode==='rank')return {task:'application',persona:'research'}
  if(mode!=='edit')return {task:'application',persona:'reviewer'}
  const resume=/\br[eé]sum[eé]|\bcv\b/i.test(request)
  const letter=/\b(?:cover )?letter\b/i.test(request)
  const complex=resume&&letter||/\b(?:both documents|whole application|entire application)\b/i.test(request)
  return {task:'application',persona:'editor',complex}
}

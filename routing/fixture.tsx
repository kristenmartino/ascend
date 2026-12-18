// Entry point for an isolated test build only. Never imported by the app.
import Dashboard from '../Dashboard'
import {ModelContext} from './ModelContext'
import {authorizedRouter} from './gateway.mjs'

function fixtureRouter(){
  if(typeof window==='undefined')return null
  if(location.origin!=='https://ascend-test.invalid')throw Error('This test requires the synthetic origin.')
  const log:any[]=[]
  ;(window as any).routingTrace=log
  // Use the existing intercepted reviewer as the fictional response source.
  const device=(window as any).LanguageModel
  let approved='',reserved=false
  return authorizedRouter({
    device,actor:'fixture',maxCalls:8,maxTokens:2048,
    authorize:async(t:any,b:string)=>{
      if(t.actor!=='fixture'||b.includes('alex@example.org'))return false
      approved=b
      return true
    },
    reserve:async()=>{reserved=true;return true},
    exchange:async(provider:string,body:string)=>{
      if(!reserved||approved!==body)throw Error('Missing authorization')
      approved='';reserved=false
      const {model,input,reasoning,generation_config}=JSON.parse(body)
      const session=await device.create()
      let text
      try{text=await session.prompt(input)}finally{session.destroy()}
      log.push([provider,model,reasoning?.effort||generation_config.thinking_level])
      return provider==='openai'?{status:'completed',model,usage:{input_tokens:100,output_tokens:40,total_tokens:140},
        output:[{type:'message',status:'completed',role:'assistant',content:[{type:'output_text',text}]}]}:
        {status:'completed',model,usage:{total_input_tokens:100,total_output_tokens:40,total_tokens:140},
          steps:[{type:'model_output',content:[{type:'text',text}]}]}
    },usage:()=>{},observe:()=>{}
  })
}
export const models=fixtureRouter()
export default function Fixture(){
  return <ModelContext.Provider value={models}><Dashboard/></ModelContext.Provider>
}

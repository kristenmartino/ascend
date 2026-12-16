// This module accepts no workspace input. Prices per million tokens, standard text.
import {createHash} from 'node:crypto'
import {examples,fixture,setup} from '../answer-benchmark.mjs'
import {messages,promptVersion} from '../answer-engine.mjs'
import {validPayload} from '../hosted-answer.mjs'

const rates=[
  ['google','gemini-4-carbon',4,20,'high'],
  ['google','gemini-4-neon',3,15,'xhigh'],
  ['anthropic','claude-opus-5-5',4,20,'high'],
  ['anthropic','claude-fable-5-2',8,40,'max'],
  ['openai','gpt-6.3-astra',8,40,'medium','max'],
  ['anthropic','claude-sonnet-5-5',2,10,'high','xhigh'],
  ['google','gemini-4-hydrogen',1.5,7.5,'low','high'],
  ['openai','gpt-6.2-sol',2,10,'low','medium'],
  ['openai','gpt-6.1-terra',1,5,'medium'],
  ['anthropic','claude-haiku-5-5',.1,.5,'xhigh'],
  ['google','gemini-3.5-flash-lite',.3,2.5,'low']
]
const estimate={low:500,medium:1000,high:2000,xhigh:4000,max:8000}
export const configs=rates.flatMap(([provider,model,priceIn,priceOut,...efforts])=>
  efforts.map(effort=>({provider,model,effort,id:model+' / '+effort,priceIn,priceOut,
    expected:estimate[effort],maxOut:Math.max(2048,2*estimate[effort])})))
export const pilot=[1,9,15,22] // debugging, KPI process, contribution scope, motivation
export const all=pilot.concat(examples.map((_,i)=>i+1).filter(id=>!pilot.includes(id)))
export function hash(data){return createHash('sha256').update(JSON.stringify(data)).digest('hex')}
export const prompts=examples.map(example=>{
  const {input}=setup(example)
  if(!validPayload(input))throw Error('Invalid fictional input')
  return messages('draft',{input})
})
export const version=hash({fixture,promptVersion,configs,prompts,all})
// Integer tenths of a microdollar. Round only for display.
export const scale=10_000_000
export function units(config,input,output){
  if(!configs.includes(config)||![input,output].every(n=>Number.isSafeInteger(n)&&n>0&&n<1e7))
    throw Error('Invalid price or usage')
  return input*Math.round(config.priceIn*10)+output*Math.round(config.priceOut*10)
}
export function plan(ids){
  return ids.flatMap(caseId=>configs.map(config=>({
    config,caseId,prompt:prompts[caseId-1],key:config.id+'#'+caseId,
    estimateUSD:units(config,500,config.expected)/scale
  })))
}

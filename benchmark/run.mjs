// Standalone local benchmark only. Never imported by the server or browser.
import {existsSync,mkdirSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {fixture} from '../answer-benchmark.mjs'
import {promptVersion} from '../answer-engine.mjs'
import {headers} from './formats.mjs'
import {configs,scale,version} from './plan.mjs'
import {openSession,stagePlan} from './session.mjs'
import {demo,html,review} from './review.mjs'

const directory=join(homedir(),'.ascend','fictional-benchmark-v1')
const variables={openai:'OPENAI_API_KEY',anthropic:'ANTHROPIC_API_KEY',google:'GEMINI_API_KEY'}
function ensureDirectory(){
  mkdirSync(directory,{recursive:true,mode:0o700})
}
function save(name,value){
  ensureDirectory()
  const path=join(directory,name)
  if(!existsSync(path))writeFileSync(path,value,{flag:'wx',mode:0o600})
  console.log(path)
}
function preview(stage){
  const {tasks,cap,consent}=stagePlan(stage)
  const estimate=tasks.reduce((n,t)=>n+t.estimateUSD,0)
  const requests=tasks.map(({request})=>request)
  console.log(JSON.stringify({fixture,promptVersion,stage,requests},null,2))
  console.log(tasks.length+' drafts. Estimated $'+estimate.toFixed(2)+'. Cumulative stop $'+cap/scale+'.')
  console.log('Synthetic data only. Confirm pricing, model availability and retention before any paid run.')
  console.log('Preview code for '+stage+': '+consent)
}
function exportResults(stage,rows){
  const stem=stage+'-'+version.slice(0,12)
  save(stem+'-diagnostics.json',JSON.stringify({version,fixture,promptVersion,rows},null,2))
  const packet=review(rows)
  save(stem+'-review.html',html(packet))
}
async function main(args){
  const [action='plan',stage,approval]=args
  if(action==='practice')return save('Practice-'+version.slice(0,12)+'.html',html(demo()))
  if(action==='preview')return preview(stage)
  if(action==='plan'){
    console.table(configs.map(c=>({model:c.model,effort:c.effort,input:c.priceIn,output:c.priceOut})))
    for(const name of ['pilot','remaining']){
      const {tasks,cap}=stagePlan(name)
      console.log(name,tasks.length,'drafts. Estimated $'+tasks.reduce((s,x)=>s+x.estimateUSD,0).toFixed(2),
        'Cumulative stop $'+cap/scale)
    }
    console.log('Offline plan. No provider requests.')
    return
  }
  if(action==='status'){
    if(!existsSync(join(directory,'usage.sqlite')))return console.log('No local run.')
    const session=openSession(join(directory,'usage.sqlite'))
    try{
      const {pending,spent,rows}=session.snapshot()
      console.log(rows.length+' completed. Reserved or spent $'+(spent/scale).toFixed(5),{pending})
    }finally{session.close()}
    return
  }
  if(action!=='run' || args.length!==3 || stagePlan(stage).consent!==approval)
    throw Error('Use plan, practice, status, preview <stage>, or run <stage> <preview-code>.')
  if(process.env.VERCEL||process.env.CI)throw Error('Local use only.')
  const missing=Object.values(variables).filter(v=>!process.env[v]?.trim())
  if(missing.length)throw Error('No requests sent. Missing local environment variables: '+missing.join(', '))
  // Do not read any workspace files, use user-supplied URLs, or follow redirects.
  const auth=Object.fromEntries(Object.entries(variables).map(([p,k])=>[p,headers(p,process.env[k])]))
  ensureDirectory()
  const session=openSession(join(directory,'usage.sqlite'))
  try{
    const {rows,spent}=await session.run(stage,approval,async ({request,config})=>{
      await wait(1100)
      const res=await fetch(request.url,{method:'POST',redirect:'error',headers:auth[config.provider],
        signal:AbortSignal.timeout(240000),body:JSON.stringify(request.body)})
      if(!res.ok)throw Error('Provider failed')
      return await res.json()
    })
    console.log(rows.length+' completed. Estimated cumulative $'+(spent/scale).toFixed(5))
    exportResults(stage,stage==='pilot'?rows.slice(0,stagePlan('pilot').tasks.length):rows)
  }finally{session.close()}
}
main(process.argv.slice(2)).catch(error=>{
  console.error(error.message)
  process.exitCode=1
})

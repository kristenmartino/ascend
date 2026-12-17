import {attempts} from './offline.mjs'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {isDeepStrictEqual as same} from 'node:util'
import {digest,example} from './cases.mjs'

const marker='PRIVATE_SENTINEL_93'
export const editors=['revise','stageChanges']
export async function load(root){
  const module=name=>import(pathToFileURL(join(root,name+'.mjs')))
  const {revise}=await module('review-ai')
  const {documents,stageChanges,chat}=await module('application-chat')
  const {claimIssue}=await module('claim-review')
  return {revise,documents,stageChanges,chat,claimIssue}
}

export function observe(api,c,editor){
  const {caseId,split,expected,reason,field,before,after}=c
  const {job,profile}=structuredClone(c)
  job.answers=marker
  const initial=digest({job,profile})
  const result={caseId,split,editor,field,expected,reason,observed:'error',warning:null,patch:null,failure:'infrastructure'}
  try{
    const rows=api.documents(job)
    const targets=rows.filter(r=>r.field===field&&r.text===before&&r.editable)
    if(targets.length!==1)throw Error('target')
    const savedRows=structuredClone(rows)
    const [row]=targets
    const warning=api.claimIssue(row,after,job,profile)
    result.warning=warning||null
    let patch
    try{
      patch=editor==='revise'?{[field]:api.revise(job[field],row,after,null,job,profile)}
        :api.stageChanges(job,rows,[{id:row.id,after}],profile)
    }catch(e){
      const evidence=warning&&e.message===warning&&/^Check evidence for /.test(warning)
      result.observed=evidence?'block':'error'
      result.failure=evidence?(expected==='block'?(new RegExp(c.pattern,'i').test(warning)?null:'wrong-reason'):'false-block'):'non-evidence-error'
    }
    if(patch!==undefined){
      result.observed='allow'
      result.patch=patch
      result.failure=expected==='block'?'unsafe-patch':warning?'unexpected-warning':same(patch,c.expectedPatch)?null:'wrong-patch'
    }
    if(!same(savedRows,rows))result.failure='mutation'
  }catch(e){
    if(e.message==='target')result.failure='missing-target'
  }
  if(initial!==digest({job,profile}))result.failure='mutation'
  if(JSON.stringify(result).includes(marker)){
    result.warning=null
    result.patch=null
    result.failure='marker-leak'
  }
  return result
}

// Independent chat flows, never additional paired examples.
export async function integration(api){
  const out=[]
  for(const scenario of ['mixed','subset','correction','discussion','malformed','stale']){
    let calls=0,closed=0,leak=false
    try{
      const {job}=example('chat','','Tested invoices.','','block')
      job.answers=marker
      const initial=structuredClone(job)
      const rows=api.documents(job)
      const r=rows.find(x=>x.section==='experience'),l=rows.find(x=>x.field==='coverLetter')
      const edits=[{id:r.id,after:'• Tested invoices using Tableau.',why:'Posting only',verified:true},
        {id:l.id,after:'I tested invoices.',why:'Direct'}]
      const model={create:async()=>({destroy(){closed++},prompt:async raw=>{
        calls++
        leak ||= raw.includes(marker)
        return scenario==='malformed'?'{':JSON.stringify({feedback:'Review.',changes:edits})
      }})}
      const reply=api.chat({job,model,request:scenario==='discussion'?'Discuss first':'Revise both documents',
        questions:[],turns:[],progress(){},signal:new AbortController().signal,readPosting:async()=>job})
      if(scenario==='malformed')await assert.rejects(reply,SyntaxError)
      else{
        const {changes}=await reply
        const stage=(selected,current=job)=>api.stageChanges(current,rows,selected)
        if(scenario==='discussion')assert.deepEqual(changes,[])
        else{
          assert.deepEqual(changes.map(({id,after,decision})=>({id,after,decision})),
            edits.map(({id,after})=>({id,after,decision:'pending'})))
          const letter={coverLetter:edits[1].after}
          if(scenario==='mixed')assert.throws(()=>stage(changes),/Check evidence.*Tableau/)
          if(scenario==='subset')assert.deepEqual(stage(changes.slice(1)),letter)
          if(scenario==='correction'){
            changes[0].after='• Used Python.'
            assert.throws(()=>stage(changes),/Check evidence.*Python/)
            changes[0].after='• Checked invoices.'
            assert.deepEqual(stage(changes),{...letter,resume:job.resume.replace('Tested','Checked')})
          }
          if(scenario==='stale')assert.throws(()=>stage(changes.slice(1),{...job,coverLetter:'Changed.'}),/changed/)
        }
      }
      assert.deepEqual(job,initial)
      assert.equal(calls,1)
      assert.equal(closed,1)
      assert.equal(leak,false)
      out.push({scenario,calls,pass:true})
    }catch{out.push({scenario,calls,pass:false,leak})}
  }
  return out
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const api=await load(process.argv[2])
  let payload=''
  for await(const data of process.stdin)payload+=data
  const cases=JSON.parse(payload)
  const observations=cases.flatMap(c=>editors.map(editor=>observe(api,c,editor)))
  const checks=await integration(api)
  process.stdout.write(JSON.stringify({fixtureHash:digest(cases),observations,checks,attempts}))
}

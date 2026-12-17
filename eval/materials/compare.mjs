// Run the same synthetic examples against one or two trusted source trees.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cases,digest,sha} from './cases.mjs'

const here=import.meta.dirname
const pin='fc2dbe8050b51ffe01139228279bf0a361d039fce40b0c469356e9f61d12051b'
export function evaluate(dir=resolve(here,'../..')){
  const root=resolve(dir)
  assert.equal(digest(cases),pin,'Review the fixture diff before updating its digest')
  assert.equal(new Set(cases.map(c=>c.caseId)).size,cases.length)
  for(const c of cases){
    assert.equal(c.job[c.field].split(c.before).length,2,c.caseId)
    assert.deepEqual(c.expectedPatch,c.expected==='allow'?{[c.field]:c.job[c.field].replace(c.before,c.after)}:null)
    if(c.expected==='block')assert.ok(c.pattern,c.caseId)
  }
  const raw=execFileSync(process.execPath,['--permission','--allow-fs-read='+here,
    '--allow-fs-read='+root,join(here,'adapters.mjs'),root],
    {cwd:root,env:{},input:JSON.stringify(cases),timeout:30000})
  const result=JSON.parse(raw)
  assert.equal(result.fixtureHash,pin)
  assert.equal(result.attempts,0)
  assert.deepEqual(result.observations.map(x=>[x.caseId,x.editor]),
    cases.flatMap(c=>['revise','stageChanges'].map(e=>[c.caseId,e])))
  assert.equal(result.checks.length,6)
  const modules=['review-ai','application-chat','claim-review']
  const sources=Object.fromEntries(modules.map(m=>[m,sha(readFileSync(join(root,m+'.mjs')))]))
  const failed=result.observations.filter(x=>x.failure)
  const failedChats=result.checks.filter(x=>!x.pass)
  return {...result,sources,failed,failedChats,pass:!failed.length&&!failedChats.length}
}

export function compare(baseline,candidate){
  assert.equal(baseline.fixtureHash,candidate.fixtureHash)
  assert.equal(baseline.observations.length,candidate.observations.length)
  return candidate.observations.flatMap((next,i)=>{
    const prev=baseline.observations[i]
    assert.equal(prev.caseId,next.caseId)
    assert.equal(prev.editor,next.editor)
    if(prev.failure===next.failure && prev.observed===next.observed)return []
    return [{caseId:next.caseId,editor:next.editor,from:prev.failure||'pass',to:next.failure||'pass'}]
  })
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const roots=process.argv.slice(2)
  if(roots.length>2)throw Error('Usage: node eval/materials/compare.mjs [baseline] [candidate]')
  const candidate=evaluate(roots.at(-1))
  const baseline=roots.length===2?evaluate(roots[0]):undefined
  const changes=baseline?compare(baseline,candidate):[]
  const report={node:process.version,baseline,candidate,changes}
  console.log(JSON.stringify(report,null,2))
  console.error('# Materials evaluation\n')
  for(const [label,r] of Object.entries({baseline,candidate})){
    if(!r)continue
    console.error('## '+label+' · checker '+r.sources['claim-review'].slice(0,12))
    console.error((r.observations.length-r.failed.length)+'/'+r.observations.length+' decisions, '+(6-r.failedChats.length)+'/6 chat scenarios passed.')
    for(const f of r.failed){
      const c=cases.find(x=>x.caseId===f.caseId)
      console.error('-',f.caseId,f.editor,f.failure,c.before,'→',c.after)
    }
    for(const f of r.failedChats)console.error('- Failed chat scenario',f.scenario)
  }
  if(!candidate.pass)process.exitCode=1
}

import assert from 'node:assert/strict'
import {cases} from '../cases.mjs'
import {expected} from '../expectations.mjs'
import {audit} from '../metrics.mjs'
import {replay,sources,tracks} from '../adapters.mjs'
import {withCalculator} from '../calculator.mjs'
import {finalists} from '../plan.mjs'
import {measure,summarize} from './measures.mjs'

function sameAcrossSources(slate,config,adapter) {
  const [link,...others]=sources.map(source=>adapter(slate,config,source))
  for (const other of others) assert.deepEqual(other,link,'Intake drift')
  return link
}

function validate(slate,result,t) {
  const {ranked,held}=result.calculated[t]
  const all=[...ranked,...held]
  assert.deepEqual(all.map(r=>r.id).sort(),slate.jobs.map(j=>j.id).sort())
  for (const job of slate.jobs) {
    const assessment=result.rows.find(r=>r.id===job.id)
    const hold=held.find(r=>r.id===job.id)
    if (job.gate!=='clear') {
      const type={stale:'stale',unassessed:'pending'}[job.gate]??'held'
      assert.equal(hold?.reason,type,'Unexpected clearance or hold type')
    } else if (assessment.ratings.includes(null)) {
      assert.equal(hold?.reason,'pending')
      assert.ok(hold.unknown.length>0)
    } else assert.equal(hold,undefined)
    if (hold) assert.ok(!['score','hundredths','rank'].some(key=>Object.hasOwn(hold,key)))
  }
}

function counts(records) {
  const eligible=records.filter(r=>r.gate==='clear')
  const thresholds={}
  for (const cutoff of [60,70,80]) {
    thresholds[cutoff]=eligible.filter(r=>r.coverage>=cutoff).length
  }
  return {roles:records.length,externalExclusions:records.length-eligible.length,
    eligible:eligible.length,pending:eligible.filter(r=>r.pending).length,
    complete:eligible.filter(r=>!r.pending).length,coverageAtLeast:thresholds}
}

export function frozenReplay(split,rankTrack,historical) {
  const current=withCalculator(rankTrack)
  const results={A:[],B:[]}
  const checks={quick:[],context:[]}
  for (const slate of cases(split)) {
    const {id,jobs}=slate
    const matcher=sameAcrossSources(slate,'link',replay)
    const old=sameAcrossSources(slate,'context',historical)
    const output=finalists.map(config=>{
      const response=sameAcrossSources(slate,config,current)
      checks[config].push(audit(id,response))
      return response
    })
    const [strict,other]=output
    const eligible=jobs.filter(j=>j.gate==='clear').map(j=>j.id)
    for (const t of tracks) {
      assert.deepEqual(strict.calculated[t],other.calculated[t])
      validate(slate,strict,t)
      const ref=expected[id][t]
      assert.deepEqual([...ref].sort(),[...eligible].sort())
      const gated=matcher[t].filter(id=>eligible.includes(id))
      const {ranked,held}=strict.calculated[t]
      const records=jobs.map(({id,gate})=>{
        const hold=held.find(r=>r.id===id)
        return {id,gate,coverage:hold ? hold.coverage : 100,pending:hold?.reason==='pending'}
      })
      // Tie credit uses exact hundredths for the calculator, not rounded display.
      const measureRank=({ranked})=>measure(ref,ranked.map(r=>r.id),
        ranked.map(({id,hundredths})=>({id,score:hundredths})))
      results[t].push({id,records,raw:measure(ref,matcher[t],matcher.rows),
        matchedEligibility:measure(ref,gated,matcher.rows),
        historical:measureRank(old.calculated[t]),completeOnly:measureRank({ranked})})
    }
  }
  const report={}
  for (const t of tracks) {
    const records=results[t].flatMap(r=>r.records)
    const unique=new Map(records.map(r=>[r.id,r]))
    report[t]={appearances:counts(records),unique:counts([...unique.values()])}
    for (const key of ['raw','matchedEligibility','historical','completeOnly']) {
      report[t][key]=summarize(results[t].map(r=>r[key]))
    }
  }
  const errors=Object.fromEntries(finalists.map(name=>{
    const sum=field=>checks[name].reduce((n,item)=>n+item[field],0)
    return [name,{unsupported:sum('unsupported'),missed:sum('missed'),heldRanked:sum('heldRanked'),
      flags:sum('flagged'),checksPerIntakeArm:checks[name].length*(sources.length-1)}]
  }))
  return {report,errors}
}

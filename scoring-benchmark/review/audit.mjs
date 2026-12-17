import assert from 'node:assert/strict'
import {cases} from '../cases.mjs'
import {withCalculator} from '../calculator.mjs'
import {frozenInputs} from '../complete/diagnostic.mjs'
import {factors} from './postings.mjs'

// Use the calculator's own point contributions for every previously
// observed first-choice discrepancy. No new weight vector or rescore policy.
export function audit(api) {
  const replay=withCalculator(api.rankTrack)
  const jobs=new Map()
  const coverage={A:0,B:0}
  for (const slate of cases('heldout')) {
    const result=replay(slate,'context')
    for (const t of ['A','B']) if (result[t].length>=2) coverage[t]++
    for (const row of result.calculated.A.held) {
      if (!row.unknown) continue
      if (jobs.has(row.id)) assert.deepEqual(jobs.get(row.id),row.unknown)
      jobs.set(row.id,row.unknown)
    }
  }
  const missing=Object.fromEntries(factors.map(k=>[k,[...jobs.values()].filter(keys=>keys.includes(k)).length]))
  const reversals={A:[],B:[]},distinct={}
  for (const t of ['A','B']) {
    const winners=new Set()
    for (const slate of frozenInputs().slates) {
      const rows=slate.roles.map(([title,...values],index)=>{
        const ratings=Object.fromEntries(factors.map((key,i)=>[key,{rating:values[i],reason:'Mock',sources:[slate.id]}]))
        return {title,index:index+1,...api.scoreTracks(ratings)[t]}
      })
      const ref=rows[Number(slate[t][0])-1]
      const winner=rows.sort((a,b)=>b.hundredths-a.hundredths || a.index-b.index)[0]
      winners.add(slate.id+'-'+winner.index)
      if (winner.index===ref.index) continue
      const delta=Object.fromEntries(factors.map(k=>[k,
        Math.round(100*(winner.points[k]-ref.points[k]))/100]))
      const margin=(winner.hundredths-ref.hundredths)/100
      assert.equal(Math.round(Object.values(delta).reduce((sum,n)=>n+sum,0)*100),winner.hundredths-ref.hundredths)
      reversals[t].push({slate:slate.id,chosen:winner.title,reference:ref.title,margin,delta})
    }
    distinct[t]=winners.size
  }
  return {original:{coverage,eligible:jobs.size,missing},completeVectors:{distinct,reversals}}
}

import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {tracks} from '../adapters.mjs'
import {measure,summarize} from './measures.mjs'
import {sha256} from './pinned.mjs'

const file=name=>readFileSync(new URL(name,import.meta.url))
const factors=['qualification_fit','interview_likelihood','time_to_income','compensation',
  'career_alignment','location_flexibility','differentiation','networking']
const current={evidence:'mock-vector',preferences:'synthetic-v1',rubric:'complete-v1',evaluator:'scoring-chat'}
const eligibility={identity:'unique',history:'clear',opening:'open',pipeline:'active',
  posting:'full',profile:'available',requirements:'clear'}

export function frozenInputs() {
  const manifest=['diagnostic.json','protocol.md'].map(name=>sha256(file(name))+'  '+name+'\n').join('')
  assert.equal(manifest,file('freeze.sha256').toString(),'Changed study inputs')
  assert.equal(sha256(file('diagnostic.json')),'6f79ae9e96e1ee1b73b2cc6e4e31f3d709199f0426a5d2bd9fa56b54e3127605')
  const slates=JSON.parse(file('diagnostic.json'))
  assert.equal(slates.length,12)
  assert.equal(new Set(slates.map(s=>s.id)).size,12)
  return {slates,manifest:sha256(manifest)}
}

// A title and an ordinal vector are a test stimulus, never applicant evidence.
// Neither reference order is supplied to the calculator.
function mockRows({id:group,roles}) {
  assert.equal(roles.length,5)
  return roles.map(([title,...values],index)=>{
    assert.equal(values.length,factors.length)
    const id=group+'-'+(index+1),posting='mock-'+id
    const ratings=Object.fromEntries(factors.map((key,i)=>[key,{
      rating:values[i],reason:'Synthetic '+key+' input for '+title,sources:[posting]
    }]))
    return {id,posting,eligibility,assessment:{id,posting,...current,factors:ratings}}
  })
}

export function diagnostic(slates,rankTrack) {
  const byTrack={}
  let omissions=0
  for (const t of tracks) {
    const records=[]
    const disagreements=[]
    for (const slate of slates) {
      const rows=mockRows(slate)
      assert.equal([...slate[t]].sort().join(''),'12345')
      const reference=[...slate[t]].map(i=>slate.id+'-'+i)
      const {ranked,held}=rankTrack(rows,t,current)
      assert.equal(held.length,0)
      assert.deepEqual(rankTrack([...rows].reverse(),t,current).ranked,ranked)
      const ids=ranked.map(r=>r.id)
      assert.deepEqual([...ids].sort(),rows.map(r=>r.id))
      if (ids[0]!==reference[0]) disagreements.push({slate:slate.id,expected:reference[0],actual:ids[0]})
      records.push(measure(reference,ids,ranked.map(({id,hundredths})=>({id,score:hundredths}))))
      for (const row of rows) {
        for (const key of factors) {
          const partial=structuredClone(row)
          partial.assessment.factors[key]=null
          const result=rankTrack([partial],t,current)
          assert.equal(result.ranked.length,0)
          assert.equal(result.held.length,1)
          assert.equal(result.held[0].reason,'pending')
          assert.deepEqual(result.held[0].unknown,[key])
          assert.ok(!['score','hundredths','rank'].some(k=>Object.hasOwn(result.held[0],k)))
          omissions++
        }
      }
    }
    byTrack[t]={...summarize(records),disagreements}
  }
  return {byTrack,omissions}
}

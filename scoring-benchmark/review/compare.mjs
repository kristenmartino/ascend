import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {linkFit} from '../../link-fit.mjs'
import {rank} from '../../ranking.mjs'
import {tracks,sources} from '../adapters.mjs'
import {measure,summarize} from '../complete/measures.mjs'
import {sha256} from '../complete/pinned.mjs'
import {current,factors,posting} from './postings.mjs'

const file=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const criteria={skills:'SQL, dashboard ownership',titles:'Payments analytics, Analytics engineering',
  locations:'US remote',minSalary:'80000',years:''}

export function verify() {
  const manifest=['inputs.mjs','protocol.md','slates.txt','judgments.txt','postings.mjs']
    .map(name=>sha256(file(name))+'  '+name+'\n').join('')
  assert.equal(manifest,file('freeze.sha256'))
  assert.equal(sha256(file('ratings.json')),'e8eb49f8d7ac26e57fb7db6aa5cd69a38fe1db0b52814643a182b1be2f3996dd')
  return sha256(manifest)
}

export function judgments(slates) {
  const lines=file('judgments.txt').trim().split('\n')
  assert.equal(lines.length,slates.length)
  return slates.map(({id,jobs},i)=>{
    const [number,a,b,p,c,d]=lines[i].split(' ')
    assert.equal('F'+number,id)
    for (const digits of [a,b,p,c,d]) assert.equal([...digits].sort().join(''),'12345')
    const decode=(order,permutation='12345')=>[...order].map(k=>jobs[permutation[k-1]-1].id)
    return {scoring:{A:decode(a),B:decode(b)},materials:{A:decode(c,p),B:decode(d,p)}}
  })
}

export function validateReview(data,{study,slates}) {
  // Only study ID, exact fictional permutations and nonnegative elapsed times.
  const fail=()=>{throw Error('Invalid, incomplete or unlocked review')}
  const exact=(value,keys)=>value && Object.keys(value).length===keys.length &&
    keys.every(k=>Object.hasOwn(value,k))
  if (!exact(data,['study','locked','decisions']) || data.study!==study || data.locked!==true ||
      !Array.isArray(data.decisions) || data.decisions.length!==slates.length*2) fail()
  return slates.map(({id,jobs})=>Object.fromEntries(tracks.map(t=>{
    const row=data.decisions.find(r=>r?.id===id && r.track===t)
    if (!exact(row,['id','track','order','ms']) || !Number.isSafeInteger(row.ms) || row.ms<0 || row.ms>315360000000 ||
        !Array.isArray(row.order) || row.order.length!==jobs.length ||
        !jobs.every(job=>row.order.includes(job.id))) fail()
    return [t,row.order]
  })))
}

function link(jobs) {
  const variants=sources.map(source=>jobs.map(job=>{
    const fit=linkFit(posting(job,source),criteria)
    return {id:job.id,score:rank(fit.ratings).score}
  }).sort((a,b)=>b.score-a.score))
  for (const other of variants.slice(1)) assert.deepEqual(other,variants[0])
  return variants[0]
}

const eligibility={identity:'unique',history:'clear',opening:'open',pipeline:'active',
  posting:'full',profile:'available',requirements:'clear'}

function row(job,ratings) {
  const version='posting-'+sha256(posting(job).description).slice(0,16)
  const vector=ratings[job.id]
  assert.equal(vector.length,factors.length)
  const values=Object.fromEntries(factors.map((key,i)=>[key,{
    rating:vector[i],reason:'Archived synthetic assessment',sources:[job.id+'-'+key]
  }]))
  return {id:job.id,posting:version,eligibility,assessment:{id:job.id,posting:version,...current,factors:values}}
}

// Restrict explanations to agreed first choices. Keep every slate in
// the headline metrics, including disagreements between the two chats.
function explain(rows,actual,preferred,t,scoreTracks) {
  const lookup=id=>scoreTracks(rows.find(r=>r.id===id).assessment.factors)[t]
  const a=lookup(actual), b=lookup(preferred)
  const delta=Object.fromEntries(factors.map(k=>[k,Math.round((a.points[k]-b.points[k])*100)/100]))
  const margin=(a.hundredths-b.hundredths)/100
  assert.equal(Math.round(Object.values(delta).reduce((sum,v)=>sum+v,0)*100),a.hundredths-b.hundredths)
  return {actual,preferred,margin,delta}
}

export function results(slates,{rankTrack,scoreTracks},human) {
  const references=judgments(slates)
  const ratings=JSON.parse(file('ratings.json'))
  const byTrack={}
  for (const t of tracks) {
    const commonMisses=[]
    const systems={link:[],complete:[],scoring:[],materials:[]}
    if (human) systems.review=[]
    for (const [i,{jobs}] of slates.entries()) {
      const rows=jobs.map(job=>row(job,ratings))
      const {ranked,held}=rankTrack(rows,t,current)
      assert.equal(held.length,0)
      assert.deepEqual(ranked,rankTrack([...rows].reverse(),t,current).ranked)
      assert.deepEqual(ranked.map(r=>r.id).sort(),jobs.map(j=>j.id).sort())
      const preferred=references[i].scoring[t][0]
      if (preferred===references[i].materials[t][0] && ranked[0].id!==preferred)
        commonMisses.push(explain(rows,ranked[0].id,preferred,t,scoreTracks))
      systems.complete.push(ranked.map(({id,hundredths})=>({id,score:hundredths})))
      systems.link.push(link(jobs))
      for (const name of ['scoring','materials']) systems[name].push(references[i][name][t].map(id=>({id})))
      if (human) systems.review.push(human[i][t].map(id=>({id})))
      for (const item of rows) {
        for (const key of ['compensation','networking','differentiation','interview_likelihood']) {
          const modified=structuredClone(item)
          modified.assessment.factors[key]=null
          const partial=rankTrack([modified],t,current)
          assert.equal(partial.ranked.length,0)
          assert.equal(partial.held[0].reason,'pending')
          assert.deepEqual(partial.held[0].unknown,[key])
          assert.ok(!['score','rank','hundredths'].some(k=>Object.hasOwn(partial.held[0],k)))
        }
      }
    }
    const compare=(ref,subject)=>summarize(systems[subject].map((rows,i)=>
      measure(systems[ref][i].map(r=>r.id),rows.map(r=>r.id),rows)))
    const report={commonMisses,betweenChats:compare('scoring','materials')}
    for (const subject of ['link','complete']) {
      const rows=systems[subject]
      report[subject]={distinctWinners:new Set(rows.map(r=>r[0].id)).size,
        tiedFirst:rows.filter(r=>r[0].score===r[1].score).length,covered:rows.filter(r=>r.length>=2).length,
        scoring:compare('scoring',subject),materials:compare('materials',subject)}
      if (human) report[subject].review=compare('review',subject)
    }
    byTrack[t]=report
  }
  return byTrack
}

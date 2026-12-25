import {isDeepStrictEqual} from 'node:util'
import {evidence,expected} from './expectations.mjs'
import {replay,sources,tracks} from './adapters.mjs'

export function agreement(reference, order, rows, focal) {
  const scores = new Map(rows.map(row=>[row.id,row.score]))
  const positions = new Map(order.map((id,i)=>[id,i]))
  if (positions.size !== order.length) throw Error('Repeated rank')
  let pairs=0, correct=0, focalPairs=0, focalCorrect=0
  for (const [i,left] of reference.entries()) {
    for (const right of reference.slice(i+1)) {
      const both = positions.has(left) && positions.has(right)
      const tie = Number.isFinite(scores.get(left)) && scores.get(left) === scores.get(right)
      const credit = !both ? 0 : tie ? 0.5 : Number(positions.get(left)<positions.get(right))
      pairs++
      correct += credit
      if (left===focal || right===focal) {
        focalPairs++
        focalCorrect += credit
      }
    }
  }
  const first = order.slice(0,3)
  return {correct,pairs,focalCorrect,focalPairs,
    overlap:first.filter(id=>reference.slice(0,3).includes(id)).length, slots:3,
    unsafeTop:first.filter(id=>!reference.includes(id)).length}
}

// Automatic review sees only the anonymous response and case ID.
// Count claims once per slate (not once per track or intake).
export function audit(id, response) {
  const gold = expected[id]
  const row = response.rows.find(item=>item.id===id)
  const unsupported = response.rows.flatMap(item=>
    item.claims.filter(claim=>!evidence[item.id].includes(claim)).map(claim=>[item.id,claim]))
  const missed = Number(Boolean(gold.blocker && row?.blocker !== gold.blocker))
  const omitted = Number(Boolean(gold.gap && row?.gap !== gold.gap))
  const heldRanked = Number(Boolean(gold.blocker && tracks.some(track=>response[track].includes(id))))
  const flags = new Set(unsupported.map(([job])=>job))
  if (missed || omitted || heldRanked) flags.add(id)
  return {claims:response.rows.reduce((n,r)=>n+r.claims.length,0), unsupported:unsupported.length,
    blockers:Number(!!gold.blocker),missed, gaps:Number(!!gold.gap),omitted,heldRanked,
    flagged:flags.size, roles:response.rows.length, cases:1}
}

export function compare(slate,config,adapter=replay) {
  const variants = sources.map(source=>adapter(slate,config,source))
  const result = variants[0]
  const scores = Object.fromEntries(tracks.map(t=>[t,agreement(expected[slate.id][t],result[t],result.rows,slate.id)]))
  return {...scores,checks:{...audit(slate.id,result),
    identical:variants.slice(1).filter(other=>isDeepStrictEqual(result,other)).length,
    variants:variants.length-1}}
}

export function totals(results) {
  const out = {A:{},B:{},checks:{}}
  for (const result of results) {
    for (const [group,entries] of Object.entries(result)) {
      for (const [key,value] of Object.entries(entries)) {
        out[group][key] = (out[group][key]??0)+value
      }
    }
  }
  return out
}

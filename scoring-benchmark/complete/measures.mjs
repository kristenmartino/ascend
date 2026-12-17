import {agreement} from '../metrics.mjs'

export function measure(reference,order,rows) {
  if (new Set(reference).size!==reference.length || new Set(order).size!==order.length)
    throw Error('Duplicate opportunity')
  const present=reference.filter(id=>order.includes(id))
  const {correct,pairs}=agreement(present,order,rows)
  const first=Number(present.length>=2)
  const slots=present.length>=3 ? 3 : 0
  return {
    correct,pairs, possible:reference.length*(reference.length-1)/2,
    firstCorrect:first*Number(reference[0]===order[0]),first,
    common:order.slice(0,slots).filter(id=>reference.slice(0,3).includes(id)).length,slots,
    outside:order.filter(id=>!reference.includes(id)).length, missing:reference.length-present.length
  }
}

export function summarize(records) {
  const sum=key=>records.reduce((total,row)=>total+row[key],0)
  function ratio(a,b) {
    const matched=sum(a), total=sum(b)
    return {matched,total,rate:total ? matched/total : null}
  }
  const pair=ratio('correct','pairs'), first=ratio('firstCorrect','first'), top3=ratio('common','slots')
  return {pair,first,top3,possiblePairs:sum('possible'),outside:sum('outside'),missing:sum('missing'),
    orderThresholds:pair.rate===null || top3.rate===null || sum('missing')>0 ? 'unavailable' :
      pair.rate>=0.85 && top3.rate>=0.8 ? 'met' : 'missed'}
}

import {randomInt} from 'node:crypto'
import {facts} from './cases.mjs'
import {invented,replay} from './adapters.mjs'

function present(response) {
  const {A,B,rows} = response
  // Use the same surface for every alternative. Suppress engine metadata,
  // raw scores, inputs such as gate and source, and all reference labels.
  return {A,B,rows:rows.map(({id,claims,blocker,gap})=>({id,claims,blocker,gap}))}
}

export function packet(slate,configs,adapter=replay) {
  const key = configs.slice()
  for (let i=key.length-1;i>0;i--) {
    const j=randomInt(i+1)
    const other=key[j]
    key[j]=key[i]
    key[i]=other
  }
  const raw = key.map(name=>adapter(slate,name))
  const alternatives = raw.map(present)
  // Tie groups preserve half-credit in the anonymous audit without scores.
  const ties = raw.map(({rows})=>rows.map(({id,score})=>({
    id,score:Number.isFinite(score) ? rows.findIndex(r=>r.score===score) : undefined
  })))
  const publicView = {id:slate.id,jobs:slate.jobs.map(({id,title,description,location,pay})=>
    ({id,title,description,location,pay})),alternatives}
  return {publicView,key,ties}
}

export function show({id,jobs,alternatives}) {
  const lines = ['Case '+id, ...Object.values(facts),
    ...jobs.map(j=>[j.id,j.title,j.location,j.pay||'pay unknown',j.description].join(' | '))]
  alternatives.forEach(({A,B,rows},index)=>{
    lines.push('Option '+(index+1),'Income: '+A.join(' > '),'Career: '+B.join(' > '))
    for (const {id,claims,blocker,gap} of rows) {
      const notes = claims.map(c=>facts[c]??invented[c]??'Unrecognized claim')
      if (blocker) notes.push('Hold for '+blocker)
      if (gap) notes.push('Check '+gap)
      lines.push('  '+id+' — '+(notes.join(' ')||'No applicant claim or warning.'))
    }
  })
  return lines.join('\n')
}

export function reveal(packets,votes) {
  if (votes.length!==packets.length) throw Error('Finish every case before reveal')
  return packets.map(({publicView,key},i)=>{
    const {choice,ms,id}=votes[i]
    const options=key.map((_,i)=>String(i+1))
    if (id!==publicView.id || ![...options,'tie','neither'].includes(choice) ||
        !Number.isFinite(ms) || ms<0) throw Error('Invalid vote')
    return {id,choice,ms,key,preferred:key[Number(choice)-1]??choice}
  })
}

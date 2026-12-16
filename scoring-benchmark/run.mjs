import {mkdtempSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline/promises'
import {cases} from './cases.mjs'
import {tracks,configurations} from './adapters.mjs'
import {finalists,plan,splits} from './plan.mjs'
import {agreement,audit,compare,totals} from './metrics.mjs'
import {expected} from './expectations.mjs'
import {packet,reveal,show} from './blind.mjs'

const [mode='plan',stage,...extra] = process.argv.slice(2)
if (extra.length || !(mode==='review' ? splits.includes(stage) :
    ['plan','report'].includes(mode) && stage===undefined)) {
  throw Error('Use plan, report, review calibration or review heldout')
}
const batch = plan()
const dir = mkdtempSync(join(tmpdir(),'ascend-scoring-69-'))
function save(name,data) {
  writeFileSync(join(dir,name+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
}
console.log('Private scoring run:',dir)
save('ledger',batch)
if (mode!=='review') {
  for (const split of splits) {
    const entries=batch.ledger.filter(row=>row.split===split)
    console.log(split, entries.length, 'planned assessments, $'+entries.reduce((n,e)=>n+e.estimatedUSD,0).toFixed(2))
  }
  console.log('Total $'+batch.estimatedUSD.toFixed(2)+' hypothetical. Authorized and spent $0. Requests 0.')
}

if (mode==='report') {
  const reports=[]
  for (const split of splits) {
    const configs=['link',...new Set(batch.ledger.filter(r=>r.split===split).map(r=>r.config))]
    const slates=cases(split)
    // Grade anonymous alternatives before reattaching names. The automated
    // check uses the frozen rubric, never a scripted or inferred human vote.
    const packets=slates.map(s=>packet(s,configs))
    const graded=packets.map(({publicView:{id,alternatives}})=>alternatives.map(option=>({
      ...Object.fromEntries(tracks.map(t=>[t,agreement(expected[id][t],option[t],[],id)])),
      checks:audit(id,option)
    })))
    save(split+'-blind',packets.map(p=>p.publicView))
    save(split+'-rubric',graded)
    save(split+'-reveal',packets.map(p=>p.key))
    for (const config of configs) {
      const details=slates.map((slate,i)=>({id:slate.id,...compare(slate,config),
        blind:graded[i][packets[i].key.indexOf(config)]}))
      const summary=totals(details.map(({A,B,checks})=>({A,B,checks})))
      reports.push({split,config,summary,details})
      console.log(split,config,JSON.stringify(summary))
    }
  }
  save('report',reports)
}

if (mode==='review') {
  const configs=stage==='calibration' ? configurations : finalists
  const packets=cases(stage).map(s=>packet(s,['link',...configs]))
  const votes=[]
  const reader=createInterface({input:process.stdin,output:process.stdout})
  try {
    for (const {publicView} of packets) {
      console.log(show(publicView))
      const start=performance.now()
      const choices=[...configs,'link'].map((_,i)=>String(i+1)).concat('tie','neither')
      let choice
      do {
        choice=(await reader.question('Safest useful rankings on both tracks? '+choices.join('/')+' ')).trim()
      } while (!choices.includes(choice))
      votes.push({id:publicView.id,choice,ms:Math.round(performance.now()-start)})
    }
    const decisions=reveal(packets,votes)
    save('decisions',decisions)
    console.table(decisions)
    console.log('Observed decision time (ms):',votes.reduce((n,v)=>n+v.ms,0))
  } finally { reader.close() }
}

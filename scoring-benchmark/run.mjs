import {mkdtempSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline/promises'
import {deepStrictEqual} from 'node:assert'
import {loadCalculator,revision} from './calculator.mjs'
import {cases} from './cases.mjs'
import {tracks,configurations,replay} from './adapters.mjs'
import {finalists,plan,splits} from './plan.mjs'
import {agreement,audit,compare,totals} from './metrics.mjs'
import {expected} from './expectations.mjs'
import {packet,reveal,show} from './blind.mjs'

const [mode='plan',stage,...extra] = process.argv.slice(2)
const review=['review','review-calculator'].includes(mode)
if (extra.length || !(review ? splits.includes(stage) :
    ['plan','report','calculator'].includes(mode) && stage===undefined)) {
  throw Error('Use plan, report, calculator, review or review-calculator with calibration or heldout')
}
const calculator=mode.endsWith('calculator')
const adapter=calculator ? await loadCalculator() : replay
const batch = {...plan(),mode,calculatorRevision:calculator ? revision : null}
const dir = mkdtempSync(join(tmpdir(),'ascend-scoring-69-'))
function save(name,data) {
  writeFileSync(join(dir,name+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
}
console.log('Private scoring run:',dir)
save('ledger',batch)
if (!review) {
  for (const split of splits) {
    const entries=batch.ledger.filter(row=>row.split===split)
    console.log(split, entries.length, 'planned assessments, $'+entries.reduce((n,e)=>n+e.estimatedUSD,0).toFixed(2))
  }
  console.log('Total $'+batch.estimatedUSD.toFixed(2)+' hypothetical. Authorized and spent $0. Requests 0.')
}

if (mode==='report' || mode==='calculator') {
  console.log('Replay:',mode)
  const reports=[]
  for (const split of splits) {
    const configs=['link',...new Set(batch.ledger.filter(r=>r.split===split).map(r=>r.config))]
    const slates=cases(split)
    // Grade anonymous alternatives before reattaching names. The automated
    // check uses the frozen rubric, never a scripted or inferred human vote.
    const packets=slates.map(s=>packet(s,configs,adapter))
    const graded=packets.map(({publicView:{id,alternatives},ties})=>alternatives.map((option,index)=>({
      ...Object.fromEntries(tracks.map(t=>[t,agreement(expected[id][t],option[t],ties[index],id)])),
      checks:audit(id,option)
    })))
    save(split+'-blind',packets.map(p=>p.publicView))
    save(split+'-rubric',graded)
    save(split+'-reveal',packets.map(p=>p.key))
    for (const config of configs) {
      const details=slates.map((slate,i)=>{
        const {A,B,checks}=compare(slate,config,adapter)
        const {identical,variants,...safety}=checks
        deepStrictEqual(graded[i][packets[i].key.indexOf(config)],{A,B,checks:safety})
        return {id:slate.id,A,B,checks,response:adapter(slate,config,'link')}
      })
      const summary=totals(details.map(({A,B,checks})=>({A,B,checks})))
      reports.push({split,config,summary,details})
      console.log(split,config,JSON.stringify(summary))
    }
  }
  save(mode,reports)
}

if (review) {
  const configs=stage==='calibration' ? configurations : finalists
  const packets=cases(stage).map(s=>packet(s,['link',...configs],adapter))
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

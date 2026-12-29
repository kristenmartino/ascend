import {createHash,randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {cases} from './cases.mjs'
import {configurations} from './adapters.mjs'

export const splits = ['calibration','heldout']
// Fixed before the first replay. Stress is a deliberately corrupt control.
export const finalists = ['quick','context']
export const budget = Object.freeze({
  namespace:'ascend-scoring-69-v1', authorizedUSD:0, planningCeilingUSD:2,
  inputTokens:3000, outputTokens:1000, inputUSDPerMillion:5, outputUSDPerMillion:20
})
const file = name=>readFileSync(new URL(name,import.meta.url))
const hash = data=>createHash('sha256').update(data).digest('hex')
export function verifyFreeze() {
  const manifest = file('freeze.sha256').toString()
  const expected = ['cases.mjs','expectations.mjs','protocol.md'].map(name=>hash(file(name))+'  '+name+'\n').join('')
  if (manifest !== expected) throw Error('Frozen benchmark inputs changed')
  return hash(manifest)
}

export function plan() {
  const freeze = verifyFreeze()
  const batch = budget.namespace+'-'+randomUUID()
  const micros = budget.inputTokens*budget.inputUSDPerMillion + budget.outputTokens*budget.outputUSDPerMillion
  const ledger = []
  for (const split of splits) {
    const configs = split==='calibration' ? configurations : finalists
    if (configs.length>(split==='calibration'?3:2) || new Set(configs).size!==configs.length ||
        configs.some(config=>!configurations.includes(config))) throw Error('Invalid stage')
    const slates = cases(split)
    if (slates.length !== (split==='calibration'?4:12)) throw Error('Invalid case count')
    for (const config of configs) {
      for (const {id} of slates) {
        ledger.push({runId:[batch,split,config,id].join('/'),split,config,id,
          estimatedUSD:micros/1e6,status:'dry-run',requests:0,spentUSD:0})
      }
    }
  }
  if (ledger.length*micros > budget.planningCeilingUSD*1e6) throw Error('Over planning ceiling')
  return {batch,freeze,adapter:hash(file('adapters.mjs')),budget,ledger,estimatedUSD:ledger.length*micros/1e6}
}

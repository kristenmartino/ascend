import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {splits,verifyFreeze} from '../plan.mjs'
import {loadCalculator,revision as historicalRevision} from '../calculator.mjs'
import {calculator,revision} from './pinned.mjs'
import {frozenInputs,diagnostic} from './diagnostic.mjs'
import {frozenReplay} from './replay.mjs'
import {evidenceControls} from './evidence.mjs'
import {profileCheck} from './bridge.mjs'

const [mode='report',...extra]=process.argv.slice(2)
if (extra.length || !['report','fx3'].includes(mode)) throw Error('Expected report or fx3 only')
const {slates,manifest}=frozenInputs()
const ledger={runId:'ascend-scoring-69-complete-'+randomUUID(),mode,revision,historicalRevision,
  original:verifyFreeze(),manifest,authorizedUSD:0,requests:0,spentUSD:0}
const {rankTrack}=await calculator()
const report={ledger}
if (mode==='fx3') {
  report.profile=profileCheck(readFileSync(0),rankTrack)
} else {
  const historical=await loadCalculator()
  for (const split of splits) report[split]=frozenReplay(split,rankTrack,historical)
  report.scope=evidenceControls(rankTrack)
  report.diagnostic=diagnostic(slates,rankTrack)
}
console.log(JSON.stringify(report,null,2))

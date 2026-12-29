import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {inputs,packet} from './inputs.mjs'
import {fromEvidence,loadProfile} from './postings.mjs'
import {results,verify,validateReview} from './compare.mjs'
import {calculator,revision} from '../complete/pinned.mjs'
import {verifyFreeze} from '../plan.mjs'
import {audit} from './audit.mjs'

const [mode='report',...extra]=process.argv.slice(2)
if (extra.length || !['packet','rebuild','report','compare'].includes(mode))
  throw Error('Use packet, rebuild, report or compare')
const study=inputs()
const manifest=verify()
if (mode==='packet') console.log(JSON.stringify(packet()))
else if (mode==='rebuild') {
  const profile=await loadProfile(readFileSync(0))
  const rebuilt=fromEvidence(study.slates,profile)
  assert.deepEqual(rebuilt,JSON.parse(readFileSync(new URL('ratings.json',import.meta.url),'utf8')))
  console.log('60 vectors reproduced across three converters. 240 single-factor evidence omissions verified.')
} else {
  const decision=mode==='compare' ? JSON.parse(readFileSync(0,'utf8')) : null
  const review=mode==='compare' ? validateReview(decision,study) : undefined
  const api=await calculator()
  const ledger={runId:'scoring-69-review-'+randomUUID(),mode,study:study.study,revision,
    manifest,original:verifyFreeze(),authorizedUSD:0,spentUSD:0,requests:0}
  const report={ledger,prior:audit(api),fresh:results(study.slates,api,review)}
  if (review) report.recordedMs=decision.decisions.reduce((sum,r)=>sum+r.ms,0)
  console.log(JSON.stringify(report,null,2))
}

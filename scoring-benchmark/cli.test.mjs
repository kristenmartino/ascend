import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {readFileSync} from 'node:fs'

const cli=fileURLToPath(new URL('run.mjs',import.meta.url))
test('no dispatch, credentials, outside profiles or extra inputs accepted',()=>{
  for (const args of [['send'],['plan','input.json'],['review','pilot'],['report','--live']]) {
    const result=spawnSync(process.execPath,[cli,...args],{encoding:'utf8'})
    assert.notEqual(result.status,0)
    assert.match(result.stderr,/Use plan/)
    assert.equal(result.stdout,'')
  }
})

test('full anonymous rubric round trip produces a separate zero-spend ledger and replay',()=>{
  const log=execFileSync(process.execPath,[cli,'report'],{encoding:'utf8'})
  const dir=log.split('\n')[0].replace('Private scoring run: ','')
  const read=name=>JSON.parse(readFileSync(join(dir,name+'.json')))
  assert.equal(read('ledger').budget.authorizedUSD,0)
  assert.equal(read('ledger').ledger.length,36)
  assert.equal(read('heldout-blind').length,12)
  assert.equal(read('heldout-rubric').length,12)
  assert.ok(read('heldout-reveal').every(row=>row.length===3 && !row.includes('stress')))
  const reports=read('report')
  assert.equal(reports.length,7)
  for (const {summary,split} of reports) {
    assert.equal(summary.A.pairs,split==='calibration'?32:92)
    assert.equal(summary.B.slots,split==='calibration'?12:36)
    assert.equal(summary.checks.identical,summary.checks.variants)
  }
})

import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'

test('Supabase safeupdate requires a row predicate on every spending mutation',()=>{
  const sql=readFileSync(new URL('./budget.sql',import.meta.url),'utf8')
  const writes=sql.match(/\bupdate\s+ascend_ai\.\w+\b[^;]*;/gi)
  const pool=writes.filter(q=>/ascend_ai\.pool\b/i.test(q))
  assert.equal(pool.length,3)
  for(const stmt of pool)assert.match(stmt,/\bwhere\s+singleton\s+is\s+true\s*;/i)
  for(const stmt of writes)assert.match(stmt,/\bwhere\b/i)
  assert.doesNotMatch(sql,/\bsafeupdate\s*\./i)
})

import {summary,cost} from './spending.mjs'
test('fresh and existing ledgers remove the dollar ceiling and keep the per-request bounds',()=>{
  const fresh=readFileSync(new URL('./budget.sql',import.meta.url),'utf8')
  const upgrade=readFileSync(new URL('./upgrade-alerts.sql',import.meta.url),'utf8')
  const body=sql=>sql.split('as $$')[1].split('$$;')[0]
  assert.equal(body(fresh),body(upgrade))
  for(const sql of [fresh,upgrade]){
    assert.match(sql,/spent (type )?bigint/)
    assert.match(sql,/check \(spent >= 0\)/)
    assert.doesNotMatch(sql,/300000000|total\+amount<=/)
    assert.match(sql,/amount between 1 and 5000000 then/)
  }
})
test('exact $10 crossings, high totals, previous acknowledgments and unverified costs',()=>{
  for(const [spent,reached] of [['0',0],['99999999',0],['100000000',1],['200000001',2],['9007199299999999',90071992]]){
    const row={spent,seen:0,unverified:'0'}
    assert.deepEqual(summary(row),{...row,reached})
    assert.equal(summary({...row,seen:reached+1}),null)
    assert.equal(summary({...row,unverified:String(BigInt(spent)+BigInt(1))}),null)
  }
  assert.equal(cost('99999999'),'$9.9999999')
  assert.equal(cost('100000000'),'$10.00')
  assert.equal(cost('1'),'$0.0000001')
})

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

import {cap} from './packet.mjs'
test('fresh and upgraded spending functions enforce the same shared lifetime cap',()=>{
  const fresh=readFileSync(new URL('./budget.sql',import.meta.url),'utf8')
  const upgrade=readFileSync(new URL('./upgrade-budget.sql',import.meta.url),'utf8')
  const body=sql=>sql.split('as $$')[1].split('$$;')[0]
  assert.equal(body(fresh),body(upgrade))
  assert.equal(cap,300_000_000)
  for(const sql of [fresh,upgrade]){
    assert.ok(sql.includes(`spent between 0 and ${cap}`))
    assert.ok(sql.includes(`to_jsonb(${cap}-total)`))
    assert.ok(sql.includes(`total+amount<=${cap}`))
  }
})

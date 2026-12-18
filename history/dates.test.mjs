import test from 'node:test'
import assert from 'node:assert/strict'
import {dates,day,monday,linkedDate} from './dates.mjs'

test('creation and generic Applied never confer delivery or a dated submission',()=>{
  const created='2026-01-01',applied='2026-02-01'
  assert.equal(dates({created,applied}).submitted,false)
  assert.equal(dates({status:'Submitted',applied}).label,'Submitted · date unknown')
  assert.equal(dates({status:'Draft',tracker:applied}).submitted,false)
  assert.equal(dates({status:'Approved',confirmed:true}).submitted,false)
  const events=['2026-02-02T04:05:00Z','2026-02-02T04:00:00Z']
  const r=dates({created,events})
  assert.equal(r.first,events[1])
  assert.equal(r.date,applied)
  assert.deepEqual(r.originals.events,events)
  assert.equal(r.originals.created,created)
  assert.deepEqual(dates(r.originals),r)
  const conflict=dates({events,tracker:'2026-02-02'})
  assert.equal(conflict.date,'')
  assert.ok(conflict.conflict&&conflict.submitted)
  assert.notEqual(monday(events[0]),monday(conflict.originals.tracker))
})
test('Eastern month, leap, DST and ambiguous clock boundaries',()=>{
  assert.equal(day('2026-03-01T04:59:59Z'),'2026-02-28')
  assert.equal(day('2026-07-01T04:00:00Z'),'2026-07-01')
  assert.equal(day('2026-11-01T01:30:00-04:00'),day('2026-11-01T01:30:00-05:00'))
  assert.equal(linkedDate('2/29/24'),'2024-02-29')
  for(const v of ['2026-02-29','2026-04-31T04:00:00Z','7/15/24, 9:04 PM','2026-01-01T04:00','2026-01-01T00:00-00:00'])
    assert.equal(linkedDate(v),'')
})

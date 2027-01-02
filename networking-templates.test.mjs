import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {renderNetworkingDraft as render, reviewDraftText, seasonFor, PURPOSES, STALE_AFTER_DAYS} from './networking-templates.mjs'

// All people, employers and roles below are fictional.
const applied = {purpose: 'A', firstName: 'Pat', company: 'Acme Corp', roleTitle: 'Data Lead', roleKey: 'a:j3',
  confirmed: true, active: true, verified: true, verifiedOn: '2026-10-20', today: '2026-11-02'}
const context = 'We worked together on the billing migration at Globex in 2022.'
const background = 'I’ve been leading analytics for subscription billing.'
const letter = {purpose: 'C3', firstName: 'Lee', company: 'Initech', roleTitle: 'Program Manager', roleKey: 'a:j9',
  context, deadline: '2026-11-30', today: '2026-11-02'}
const base = {
  A: applied,
  B: {purpose: 'B', firstName: 'Sam', context, today: '2026-11-02', verified: true},
  C1: {purpose: 'C1', firstName: 'Robin', context, background, today: '2026-11-02', verified: true},
  C2: {purpose: 'C2', firstName: 'Jordan', context, today: '2026-11-02', verified: true},
  C3: letter
}
const ok = r => { assert.deepEqual(r.blockers, []); assert.ok(r.text); return r }
const blocked = (r, pattern) => assert.ok(r.blockers.some(b => pattern.test(b)), JSON.stringify(r.blockers))
const asks = text => (text.match(/\?/g) || []).length

test('every purpose renders evergreen, end-of-year and new-year variants with one ask', () => {
  const days = {'2026-11-02': 'evergreen', '2026-12-08': 'holiday-end-of-year', '2027-01-12': 'holiday-new-year'}
  for (const [purpose, input] of Object.entries(base)) {
    for (const [today, variant] of Object.entries(days)) {
      const deadline = purpose === 'C3' ? '2027-02-26' : undefined
      const r = ok(render({...input, today, deadline, verifiedOn: purpose === 'A' ? today : undefined}))
      assert.equal(r.variant, variant, purpose + ' ' + today)
      assert.match(r.text, new RegExp('^Hi ' + input.firstName + ',\\n\\n'))
      assert.equal(asks(r.text), 1, purpose + ' ' + today + ': ' + r.text)
      assert.doesNotMatch(r.text, /undefined|null|NaN|\[|\{|\s{3,}|  /)
      assert.deepEqual(reviewDraftText(r.text, {today}).blockers, [], r.text)
    }
  }
})

test('wording stays specific to the supplied facts and never invents details', () => {
  const a = ok(render(applied)).text
  assert.match(a, /I applied for the Data Lead role at Acme Corp\./)
  assert.doesNotMatch(a, /recently|your team|referr|excited|passionate|synerg|leverage|circle back|touch base/i)
  const b = ok(render(base.B)).text
  assert.ok(b.includes(context))
  assert.doesNotMatch(b, /applied|application|Acme/i)
  const c3 = ok(render(letter)).text
  assert.match(c3, /I’m applying for the Program Manager role at Initech/)
  assert.match(c3, /by Monday, November 30\./)
  assert.doesNotMatch(c3, /applied for|submitted/i)
  const c2 = ok(render(base.C2)).text
  assert.match(c2, /professional reference/)
  assert.doesNotMatch(c2, /Initech|Acme|role at/)
  assert.match(ok(render({...base.C2, roleTitle: 'Data Analyst'})).text, /reference for me for Data Analyst roles\?/)
  // Optional background appears only when supplied.
  assert.ok(ok(render(base.C1)).text.includes(background))
  assert.ok(!ok(render(base.B)).text.includes(background))
  assert.ok(render(base.B).warnings.some(w => /background/.test(w)))
})

test('A requires an explicitly selected, active, confirmed role and a verified current employer', () => {
  for (const [field, value, pattern] of [
    ['confirmed', undefined, /confirmed application/], ['confirmed', 'true', /confirmed application/],
    ['confirmed', 1, /confirmed application/], ['active', undefined, /not marked active/],
    ['active', false, /not marked active/], ['verified', undefined, /Verify that/],
    ['verified', 'yes', /Verify that/], ['roleKey', '', /specific role/], ['roleKey', undefined, /specific role/],
    ['company', '  ', /current company/]
  ]) {
    const r = render({...applied, [field]: value})
    blocked(r, pattern)
    assert.equal(r.text, '', field)
  }
})

test('A is never inferred from dates, employer names, possible matches or the first role', () => {
  // Fields an adapter might be tempted to pass instead of a confirmation are ignored.
  const imported = {...applied, confirmed: undefined, appliedOn: '2026-10-01', portal: '', possibleMatch: true,
    roles: [{key: 'a:j1', confirmed: true}], submittedRole: true, history: [{applied: '2026-09-01'}]}
  const r = render(imported)
  assert.equal(r.text, '')
  blocked(r, /A date, employer name or possible match is not enough/)
  // No silent change of purpose: an ineligible A never comes back as a reconnect note.
  assert.equal(r.variant, null)
  assert.doesNotMatch(JSON.stringify(r), /reconnect/i)
  // Without a selected role there is no default.
  assert.equal(render({...applied, roleKey: undefined, roles: ['a:j3']}).text, '')
})

test('stale or invalid verification blocks A and warns for other purposes', () => {
  const stale = {verifiedOn: '2026-09-15'} // 48 days before 2026-11-02
  blocked(render({...applied, ...stale}), /last verified on 2026-09-15/)
  assert.equal(render({...applied, ...stale}).text, '')
  // Exactly the limit is still current; one day more is stale.
  const edge = d => render({...applied, verifiedOn: d})
  assert.deepEqual(edge('2026-10-03').blockers, []) // 30 days
  blocked(edge('2026-10-02'), /Verify them again/) // 31 days
  assert.equal(STALE_AFTER_DAYS, 30)
  blocked(edge('2026-11-03'), /in the future/)
  blocked(edge('2026-02-30'), /YYYY-MM-DD for the verification date/)
  const noDate = render({...applied, verifiedOn: undefined})
  ok(noDate)
  assert.ok(noDate.warnings.some(w => /No verification date/.test(w)))
  for (const purpose of ['B', 'C1', 'C2', 'C3']) {
    const r = ok(render({...base[purpose], ...stale}))
    assert.ok(r.warnings.some(w => /Verify them again/.test(w)), purpose)
    assert.ok(ok(render({...base[purpose], verified: false})).warnings.some(w => /not verified/.test(w)))
  }
})

test('purpose-specific context is required and missing details become visible placeholders', () => {
  for (const purpose of ['B', 'C1', 'C2', 'C3']) {
    const r = render({...base[purpose], context: undefined})
    blocked(r, /Add how you know them/)
    assert.match(r.text, /\[how you know them\]/, purpose)
  }
  const noName = render({...base.B, firstName: ''})
  blocked(noName, /Add first name/)
  assert.match(noName.text, /^Hi \[first name\],/)
  const noTitle = render({...applied, roleTitle: undefined})
  blocked(noTitle, /Add role title/)
  assert.match(noTitle.text, /\[role title\]/)
  for (const field of ['company', 'roleTitle']) {
    const r = render({...letter, [field]: undefined})
    assert.ok(r.blockers.length && /\[/.test(r.text), field)
  }
  // Placeholder text in input is rejected rather than copied into the draft.
  for (const value of ['[Name]', '{{first}}', '{name}', '<first name>', 'TODO', 'TBD']) {
    const r = render({...base.B, firstName: value})
    blocked(r, /Replace the placeholder in the first name|Add first name/)
    assert.ok(!r.text.includes(value))
  }
  blocked(render({...base.B, context: 'We met at [event].'}), /placeholder in the how you know them/)
  blocked(render({...base.B, firstName: 'pat@example.invalid'}), /first name/)
  blocked(render({...base.B, firstName: 42}), /must be text/)
  blocked(render({...base.B, context: 'x'.repeat(401)}), /Shorten/)
})

test('C3 requires a target role and a valid future deadline but not a prior submission', () => {
  ok(render({...letter, confirmed: false, active: undefined}))
  for (const [change, pattern] of [
    [{roleKey: ''}, /role the letter is for/], [{deadline: undefined}, /Add the letter deadline/],
    [{deadline: '2026-11-31'}, /YYYY-MM-DD/], [{deadline: '11/30/2026'}, /YYYY-MM-DD/],
    [{deadline: '2026-11-02'}, /today or has passed/], [{deadline: '2026-10-30'}, /today or has passed/],
    [{active: false}, /no longer active/]
  ]) {
    const r = render({...letter, ...change})
    blocked(r, pattern)
    assert.equal(r.text, '')
  }
  const soon = ok(render({...letter, deadline: '2026-11-09'}))
  assert.match(soon.text, /short turnaround/)
  assert.ok(soon.warnings.includes('The deadline is 7 days away.'))
  assert.doesNotMatch(ok(render({...letter, deadline: '2026-11-10'})).text, /short turnaround/)
  assert.match(ok(render({...letter, deadline: '2027-01-08'})).text, /by Friday, January 8, 2027\./)
  assert.ok(render({...letter, deadline: '2027-12-01'}).warnings.some(w => /more than a year/.test(w)))
})

test('holiday cutoff and January boundaries', () => {
  const at = (today, extra = {}) => render({...base.B, today, ...extra})
  assert.equal(at('2026-11-30').variant, 'evergreen')
  assert.equal(at('2026-12-01').variant, 'holiday-end-of-year')
  const last = at('2026-12-19')
  assert.equal(last.variant, 'holiday-end-of-year')
  assert.ok(last.warnings.includes('Today is the last day to send before the holiday pause.'))
  for (const day of ['2026-12-20', '2026-12-31', '2027-01-01', '2027-01-04']) {
    const r = at(day)
    blocked(r, /Holiday pause: hold this note until Tuesday, January 5/)
    assert.equal(r.variant, 'holiday-new-year', day) // written for the day it goes out
    assert.doesNotMatch(r.text, /holidays|year wraps up/)
  }
  assert.deepEqual(at('2027-01-05').blockers, [])
  assert.equal(at('2027-01-05').variant, 'holiday-new-year')
  assert.equal(at('2027-01-31').variant, 'holiday-new-year')
  assert.equal(at('2027-02-01').variant, 'evergreen')
  assert.deepEqual(at('2027-02-01').warnings.filter(w => /default holiday/.test(w)), [])
  assert.ok(at('2026-12-08').warnings.some(w => /default holiday dates: send by December 19, resume January 5/.test(w)))
  // Caller-supplied dates override the defaults.
  const custom = {sendBy: '2026-12-18', resumeOn: '2027-01-04'}
  assert.equal(at('2026-12-18', custom).variant, 'holiday-end-of-year')
  blocked(at('2026-12-19', custom), /until Monday, January 4/)
  assert.deepEqual(at('2027-01-04', custom).blockers, [])
  assert.ok(!at('2026-12-08', custom).warnings.some(w => /default/.test(w)))
  // Invalid or mismatched holiday dates fail closed during the season.
  blocked(at('2026-12-08', {sendBy: '2026-12-32'}), /YYYY-MM-DD for the send-by date/)
  blocked(at('2026-12-08', {sendBy: '2025-12-18'}), /does not belong to this holiday season/)
  blocked(at('2026-12-08', {resumeOn: '2027-02-02'}), /does not belong/)
  blocked(at('2026-12-08', {sendBy: '2026-11-10'}), /does not belong/)
  assert.equal(at('2026-12-08', {sendBy: '2026-11-10'}).text, '')
  // A short pause is honoured exactly.
  const short = {sendBy: '2026-12-30', resumeOn: '2027-01-01'}
  assert.equal(at('2026-12-30', short).variant, 'holiday-end-of-year')
  blocked(at('2026-12-31', short), /until Friday, January 1/)
  assert.deepEqual(at('2027-01-01', short).blockers, [])
  // Last season's dates are irrelevant outside the window.
  assert.deepEqual(at('2026-06-10', {sendBy: '2025-12-18', resumeOn: '2026-01-05'}).blockers, [])
  // Year rollover: January belongs to the previous December's season, including leap years.
  assert.equal(seasonFor({today: '2028-01-03'}).phase, 'held')
  assert.equal(seasonFor({today: '2028-02-29'}).phase, 'evergreen')
  assert.equal(seasonFor({today: '2027-02-29'}).phase, null)
})

test('A and C3 respect the holiday pause, with an exception for letters due during it', () => {
  const a = render({...applied, today: '2026-12-22', verifiedOn: '2026-12-21'})
  blocked(a, /Holiday pause/)
  assert.match(a.text, /new year/)
  const due = render({...letter, today: '2026-12-21', deadline: '2026-12-30'})
  assert.deepEqual(due.blockers, [])
  assert.equal(due.variant, 'evergreen')
  assert.ok(due.warnings.some(w => /during the holiday pause/.test(w)))
  assert.match(due.text, /by Wednesday, December 30\./)
  blocked(render({...letter, today: '2026-12-21', deadline: '2027-01-20'}), /Holiday pause/)
})

test('variant choice: evergreen any time, holiday only in season', () => {
  const ever = ok(render({...base.C1, today: '2026-12-08', variant: 'evergreen'}))
  assert.equal(ever.variant, 'evergreen')
  assert.doesNotMatch(ever.text, /holiday|year/i)
  const off = ok(render({...base.C1, today: '2026-07-08', variant: 'holiday'}))
  assert.equal(off.variant, 'evergreen')
  assert.ok(off.warnings.some(w => /out of season/.test(w)))
  blocked(render({...base.C1, variant: 'festive'}), /auto, evergreen or holiday/)
})

test('expired seasonal greetings and placeholders in kept text are flagged', () => {
  const december = ok(render({...base.B, today: '2026-12-08'})).text
  assert.deepEqual(reviewDraftText(december, {today: '2026-12-08'}).blockers, [])
  // Kept past the cutoff, into January, or into the next year.
  for (const today of ['2026-12-20', '2027-01-06', '2027-06-01'])
    assert.ok(reviewDraftText(december, {today}).blockers.some(b => /End-of-year wording/.test(b)), today)
  const january = ok(render({...base.B, today: '2027-01-12'})).text
  assert.deepEqual(reviewDraftText(january, {today: '2027-01-31'}).blockers, [])
  assert.ok(reviewDraftText(january, {today: '2027-02-01'}).blockers.some(b => /New-year wording/.test(b)))
  assert.ok(reviewDraftText(january, {today: '2026-11-15'}).blockers.some(b => /New-year/.test(b)))
  assert.ok(reviewDraftText('Merry Christmas, Pat!', {today: '2027-01-08'}).blockers.length)
  assert.deepEqual(reviewDraftText('Hi Pat, how are you?', {today: '2027-03-01'}), {blockers: [], warnings: []})
  assert.ok(reviewDraftText('Hi [first name], hello', {today: '2027-03-01'}).blockers.some(b => /placeholders/.test(b)))
  assert.ok(reviewDraftText('Hi {{name}}', {today: '2027-03-01'}).blockers.length)
  assert.ok(reviewDraftText('   ', {today: '2027-03-01'}).blockers.length)
  assert.ok(reviewDraftText('Hi Pat', {}).blockers.some(b => /today/.test(b)))
})

test('invalid input fails closed without text', () => {
  for (const input of [undefined, null, 'A', [], {}, {purpose: 'a', today: '2026-11-02'},
    {purpose: 'application', today: '2026-11-02'}, {purpose: 'C4', today: '2026-11-02'},
    {purpose: 'toString', today: '2026-11-02'}]) {
    const r = render(input)
    assert.equal(r.text, '')
    assert.ok(r.blockers.length)
  }
  for (const today of [undefined, '', '2026-13-01', '2026-11-2', 20261102, '2026-11-02T00:00:00Z']) {
    const r = render({...base.B, today})
    assert.equal(r.text, '')
    blocked(r, /today|must be text/)
  }
})

test('rendering is deterministic, does not mutate input and has no I/O, clock or AI', () => {
  const frozen = Object.freeze({...letter})
  const first = render(frozen)
  assert.deepEqual(render(frozen), first)
  assert.deepEqual(frozen, letter)
  // Output depends on `today`, never the system clock.
  const realNow = Date.now
  Date.now = () => { throw Error('clock read') }
  try { assert.deepEqual(render(frozen), first) } finally { Date.now = realNow }
  const source = readFileSync(new URL('./networking-templates.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /^\s*import\b|\bimport\(|require\(|fetch\(|XMLHttpRequest|localStorage|indexedDB|Date\.now|new Date\(\)|Math\.random|crypto|process\.|supabase|anthropic|openai|clipboard/m)
  assert.deepEqual(Object.keys(PURPOSES), ['A', 'B', 'C1', 'C2', 'C3'])
  assert.ok(Object.isFrozen(PURPOSES) && Object.isFrozen(PURPOSES.A))
})

test('output fits the draft PR #67 review contract', () => {
  // PR #67 treats any [..] or {{..}} as unresolved and shows result.text as the suggestion.
  const unresolved = /\[[^\]]+\]|\{\{[^}]+\}\}/
  for (const input of Object.values(base)) {
    const r = render(input)
    assert.deepEqual(Object.keys(r).sort(), ['blockers', 'text', 'variant', 'warnings'])
    assert.equal(typeof r.text, 'string')
    assert.ok(Array.isArray(r.blockers) && Array.isArray(r.warnings))
    assert.doesNotMatch(r.text, unresolved)
  }
  assert.match(render({...base.B, context: ''}).text, unresolved)
})

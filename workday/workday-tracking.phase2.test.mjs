// workday-tracking.phase2.test.mjs — Phase 2 items 1 and 2. Fictional fixtures only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyObservation, createState, defineEmployerConfig, roleKeyOf, observationScopeKey } from './workday-tracking.mjs';

const NW = defineEmployerConfig({
  employerId: 'emp-northwind', portalOrigin: 'https://northwind.wd5.myworkdayjobs.example', sitePath: '/NorthwindCareers',
  statusMap: { 'Application Received': 'applied', 'In Review': 'under_review', 'Interview': 'interview' },
});
const CH = defineEmployerConfig({
  employerId: 'emp-contoso', portalOrigin: 'https://contoso.wd1.myworkdayjobs.example', sitePath: '/External',
  statusMap: { 'Submitted': 'applied', 'Screen': 'under_review' },
});
const CONFIGS = { [NW.employerId]: NW, [CH.employerId]: CH };
const AVA = 'm-ava', BEN = 'm-ben';
const FIRST = 'first@example.test', SECOND = 'second@example.test';

let clock = 0;
const at = () => new Date(Date.UTC(2026, 11, 3, 9, clock++)).toISOString();
const nw = (kind, f = {}) => ({ kind, observedAt: at(), memberId: AVA, employerId: NW.employerId, ...f });
const row = (requisitionId, status) => ({ requisitionId, status, title: 'Analyst' });

function run(list, { state = createState(), links = {} } = {}) {
  const acc = { events: [], alerts: [], suggestions: [], navigation: [], log: [], state };
  for (const o of list) {
    const r = applyObservation(acc.state, o, { configs: CONFIGS, links });
    acc.state = r.state;
    for (const k of ['events', 'alerts', 'suggestions', 'navigation', 'log']) acc[k].push(...r[k]);
  }
  return acc;
}
const role = (st, r, m = AVA, e = NW.employerId) => st.roles[roleKeyOf(m, e, r)];
const snapshot = (st, r) => structuredClone(role(st, r));

// Same member and employer; R1 filed under FIRST, R2 under SECOND.
function twoEmails() {
  return run([
    nw('receipt', { requisitionId: 'R1', applicationEmail: FIRST }),
    nw('receipt', { requisitionId: 'R2', applicationEmail: SECOND }),
    nw('login', { result: 'success', email: FIRST }),
  ]);
}

// ---------- item 1: dashboard email scoping ----------

test('FIRST dashboard with R2 present leaves R2 entirely unchanged', () => {
  const base = twoEmails();
  const before = snapshot(base.state, 'R2');
  const acc = run([nw('dashboard', { loaded: true, email: FIRST, lists: { active: [row('R1', 'In Review'), row('R2', 'Interview')] } })], { state: base.state });
  assert.equal(role(acc.state, 'R1').tracking, 'connected');
  assert.deepEqual(role(acc.state, 'R2'), before);
  assert.ok(acc.events.every((e) => e.requisitionId !== 'R2'));
  assert.ok([...acc.suggestions, ...acc.navigation].every((x) => x.requisitionId !== 'R2'));
});

test('FIRST dashboards with R2 absent never start R2 recovery or mark it unverified', () => {
  const base = twoEmails();
  const before = snapshot(base.state, 'R2');
  const acc = run(['initial', 'after_specific_link', 'after_refresh'].map((attempt) =>
    nw('dashboard', { loaded: true, email: FIRST, attempt, lists: { active: [row('R1', 'In Review')] } })), { state: base.state });
  assert.deepEqual(role(acc.state, 'R2'), before);
  assert.equal(acc.navigation.length, 0);
});

test('reverse: SECOND dashboard with R1 present or absent leaves R1 entirely unchanged', () => {
  const base = run([nw('login', { result: 'success', email: SECOND })], { state: twoEmails().state });
  const before = snapshot(base.state, 'R1');
  const present = run([nw('dashboard', { loaded: true, email: SECOND, lists: { active: [row('R2', 'Interview'), row('R1', 'In Review')] } })], { state: base.state });
  assert.equal(role(present.state, 'R2').tracking, 'connected');
  assert.deepEqual(role(present.state, 'R1'), before);
  const absent = run(['initial', 'after_specific_link', 'after_refresh'].map((attempt) =>
    nw('dashboard', { loaded: true, email: SECOND, attempt, lists: { active: [row('R2', 'Interview')] } })), { state: base.state });
  assert.deepEqual(role(absent.state, 'R1'), before);
});

test('connected roles under the other email are neither updated nor flagged missing', () => {
  // Connect both, each through its own email.
  let acc = twoEmails();
  acc = run([
    nw('dashboard', { loaded: true, email: FIRST, lists: { active: [row('R1', 'In Review')] } }),
    nw('login', { result: 'success', email: SECOND }),
    nw('dashboard', { loaded: true, email: SECOND, lists: { active: [row('R2', 'Application Received')] } }),
  ], { state: acc.state });
  const r1 = snapshot(acc.state, 'R1');
  const r2 = snapshot(acc.state, 'R2');
  assert.equal(r1.tracking, 'connected');
  assert.equal(r2.tracking, 'connected');
  const firstAbsent = run([nw('dashboard', { loaded: true, email: FIRST, lists: { active: [row('R1', 'In Review')] } })], { state: acc.state });
  assert.deepEqual(role(firstAbsent.state, 'R2'), r2, 'R2 must not be marked needs-refresh by FIRST');
  const firstConflicting = run([nw('dashboard', { loaded: true, email: FIRST, lists: { active: [row('R1', 'In Review'), row('R2', 'Interview')] } })], { state: acc.state });
  assert.deepEqual(role(firstConflicting.state, 'R2'), r2, 'R2 status must not be updated from FIRST');
  const secondAbsent = run([nw('dashboard', { loaded: true, email: SECOND, lists: { active: [] } })], { state: acc.state });
  assert.equal(role(secondAbsent.state, 'R2').needsRefresh, true);
  assert.equal(role(secondAbsent.state, 'R1').needsRefresh, false);
});

test('a later FIRST dashboard does not make an earlier-timed SECOND dashboard stale', () => {
  const base = twoEmails();
  const early = '2026-12-04T10:00:00.000Z', late = '2026-12-04T11:00:00.000Z';
  const acc = run([
    { ...nw('dashboard', { loaded: true, email: FIRST, lists: { active: [row('R1', 'In Review')] } }), observedAt: late },
    { ...nw('dashboard', { loaded: true, email: SECOND, lists: { active: [row('R2', 'Interview')] } }), observedAt: early },
  ], { state: base.state });
  assert.equal(role(acc.state, 'R2').tracking, 'connected');
});

test('expired sign-in that names an email flags only that email\'s roles', () => {
  let acc = twoEmails();
  acc = run([
    nw('dashboard', { loaded: true, email: FIRST, lists: { active: [row('R1', 'In Review')] } }),
    nw('dashboard', { loaded: true, email: SECOND, lists: { active: [row('R2', 'Interview')] } }),
    nw('login', { result: 'expired', email: SECOND }),
  ], { state: acc.state });
  assert.equal(role(acc.state, 'R1').needsRefresh, false);
  assert.equal(role(acc.state, 'R2').needsRefresh, true);
});

// ---------- item 2: scoped observation deduplication ----------

test('obs-1 reused by another member for a distinct receipt R4 is accepted', () => {
  const acc = run([
    nw('receipt', { id: 'obs-1', source: 'fixture', requisitionId: 'R3', applicationEmail: FIRST }),
    nw('receipt', { id: 'obs-1', source: 'fixture', memberId: BEN, requisitionId: 'R4', applicationEmail: 'ben@example.test' }),
  ]);
  assert.ok(role(acc.state, 'R3'));
  assert.ok(role(acc.state, 'R4', BEN), 'R4 must be created for Ben');
  assert.equal(acc.log.filter((l) => l.event === 'duplicate_observation').length, 0);
});

test('obs-1 reused across employers and across sources is accepted', () => {
  const acc = run([
    nw('receipt', { id: 'obs-1', source: 'fixture', requisitionId: 'R5', applicationEmail: FIRST }),
    nw('receipt', { id: 'obs-1', source: 'fixture', employerId: CH.employerId, requisitionId: 'R5', applicationEmail: FIRST }),
    nw('receipt', { id: 'obs-1', source: 'email_parser', requisitionId: 'R6', applicationEmail: FIRST }),
  ]);
  assert.ok(role(acc.state, 'R5'));
  assert.ok(role(acc.state, 'R5', AVA, CH.employerId));
  assert.ok(role(acc.state, 'R6'));
  assert.equal(new Set(acc.state.seenObservationIds).size, 3);
});

test('same-scope replay is idempotent', () => {
  const o = nw('receipt', { id: 'obs-1', source: 'fixture', requisitionId: 'R7', applicationEmail: FIRST });
  const first = run([o]);
  const replay = run([o, { ...o, requisitionId: 'R8' }], { state: first.state }); // same scope + id, even with altered body
  assert.deepEqual(replay.state, first.state);
  assert.equal(replay.events.length, 0);
  assert.equal(replay.log.filter((l) => l.event === 'duplicate_observation').length, 2);
});

test('missing source is its own scope; malformed source is rejected', () => {
  const plain = nw('receipt', { id: 'obs-1', requisitionId: 'R9', applicationEmail: FIRST });
  assert.equal(observationScopeKey(plain), JSON.stringify([AVA, NW.employerId, 'unspecified', 'obs-1']));
  const acc = run([nw('receipt', { id: 'obs-2', source: 'https://x.example', requisitionId: 'R10', applicationEmail: FIRST })]);
  assert.equal(role(acc.state, 'R10'), undefined);
  assert.ok(acc.log.some((l) => l.reason === 'invalid_source'));
});

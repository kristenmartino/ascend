// workday-tracking.phase3.test.mjs — Phase 3: account-scoped dedup, per-account isolation,
// ambiguous account input, legacy migration. Fictional fixtures only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyObservation, createState, defineEmployerConfig, roleKeyOf, migrateState, resolveAccount,
  findPersistenceViolations, observationScopeKey, STATE_VERSION,
} from './workday-tracking.mjs';
import { fixturesToObservations } from './workday-fixtures.mjs';

const NW = defineEmployerConfig({
  employerId: 'emp-northwind', portalOrigin: 'https://northwind.wd5.myworkdayjobs.example', sitePath: '/NorthwindCareers',
  statusMap: { 'Application Received': 'applied', 'In Review': 'under_review', 'Interview': 'interview' },
});
const CH = defineEmployerConfig({
  employerId: 'emp-contoso', portalOrigin: 'https://contoso.wd1.myworkdayjobs.example', sitePath: '/External', candidateHomePath: '/candidateHome',
  statusMap: { 'Submitted': 'applied', 'Screen': 'under_review', 'Interview Scheduled': 'interview' },
});
const CONFIGS = { [NW.employerId]: NW, [CH.employerId]: CH };
const AVA = 'm-ava', BEN = 'm-ben';
const FIRST = 'first@example.test', SECOND = 'second@example.test';
const SECRET = 'TOKEN-p3-55ee';

let clock = 0;
const at = () => new Date(Date.UTC(2026, 11, 6, 9, clock++)).toISOString();
const mk = (employerId) => (kind, f = {}) => ({ kind, observedAt: at(), memberId: AVA, employerId, ...f });
const nw = mk(NW.employerId), ch = mk(CH.employerId);
const row = (requisitionId, status) => ({ requisitionId, status, title: 'Analyst' });
const labelsFor = (cfg) => (cfg === NW ? ['In Review', 'Interview'] : ['Screen', 'Interview Scheduled']);

function run(list, { state = createState(), links = {} } = {}) {
  const acc = { events: [], alerts: [], suggestions: [], navigation: [], log: [], state };
  for (const o of list) {
    const r = applyObservation(acc.state, o, { configs: CONFIGS, links });
    acc.state = r.state;
    for (const k of ['events', 'alerts', 'suggestions', 'navigation', 'log']) acc[k].push(...r[k]);
  }
  return acc;
}
const role = (st, r, e = NW.employerId, m = AVA) => st.roles[roleKeyOf(m, e, r)];
const portal = (st, e = NW.employerId, m = AVA) => st.portals[JSON.stringify([m, e])];
const acct = (st, email, e = NW.employerId) => Object.values(portal(st, e).accounts).find((a) => a.email === email);
const clone = (v) => structuredClone(v);
function assertPrivate(acc) {
  const persisted = { state: acc.state, events: acc.events, alerts: acc.alerts, log: acc.log };
  assert.deepEqual(findPersistenceViolations(persisted), []);
  assert.ok(!JSON.stringify(persisted).includes(SECRET), 'token leaked');
  for (const [label, v] of [['log', acc.log], ['alerts', acc.alerts], ['dedup keys', acc.state.seenObservationIds], ['events', acc.events]]) {
    assert.ok(!JSON.stringify(v).includes('@'), `email in ${label}`);
  }
}

// Same member + employer: R1 and R3 filed under FIRST (one shared account), R2 under SECOND.
function threeRoles(f = nw) {
  return run([
    f('receipt', { requisitionId: 'R1', applicationEmail: FIRST }),
    f('receipt', { requisitionId: 'R2', applicationEmail: SECOND }),
    f('receipt', { requisitionId: 'R3', applicationEmail: FIRST }),
  ]);
}
// Both accounts signed in and every role connected.
function connectedBoth(f = nw, cfg = NW) {
  const [l1, l2] = labelsFor(cfg);
  return run([
    f('login', { result: 'success', email: FIRST }),
    f('dashboard', { loaded: true, email: FIRST, lists: { active: [row('R1', l1), row('R3', l1)] } }),
    f('login', { result: 'success', email: SECOND }),
    f('dashboard', { loaded: true, email: SECOND, lists: { active: [row('R2', l2)] } }),
  ], { state: threeRoles(f).state });
}

// ================= item 1: account-scoped dedup =================

test('email-id-check: obs-1 from the same source for R5 (first) and R6 (second) keeps both receipts', () => {
  const acc = run([
    nw('receipt', { id: 'obs-1', source: 'mail', requisitionId: 'R5', applicationEmail: FIRST, jobTitle: 'Analyst' }),
    nw('receipt', { id: 'obs-1', source: 'mail', requisitionId: 'R6', applicationEmail: SECOND, jobTitle: 'Analyst' }),
  ]);
  assert.deepEqual(Object.values(acc.state.roles).map((r) => r.requisitionId).sort(), ['R5', 'R6']);
  assert.notEqual(role(acc.state, 'R5').accountId, role(acc.state, 'R6').accountId);
  assert.equal(acc.state.seenObservationIds.length, 2);
  assert.equal(acc.log.filter((l) => l.event === 'duplicate_observation').length, 0);
  assertPrivate(acc);
});

test('repeated ids at both employers, two emails each: every receipt survives', () => {
  const list = [];
  for (const f of [nw, ch]) {
    list.push(f('receipt', { id: 'obs-1', source: 'mail', requisitionId: 'R5', applicationEmail: FIRST }));
    list.push(f('receipt', { id: 'obs-1', source: 'mail', requisitionId: 'R6', applicationEmail: SECOND }));
  }
  list.push(nw('receipt', { id: 'obs-1', source: 'mail', memberId: BEN, requisitionId: 'R5', applicationEmail: 'ben@example.test' }));
  const acc = run(list);
  assert.equal(Object.keys(acc.state.roles).length, 5);
  assert.equal(new Set(acc.state.seenObservationIds).size, 5);
  assertPrivate(acc);
});

test('same-account replay is idempotent for receipts, sign-ins, dashboards and tasks', () => {
  const base = connectedBoth();
  const batch = [
    nw('receipt', { id: 'e-1', source: 'mail', requisitionId: 'R1', applicationEmail: FIRST }),
    nw('login', { id: 'e-2', source: 'fixture', result: 'success', email: SECOND }),
    nw('dashboard', { id: 'e-3', source: 'fixture', loaded: true, email: FIRST, lists: { active: [row('R1', 'Interview'), row('R3', 'In Review')] } }),
    nw('tasks', { id: 'e-4', source: 'fixture', email: FIRST, items: [{ itemId: 't-1', type: 'task', requisitionId: 'R1' }] }),
  ];
  const once = run(batch, { state: base.state });
  const again = run(batch, { state: once.state });
  assert.deepEqual(again.state, once.state);
  assert.equal(again.events.length + again.alerts.length + again.suggestions.length + again.navigation.length, 0);
  assert.equal(again.log.filter((l) => l.event === 'duplicate_observation').length, batch.length);
  // Same id within the same account scope is a replay even if the body differs.
  const altered = run([{ ...batch[2], lists: { active: [row('R1', 'Application Received')] } }], { state: once.state });
  assert.deepEqual(altered.state, once.state);
});

test('ambiguous account input changes nothing, is not recorded as seen, and is not guessed', () => {
  const base = connectedBoth();
  const before = clone(base.state);
  const amb = [
    nw('registration', { id: 'x-1', source: 'fixture', result: 'verification_pending' }),
    nw('login', { id: 'x-2', source: 'fixture', result: 'expired' }),
    nw('check_failed', { id: 'x-3', source: 'fixture', reason: 'timeout' }),
    nw('manual_decision', { id: 'x-4', source: 'fixture', decision: 'dismiss_setup' }),
    nw('account_status', { id: 'x-5', source: 'fixture', status: 'unknown' }),
  ];
  const acc = run([...amb, ...amb], { state: base.state });
  for (const k of Object.keys(before.roles)) assert.deepEqual(acc.state.roles[k], before.roles[k]);
  assert.deepEqual(portal(acc.state).accounts, portal(before).accounts);
  assert.deepEqual(acc.state.seenObservationIds, before.seenObservationIds);
  assert.ok(portal(acc.state).reviewReasons.includes('account_ambiguous'));
  assert.equal(acc.suggestions.filter((s) => s.reason === 'account_ambiguous').length, 1, 'one prompt, not one per replay');
  assert.equal(acc.events.length, 0);
  // Once the same producer id names its account, it is processed.
  const named = run([nw('check_failed', { id: 'x-3', source: 'fixture', reason: 'timeout', email: SECOND })], { state: acc.state });
  assert.equal(role(named.state, 'R2').needsRefresh, true);
  assert.equal(role(named.state, 'R1').needsRefresh, false);
});

test('email and named role that disagree are a conflict, not a guess', () => {
  const base = connectedBoth();
  const before = clone(base.state);
  assert.equal(resolveAccount(base.state, nw('manual_decision', { decision: 'set_stage', requisitionId: 'R2', stage: 'offer', email: FIRST })).status, 'conflict');
  const acc = run([nw('manual_decision', { decision: 'set_stage', requisitionId: 'R2', stage: 'offer', email: FIRST })], { state: base.state });
  assert.deepEqual(role(acc.state, 'R2'), before.roles[roleKeyOf(AVA, NW.employerId, 'R2')]);
  assert.ok(portal(acc.state).reviewReasons.includes('account_conflict'));
});

test('observation ids that look like emails or URLs are rejected and never reach keys or logs', () => {
  const acc = run([
    nw('receipt', { id: 'first@example.test', source: 'mail', requisitionId: 'R9', applicationEmail: FIRST }),
    nw('receipt', { id: 'https://x.example/a', source: 'mail', requisitionId: 'R9', applicationEmail: FIRST }),
    nw('receipt', { id: 42, source: 'mail', requisitionId: 'R9', applicationEmail: FIRST }),
  ]);
  assert.equal(role(acc.state, 'R9'), undefined);
  assert.equal(acc.log.filter((l) => l.reason === 'invalid_observation_id').length, 3);
  assertPrivate(acc);
});

test('a single account keeps Phase 2 behavior: no email needed for expiry, registration or dismissal', () => {
  const acc = run([
    ch('receipt', { requisitionId: 'J1', applicationEmail: FIRST }),
    ch('receipt', { requisitionId: 'J2', applicationEmail: FIRST }),
    ch('login', { result: 'success', email: FIRST }),
    ch('dashboard', { loaded: true, email: FIRST, lists: { active: [row('J1', 'Screen'), row('J2', 'Submitted')] } }),
    ch('login', { result: 'expired' }),
  ]);
  assert.equal(role(acc.state, 'J1', CH.employerId).needsRefresh, true);
  assert.equal(role(acc.state, 'J2', CH.employerId).needsRefresh, true);
  assert.equal(Object.keys(portal(acc.state, CH.employerId).accounts).length, 1);
  assert.equal(portal(acc.state, CH.employerId).account, 'confirmed'); // compatibility summary

  const fresh = run([
    ch('receipt', { requisitionId: 'J5', applicationEmail: SECOND, memberId: BEN }),
    ch('registration', { result: 'verification_pending', memberId: BEN }),
    ch('manual_decision', { decision: 'dismiss_setup', memberId: BEN }),
  ]);
  const ben = Object.values(portal(fresh.state, CH.employerId, BEN).accounts);
  assert.equal(ben.length, 1);
  assert.equal(ben[0].account, 'verification_pending');
  assert.equal(ben[0].setup, 'dismissed');
});

// ================= item 2: per-account isolation (both employers) =================

for (const [name, f, cfg] of [['Northwind', nw, NW], ['Contoso', ch, CH]]) {
  const E = cfg.employerId;

  test(`${name}: sign-in on FIRST confirms only FIRST; roles on FIRST share one account`, () => {
    const base = threeRoles(f);
    const second = clone(acct(base.state, SECOND, E));
    const acc = run([f('login', { result: 'success', email: FIRST })], { state: base.state });
    assert.equal(acct(acc.state, FIRST, E).account, 'confirmed');
    assert.deepEqual(acct(acc.state, SECOND, E), second);
    assert.equal(role(acc.state, 'R1', E).accountId, role(acc.state, 'R3', E).accountId);
    assert.equal(portal(acc.state, E).account, 'multiple');
    // A new role on the confirmed FIRST account needs no new setup.
    const more = run([f('receipt', { requisitionId: 'R4', applicationEmail: FIRST })], { state: acc.state });
    assert.equal(more.suggestions.length, 0);
    assert.equal(role(more.state, 'R4', E).accountId, acct(more.state, FIRST, E).accountId);
  });

  test(`${name}: expiry and refresh failure on one account never flag the other`, () => {
    const base = connectedBoth(f, cfg);
    const r2 = clone(role(base.state, 'R2', E));
    const expired = run([f('login', { result: 'expired', email: FIRST })], { state: base.state });
    assert.equal(role(expired.state, 'R1', E).needsRefresh, true);
    assert.equal(role(expired.state, 'R3', E).needsRefresh, true);
    assert.deepEqual(role(expired.state, 'R2', E), r2);
    assert.ok(expired.suggestions.every((s) => s.accountId === acct(base.state, FIRST, E).accountId));
    const failed = run([f('check_failed', { reason: 'timeout', email: SECOND })], { state: base.state });
    assert.equal(role(failed.state, 'R2', E).needsRefresh, true);
    assert.equal(role(failed.state, 'R1', E).needsRefresh, false);
  });

  test(`${name}: setup on one account never suppresses or completes the other`, () => {
    const base = threeRoles(f);
    const acc = run([
      f('manual_decision', { decision: 'dismiss_setup', email: FIRST }),
      f('account_status', { status: 'none', email: FIRST }),
      f('account_status', { status: 'none', email: SECOND }),
      f('account_status', { status: 'none', email: SECOND }), // retry: still one offer for SECOND
      f('registration', { result: 'verification_pending', email: SECOND }),
    ], { state: base.state });
    const regs = acc.suggestions.filter((s) => s.type === 'offer_registration');
    assert.deepEqual(regs.map((s) => s.prefillEmail), [SECOND]);
    assert.equal(acct(acc.state, FIRST, E).setup, 'dismissed');
    assert.equal(acct(acc.state, FIRST, E).account, 'none');
    assert.equal(acct(acc.state, SECOND, E).account, 'verification_pending');
    const resumed = run([f('manual_decision', { decision: 'resume_setup', email: FIRST })], { state: acc.state });
    assert.deepEqual(resumed.suggestions.map((s) => [s.type, s.prefillEmail]), [['offer_registration', FIRST]]);
    assert.equal(acct(resumed.state, SECOND, E).account, 'verification_pending');
  });

  test(`${name}: invitations are recorded and deduplicated per account`, () => {
    const url = safeUrl(cfg) + '?code=INV';
    const acc = run([
      f('invitation', { invitationId: 'inv-1', email: SECOND, portalUrl: url }),
      f('invitation', { invitationId: 'inv-1', email: SECOND, portalUrl: url }),
      f('invitation', { invitationId: 'inv-2', email: FIRST, portalUrl: url }),
    ], { state: threeRoles(f).state });
    assert.equal(acc.events.filter((e) => e.type === 'invitation_recorded').length, 2);
    assert.equal(acct(acc.state, SECOND, E).account, 'invited');
    assert.equal(acct(acc.state, FIRST, E).account, 'invited');
    assert.deepEqual(acct(acc.state, SECOND, E).invitationIds, ['inv-1']);
    assert.deepEqual(acct(acc.state, FIRST, E).invitationIds, ['inv-2']);
  });

  test(`${name}: tasks naming one account never alert on the other; unnamed batches go role by role`, () => {
    const base = connectedBoth(f, cfg);
    const named = run([f('tasks', { email: FIRST, items: [
      { itemId: 't-1', type: 'task', requisitionId: 'R1' },
      { itemId: 't-2', type: 'interview', requisitionId: 'R2' },
    ] })], { state: base.state });
    assert.deepEqual(named.alerts.map((a) => a.requisitionId), ['R1']);
    assert.ok(named.log.some((l) => l.event === 'item_account_mismatch'));
    const unnamed = run([f('tasks', { items: [
      { itemId: 't-1', type: 'task', requisitionId: 'R1' },
      { itemId: 't-2', type: 'interview', requisitionId: 'R2' },
    ] })], { state: named.state });
    assert.deepEqual(unnamed.alerts.map((a) => a.requisitionId), ['R2']); // t-1 already alerted
  });

  test(`${name}: manual edits, receipt evidence and exact requisition checks survive the other account's activity`, () => {
    const base = connectedBoth(f, cfg);
    const [l1] = labelsFor(cfg);
    const acc = run([
      f('manual_decision', { decision: 'set_stage', requisitionId: 'R1', stage: 'offer' }),
      f('receipt', { requisitionId: 'R2', applicationEmail: FIRST }), // conflicting receipt for R2
      f('dashboard', { loaded: true, email: SECOND, lists: { active: [row('R1', l1), row('R2', l1)] } }),
      f('login', { result: 'expired', email: SECOND }),
    ], { state: base.state });
    const r1 = role(acc.state, 'R1', E);
    assert.equal(r1.manualStage, 'offer');
    assert.equal(r1.ascendStage, 'offer');
    assert.equal(r1.needsRefresh, false);
    const r2 = role(acc.state, 'R2', E);
    assert.equal(r2.accountId, acct(acc.state, SECOND, E).accountId);
    assert.equal(r2.applicationEmail, SECOND);
    assert.ok(r2.reviewReasons.includes('receipt_email_conflict'));
    assert.equal(Object.keys(portal(acc.state, E).accounts).length, 2, 'conflicting receipt creates no account');
    assertPrivate(acc);
  });
}

function safeUrl(cfg) { return cfg.portalOrigin + cfg.sitePath + cfg.candidateHomePath; }

// ================= adapter =================

test('adapter: repeated fixture ids across two emails at both employers keep every receipt; replay is idempotent', () => {
  const fixtures = [];
  let n = 0;
  for (const E of [NW.employerId, CH.employerId]) {
    for (const [req, email] of [['R5', FIRST], ['R6', SECOND]]) {
      fixtures.push({ fixtureId: 'mail-1', source: 'mail', memberId: AVA, employerId: E, capturedAt: new Date(Date.UTC(2026, 11, 7, 8, n++)).toISOString(),
        type: 'confirmation_email', payload: { jobReqId: req, toEmail: email, jobTitle: 'Analyst' } });
    }
  }
  fixtures.push({ fixtureId: 'fx-9', source: 'fixture', memberId: AVA, employerId: NW.employerId, capturedAt: '2026-12-07T09:00:00.000Z',
    type: 'login_result', payload: { result: 'success', signedInEmail: SECOND, sessionToken: SECRET } });
  const { observations, rejected } = fixturesToObservations(fixtures, { configs: CONFIGS });
  assert.deepEqual(rejected, []);
  const once = run(observations);
  assert.equal(Object.keys(once.state.roles).length, 4);
  assert.equal(acct(once.state, SECOND).account, 'confirmed');
  assert.equal(acct(once.state, FIRST).account, 'unknown');
  const again = run(observations, { state: once.state });
  assert.deepEqual(again.state, once.state);
  assert.equal(again.events.length, 0);
  assertPrivate(once);
});

test('adapter: conflicting or multi-valued account fields are rejected as ambiguous, not guessed', () => {
  const base = { memberId: AVA, employerId: NW.employerId, capturedAt: '2026-12-07T10:00:00.000Z', source: 'fixture' };
  const { observations, rejected } = fixturesToObservations([
    { ...base, fixtureId: 'a1', type: 'login_result', payload: { result: 'success', signedInEmail: FIRST, email: SECOND } },
    { ...base, fixtureId: 'a2', type: 'my_applications', payload: { pageState: 'loaded', signedInEmail: [FIRST, SECOND], activeApplications: [] } },
    { ...base, fixtureId: 'a3', type: 'confirmation_email', payload: { jobReqId: 'R1', toEmail: FIRST, applicationEmail: SECOND } },
    { ...base, fixtureId: 'a4', type: 'check_error', payload: { code: 'timeout', email: 'not-an-email' } },
    { ...base, fixtureId: 'ok1', type: 'login_result', payload: { result: 'expired', signedInEmail: FIRST, email: ' FIRST@example.test ' } },
    { ...base, fixtureId: 'ok2', type: 'registration_progress', payload: { state: 'verification_pending' } },
  ], { configs: CONFIGS });
  assert.deepEqual(rejected.map((r) => [r.fixtureId, r.reason]), [
    ['a1', 'ambiguous_account'], ['a2', 'ambiguous_account'], ['a3', 'ambiguous_account'], ['a4', 'bad_email'],
  ]);
  assert.ok(!JSON.stringify(rejected).includes('@'));
  assert.equal(observations.find((o) => o.id === 'ok1').email, FIRST);
  assert.equal('email' in observations.find((o) => o.id === 'ok2'), false);
});

test('adapter: an email-less registration fixture pauses when two accounts exist', () => {
  const st = threeRoles().state;
  const { observations } = fixturesToObservations([{ fixtureId: 'r-1', memberId: AVA, employerId: NW.employerId, capturedAt: '2026-12-07T11:00:00.000Z',
    type: 'registration_progress', payload: { state: 'verification_pending' } }], { configs: CONFIGS });
  const acc = run(observations, { state: st });
  assert.ok(Object.values(portal(acc.state).accounts).every((a) => a.account === 'unknown'));
  assert.ok(acc.suggestions.some((s) => s.reason === 'account_ambiguous'));
});

// ================= migration =================

function legacyPortal(fields) {
  return { memberId: AVA, employerId: NW.employerId, portalVerified: true, setup: 'complete', account: 'confirmed', invitationIds: ['inv-1'],
    invitationEmail: FIRST, registrationOffered: true, lastLoginAt: '2026-12-01T00:00:00.000Z', lastDashboardAt: null, needsReview: false, reviewReasons: [], ...fields };
}
function legacyRole(req, email, extra = {}) {
  return { memberId: AVA, employerId: NW.employerId, requisitionId: req, applicationRef: null, applicationEmail: email, jobTitle: 'Analyst',
    receiptConfirmed: true, hasSpecificLink: false, tracking: 'connected', flowStep: 'none', employerStatus: 'In Review', statusSource: 'workday_candidate_home',
    statusObservedAt: '2026-12-01T00:00:00.000Z', lastSuccessfulCheckAt: '2026-12-01T00:00:00.000Z', ascendStage: 'under_review', unreviewedStatus: null,
    needsRefresh: false, refreshReason: null, needsReview: false, reviewReasons: [], manualStage: null, manualMatch: null, lastDashboardAt: null, ...extra };
}
function legacyState(roles, portalFields = {}, seen = []) {
  return { version: 1, portals: { [JSON.stringify([AVA, NW.employerId])]: legacyPortal(portalFields) },
    roles: Object.fromEntries(roles.map((r) => [roleKeyOf(r.memberId, r.employerId, r.requisitionId), r])), alerts: {}, seenObservationIds: seen };
}

test('migration: single-email legacy state keeps its account and its Phase 2 dedup keys', () => {
  const replayed = nw('login', { id: 'old-1', source: 'fixture', result: 'expired' });
  const legacy = legacyState([legacyRole('R1', FIRST), legacyRole('R3', FIRST, { manualStage: 'interview', ascendStage: 'interview' })], {}, [observationScopeKey(replayed)]);
  const copy = clone(legacy);
  const st = migrateState(legacy);
  assert.deepEqual(legacy, copy, 'migration is pure');
  assert.equal(st.version, STATE_VERSION);
  const a = acct(st, FIRST);
  assert.equal(a.account, 'confirmed');
  assert.deepEqual(a.invitationIds, ['inv-1']);
  assert.equal(role(st, 'R1').accountId, a.accountId);
  assert.equal(role(st, 'R3').manualStage, 'interview');
  const acc = run([replayed], { state: legacy }); // applyObservation migrates on its own
  assert.equal(role(acc.state, 'R1').needsRefresh, false, 'pre-migration replay stays a duplicate');
  assert.ok(acc.log.some((l) => l.event === 'duplicate_observation'));
});

test('migration: shared legacy state for two emails is not attributed to either account', () => {
  const st = migrateState(legacyState([legacyRole('R1', FIRST), legacyRole('R2', SECOND)]));
  const a1 = acct(st, FIRST), a2 = acct(st, SECOND);
  for (const a of [a1, a2]) {
    assert.equal(a.account, 'unclear');
    assert.equal(a.setup, 'paused');
    assert.equal(a.lastLoginAt, null);
    assert.ok(a.reviewReasons.includes('legacy_shared_account_state'));
    assert.deepEqual(a.invitationIds, ['inv-1']);
  }
  assert.equal(a1.invitationEmail, FIRST);
  assert.equal(a2.invitationEmail, null);
  assert.equal(role(st, 'R1').employerStatus, 'In Review', 'receipt and status evidence kept');
  const acc = run([nw('login', { result: 'success', email: FIRST })], { state: st });
  assert.equal(acct(acc.state, FIRST).account, 'confirmed');
  assert.equal(acct(acc.state, SECOND).account, 'unclear');
});

test('migration: a legacy dismissal is kept on every account; a role without email is left out of account work', () => {
  const st = migrateState(legacyState([legacyRole('R1', FIRST), legacyRole('R2', SECOND), legacyRole('R7', '')], { setup: 'dismissed', account: 'unknown' }));
  assert.ok(Object.values(portal(st).accounts).every((a) => a.setup === 'dismissed' && a.account === 'unknown'));
  const r7 = role(st, 'R7');
  assert.equal(r7.accountId, null);
  assert.ok(r7.reviewReasons.includes('missing_application_email'));
  const before = clone(r7);
  const acc = run([
    nw('dashboard', { loaded: true, email: FIRST, lists: { active: [row('R7', 'Interview')] } }),
    nw('login', { result: 'expired', email: FIRST }),
  ], { state: st });
  assert.deepEqual(role(acc.state, 'R7'), before);
});

test('migration: fresh and already-migrated states pass through unchanged', () => {
  assert.deepEqual(migrateState(undefined), createState());
  const st = threeRoles().state;
  assert.deepEqual(migrateState(st), st);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { fixturesToObservations } from './workday-fixtures.mjs';
import { applyObservation, createState, defineEmployerConfig, migrateState, roleKeyOf } from './workday-tracking.mjs';

const memberId = 'member-1', employerId = 'example', requisitionId = 'R1';
const observedAt = '2026-12-01T10:00:00.000Z';
const first = 'first@example.test', second = 'second@example.test';
const portalOrigin = 'https://fictional.example';
const configs = { example: defineEmployerConfig({ employerId, portalOrigin, sitePath: '/jobs' }) };
const url = portalOrigin + '/jobs/userHome?Job_Application_ID=A1&sig=temporary';
const roleKey = roleKeyOf(memberId, employerId, requisitionId);
const receipt = { kind: 'receipt', requisitionId, applicationEmail: first, candidateHomeLink: url };
const empty = { kind: 'dashboard', loaded: true, email: first, lists: { active: [] } };
const step = (state, obs, links = {}) => applyObservation(state, { memberId, employerId, observedAt, ...obs }, { configs, links });
const initial = step(createState(), receipt).state;
const fixture = (type, payload, fixtureId = 'f1') => ({ memberId, employerId, capturedAt: observedAt, fixtureId, type, payload });

test('an unknown mailbox cannot edit a role, reject it, clear review or expire its link', () => {
  const start = step(initial, { ...receipt, applicationEmail: second }).state;
  for (const action of [
    { kind: 'manual_decision', decision: 'set_stage', stage: 'offer' },
    { kind: 'manual_decision', decision: 'reject_match' },
    { kind: 'manual_decision', decision: 'clear_review' },
    { kind: 'link_check', result: 'expired' },
    { kind: 'redirect', fromUrl: url, toUrl: portalOrigin + '/jobs' },
  ]) {
    const out = step(start, { ...action, requisitionId, email: second, id: 'edit' });
    assert.deepEqual(out.state.roles, start.roles);
    assert.deepEqual(out.state.seenObservationIds, start.seenObservationIds);
    assert.equal(out.suggestions[0]?.type, 'pause_for_review');
    assert.deepEqual([...out.navigation, ...out.events], []);
  }
});

test('a conflicting receipt cannot consume the other mailbox’s ID before a corrected receipt', () => {
  const start = step(initial, { ...receipt, applicationEmail: second, requisitionId: 'R2' }).state;
  const conflict = step(start, { ...receipt, id: 'retry', applicationEmail: second });
  assert.deepEqual(conflict.state.seenObservationIds, start.seenObservationIds);
  const corrected = step(conflict.state, { ...receipt, id: 'retry', applicationEmail: second, requisitionId: 'R3' });
  assert.equal(Object.keys(corrected.state.roles).length, 3);
});

test('the fixture adapter checks all account fields before using an optional or signed-in address', () => {
  for (const [type, payload] of [
    ['registration_progress', { state: 'verification_pending' }],
    ['applicant_decision', { decision: 'dismiss_setup' }],
    ['my_applications', { pageState: 'loading' }],
    ['link_probe', { result: 'expired', jobReqId: requisitionId }],
    ['confirmation_email', { jobReqId: requisitionId, toEmail: first }],
    ['invitation_email', { invitationId: 'inv1', toEmail: first, portalUrl: url }],
  ]) {
    const batch = fixturesToObservations([fixture(type, { ...payload, email: first, signedInEmail: second })], { configs });
    assert.equal(batch.rejected[0]?.reason, 'ambiguous_account', type);
    assert.deepEqual(batch.observations, []);
  }
  const batch = fixturesToObservations([fixture('link_probe', { jobReqId: requisitionId, signedInEmail: second, result: 'expired' })], { configs });
  assert.equal(batch.observations[0].email, second);
});

test('conflicting receipts cannot substitute a link during dashboard recovery', () => {
  for (const replacement of [url.replace('A1', 'A2'), url.replace('temporary', 'different')]) {
    const batch = fixturesToObservations([first, second].map((toEmail, i) => fixture('confirmation_email',
      { jobReqId: requisitionId, toEmail, candidateHomeLink: i ? replacement : url }, 'f' + i)), { configs });
    const state = batch.observations.reduce((s, obs) => step(s, obs).state, createState());
    assert.equal(batch.links[roleKey], undefined);
    const out = step(state, empty, batch.links);
    assert.deepEqual(out.navigation, []);
    assert.ok(out.state.roles[roleKey].reviewReasons.includes('receipt_email_conflict'));
  }
});

test('recovery checks the original application reference even across batches', () => {
  for (const other of [url.replace('A1', 'A2'), url + '&Job_Application_ID=A2', portalOrigin + '/jobs/userHome']) {
    const out = step(initial, empty, { [roleKey]: other });
    assert.deepEqual(out.navigation, []);
    assert.equal(out.suggestions[0]?.type, 'manual_check');
  }
});

test('all recovery hints identify the account and a repeated loading sequence refreshes once', () => {
  const open = step(initial, empty, { [roleKey]: url });
  const refresh = step(open.state, { ...empty, attempt: 'after_specific_link' });
  const again = step(refresh.state, { ...empty, attempt: 'after_specific_link' });
  const expired = step(initial, { kind: 'link_check', requisitionId, result: 'expired' });
  for (const out of [open, refresh, expired]) assert.equal(out.navigation[0].accountId, initial.roles[roleKey].accountId);
  assert.deepEqual(again.navigation, []);
});

test('unconfirmed input cannot offer setup or consume the ID needed for confirmation', () => {
  const pending = step(createState(), { ...receipt, confirmed: false, id: 'mail' });
  assert.deepEqual(pending.state, createState());
  assert.deepEqual([...pending.events, ...pending.navigation], []);
  const confirmed = step(pending.state, { ...receipt, confirmed: true, id: 'mail' });
  assert.equal(confirmed.state.roles[roleKey].receiptConfirmed, true);
});

test('legacy mailbox casing is normalized once and a missing mailbox cannot inherit another role’s account', () => {
  const old = { version: 1, roles: {}, portals: {} };
  for (const [req, email] of [['R1', ' FIRST@example.test '], ['R2', first], ['R3', '  ']]) {
    old.roles[roleKeyOf(memberId, employerId, req)] = { ...initial.roles[roleKey], requisitionId: req, applicationEmail: email };
  }
  const state = migrateState(old);
  const accounts = Object.values(state.portals)[0].accounts;
  assert.equal(Object.keys(accounts).length, 1);
  assert.equal(state.roles[roleKey].accountId, accounts.a1.accountId);
  assert.equal(state.roles[roleKeyOf(memberId, employerId, 'R3')].accountId, null);
  const dismissed = step(state, { kind: 'manual_decision', decision: 'dismiss_setup', requisitionId: 'R3' });
  assert.deepEqual(Object.values(dismissed.state.portals)[0].accounts, accounts);
});

test('rejected, unconfirmed and other-mailbox receipts cannot hide a valid dashboard row', () => {
  const dashboard = fixture('my_applications', { pageState: 'loaded', signedInEmail: first,
    activeApplications: [{ jobReqId: 'A1', status: 'Submitted' }] });
  for (const fields of [{ toEmail: second }, { toEmail: first, confirmed: false }, { toEmail: first, applicationEmail: second }]) {
    const batch = fixturesToObservations([dashboard, fixture('confirmation_email',
      { jobReqId: requisitionId, candidateHomeLink: url, ...fields }, 'f2')], { configs });
    assert.equal(batch.droppedRows, 0);
    assert.equal(batch.observations[0].lists.active[0].requisitionId, 'A1');
  }
});

test('redirect diagnostics omit private query names and reject an unverified starting point', () => {
  for (const fromUrl of [url + '&first%40example.test=1', url.replace('fictional.', 'other.')]) {
    const out = step(initial, { kind: 'redirect', requisitionId, fromUrl, toUrl: url });
    assert.equal(out.state.roles[roleKey].flowStep, 'halted');
    assert.doesNotMatch(JSON.stringify([out.log, out.suggestions]), /@|temporary/);
  }
});

test('a generic link does not replace an application link and a mismatched employer cannot offer setup', () => {
  const generic = step(createState(), { ...receipt, candidateHomeLink: portalOrigin + '/jobs/userHome' });
  assert.equal(generic.state.roles[roleKey].hasSpecificLink, false);
  assert.equal(generic.navigation[0].linkKind, 'generic_fallback');
  const wrong = applyObservation(createState(), { memberId, employerId: 'other', observedAt, ...receipt },
    { configs: { other: configs.example } });
  assert.deepEqual(wrong.navigation, []);
  assert.deepEqual(wrong.state, createState());
});

test('the adapter keeps private URLs out of durable title and status fields', () => {
  const batch = fixturesToObservations([
    fixture('confirmation_email', { toEmail: first, jobReqId: requisitionId, jobTitle: url }),
    fixture('my_applications', { pageState: 'loaded', signedInEmail: first,
      activeApplications: [{ jobReqId: requisitionId, status: 'Review ' + url }] }, 'f2'),
    fixture('candidate_tasks', { items: [{ category: 'task', id: 'task1', jobReqId: requisitionId, title: url }] }, 'f3'),
  ], { configs });
  assert.deepEqual(batch.observations, []);
  assert.deepEqual(batch.rejected.map(r => r.reason), ['url_in_text', 'url_in_text', 'url_in_text']);
  assert.doesNotMatch(JSON.stringify(batch.rejected), /temporary/);
});

test('opened link expires: generic sign-in allows one scoped refresh, then one manual check', () => {
  const otherKey = roleKeyOf(memberId, employerId, 'R2');
  const start = step(initial, { ...receipt, requisitionId: 'R2', applicationEmail: second,
    candidateHomeLink: url.replace('A1', 'A2') }).state;
  const other = structuredClone(start.roles[otherKey]);
  const accountId = start.roles[roleKey].accountId;
  const links = { [roleKey]: url };
  const opened = step(start, empty, links);
  assert.equal(opened.navigation[0].linkKind, 'application_specific');
  const probe = { kind: 'link_check', requisitionId, email: first, result: 'expired' };
  const expired = step(opened.state, probe);
  assert.equal(expired.navigation.length, 1);
  assert.equal(expired.navigation[0].linkKind, 'generic_fallback');
  assert.equal(expired.navigation[0].requiresUserAcceptance, true);
  assert.equal(expired.navigation[0].accountId, accountId);
  assert.equal(expired.navigation[0].url, portalOrigin + '/jobs/userHome');
  const repeated = step(expired.state, probe);
  assert.deepEqual(repeated.navigation, []);
  const login = { kind: 'login', via: 'generic', result: 'success', email: first };
  const signed = step(repeated.state, login);
  const refresh = step(signed.state, { ...empty, attempt: 'initial' }, links);
  assert.deepEqual(refresh.navigation.map(n => n.type), ['refresh_candidate_home']);
  assert.equal(refresh.navigation[0].accountId, accountId);
  assert.equal(refresh.navigation[0].requisitionId, requisitionId);
  const again = step(refresh.state, empty, links);
  assert.deepEqual(again.navigation, []);
  const check = step(again.state, { ...empty, attempt: 'after_refresh' }, links);
  assert.equal(check.state.roles[roleKey].tracking, 'match_unverified');
  assert.deepEqual(check.suggestions.map(x => x.type), ['manual_check']);
  assert.equal(check.suggestions[0].neverReapply, true);
  assert.deepEqual(check.navigation, []);
  for (const attempt of ['initial', 'after_specific_link', 'after_refresh']) {
    const replay = step(check.state, { ...empty, attempt }, links);
    assert.deepEqual(replay.navigation, []);
    assert.deepEqual(replay.suggestions, []);
    assert.deepEqual(replay.state.roles[otherKey], other);
  }
});

test('a different mailbox cannot expire or resume the opened role', () => {
  const start = step(initial, { ...receipt, requisitionId: 'R2', applicationEmail: second,
    candidateHomeLink: url.replace('A1', 'A2') }).state;
  const opened = step(start, empty, { [roleKey]: url });
  const wrong = step(opened.state, { kind: 'link_check', requisitionId, email: second, result: 'expired' });
  assert.deepEqual(wrong.navigation, []);
  assert.deepEqual(wrong.state.roles, opened.state.roles);
  const expired = step(opened.state, { kind: 'link_check', requisitionId, result: 'expired' });
  const signed = step(expired.state, { kind: 'login', email: second, result: 'success', via: 'generic' });
  const dashboard = step(signed.state, { ...empty, email: second });
  assert.deepEqual(dashboard.state.roles[roleKey], expired.state.roles[roleKey]);
  assert.ok(dashboard.navigation.every(n => n.accountId === start.roles[roleKeyOf(memberId, employerId, 'R2')].accountId));
});

test('expiration after a refresh or a halted redirect cannot reset that guard', () => {
  const open = step(initial, empty, { [roleKey]: url });
  const refreshed = step(open.state, { ...empty, attempt: 'after_specific_link' });
  const halted = step(open.state, { kind: 'redirect', requisitionId, fromUrl: url, toUrl: portalOrigin + '/jobs' });
  for (const [state, expected] of [[refreshed.state, 'refreshed'], [halted.state, 'halted']]) {
    assert.equal(state.roles[roleKey].flowStep, expected);
    const expired = step(state, { kind: 'link_check', requisitionId, result: 'expired' });
    assert.equal(expired.state.roles[roleKey].flowStep, expected);
    assert.deepEqual(step(expired.state, empty, { [roleKey]: url }).navigation, []);
  }
});

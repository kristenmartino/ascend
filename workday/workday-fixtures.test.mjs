// workday-fixtures.test.mjs — Phase 2 item 3. Fictional intercepted fixtures only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixturesToObservations } from './workday-fixtures.mjs';
import { applyObservation, createState, defineEmployerConfig, roleKeyOf, findPersistenceViolations, PORTAL_MATCH_UNVERIFIED, roleView } from './workday-tracking.mjs';

const NW = defineEmployerConfig({
  employerId: 'emp-northwind', portalOrigin: 'https://northwind.wd5.myworkdayjobs.example', sitePath: '/NorthwindCareers',
  statusMap: { 'Application Received': 'applied', 'In Review': 'under_review', 'Assessment': 'assessment', 'Interview': 'interview' },
});
const CH = defineEmployerConfig({
  employerId: 'emp-contoso', portalOrigin: 'https://contoso.wd1.myworkdayjobs.example', sitePath: '/External', candidateHomePath: '/candidateHome',
  statusMap: { 'Submitted': 'applied', 'Screen': 'under_review', 'Interview Scheduled': 'interview' },
});
const CONFIGS = { [NW.employerId]: NW, [CH.employerId]: CH };
const AVA = 'm-ava', EMAIL = 'ava.fiction@example.test';
const SECRET = 'TOKEN-fx-71aa';
const NW_REQ = 'R-1042', NW_APP = 'JA-7731-NW';
const CH_REQ = 'JR-5530', CH_APP = 'APP-0042-CH';
const NW_LINK = `https://northwind.wd5.myworkdayjobs.example/NorthwindCareers/userHome?Job_Application_ID=${NW_APP}&t=${SECRET}`;
const CH_LINK = `https://contoso.wd1.myworkdayjobs.example/External/candidateHome?Job_Application_ID=${CH_APP}&sig=${SECRET}`;

let n = 0;
const fx = (employerId, type, payload, extra = {}) => ({
  fixtureId: `fx-${++n}`, memberId: AVA, employerId, capturedAt: new Date(Date.UTC(2026, 11, 5, 8, n)).toISOString(),
  source: 'fixture', type, payload, ...extra,
});

function reduce(observations, links) {
  const acc = { state: createState(), events: [], alerts: [], suggestions: [], navigation: [], log: [] };
  for (const o of observations) {
    const r = applyObservation(acc.state, o, { configs: CONFIGS, links });
    acc.state = r.state;
    for (const k of ['events', 'alerts', 'suggestions', 'navigation', 'log']) acc[k].push(...r[k]);
  }
  return acc;
}
function assertNoLeak(label, value) {
  const text = JSON.stringify(value);
  assert.ok(!text.includes(SECRET), `${label}: token leaked`);
  assert.ok(!text.includes('myworkdayjobs'), `${label}: portal URL leaked`);
  assert.deepEqual(findPersistenceViolations(value), [], label);
}

function scenario() {
  return [
    fx(NW.employerId, 'confirmation_email', { jobReqId: NW_REQ, jobTitle: 'Data Analyst', toEmail: EMAIL, candidateHomeLink: NW_LINK, sessionCookie: 'wd-sess=abc', password: 'hunter2' }),
    fx(CH.employerId, 'confirmation_email', { jobReqId: CH_REQ, jobTitle: 'Data Analyst', toEmail: EMAIL, candidateHomeLink: CH_LINK }),
    fx(NW.employerId, 'account_probe', { accountState: 'existing', email: EMAIL }),
    fx(NW.employerId, 'login_result', { result: 'success', signedInEmail: EMAIL, via: 'generic', sessionToken: SECRET }),
    fx(NW.employerId, 'my_applications', { pageState: 'loaded', signedInEmail: EMAIL, attempt: 'initial', activeApplications: [], inactiveApplications: [] }),
    // Row carrying only the application id (as jobReqId) must be dropped, not matched.
    fx(NW.employerId, 'my_applications', { pageState: 'loaded', signedInEmail: EMAIL, attempt: 'after_specific_link', activeApplications: [{ jobReqId: NW_APP, status: 'In Review' }] }),
    fx(NW.employerId, 'my_applications', { pageState: 'loaded', signedInEmail: EMAIL, attempt: 'after_refresh', activeApplications: [{ jobReqId: NW_REQ, jobTitle: 'Data Analyst', status: 'In Review', applicationId: NW_APP }] }),
    fx(NW.employerId, 'candidate_tasks', { items: [
      { id: 't-1', category: 'Task', jobReqId: NW_REQ, dueDate: '2026-12-20' },
      { id: 't-2', category: 'Assessment', jobReqId: NW_REQ },
      { id: 't-3', category: 'Interview', jobReqId: NW_REQ, dueDate: '2026-12-22' },
    ] }),
    fx(CH.employerId, 'account_probe', { accountState: 'none', email: EMAIL }),
    fx(CH.employerId, 'registration_progress', { state: 'verification_pending' }),
    fx(CH.employerId, 'login_result', { result: 'success', signedInEmail: EMAIL }),
    fx(CH.employerId, 'my_applications', { pageState: 'loaded', signedInEmail: EMAIL, attempt: 'after_refresh', activeApplications: [] }),
  ];
}

test('two-employer fixture run: adapter output drives the reducer end to end', () => {
  const { observations, links, rejected, droppedRows } = fixturesToObservations(scenario(), { configs: CONFIGS });
  assert.deepEqual(rejected, []);
  assert.equal(droppedRows, 1);
  assert.equal(links[roleKeyOf(AVA, NW.employerId, NW_REQ)], NW_LINK);
  const acc = reduce(observations, links);
  const nwRole = acc.state.roles[roleKeyOf(AVA, NW.employerId, NW_REQ)];
  const chRole = acc.state.roles[roleKeyOf(AVA, CH.employerId, CH_REQ)];
  assert.equal(nwRole.tracking, 'connected');
  assert.equal(nwRole.applicationRef, NW_APP);
  assert.equal(nwRole.requisitionId, NW_REQ);
  assert.equal(nwRole.ascendStage, 'under_review');
  assert.deepEqual(acc.alerts.map((a) => a.kind), ['new_task', 'new_assessment', 'interview_request']);
  assert.equal(chRole.tracking, 'match_unverified');
  assert.equal(roleView(chRole).label, PORTAL_MATCH_UNVERIFIED);
  assert.ok(acc.navigation.some((n) => n.url === NW_LINK && n.sameSession)); // link travels only on the transient channel
  assertNoLeak('persisted', { state: acc.state, events: acc.events, alerts: acc.alerts, log: acc.log });
  assert.ok(!JSON.stringify(acc.log).includes('@'));
});

test('adapter drops non-allow-listed fields such as cookies, passwords and tokens', () => {
  const { observations } = fixturesToObservations(scenario(), { configs: CONFIGS });
  const text = JSON.stringify(observations);
  assert.ok(!text.includes('hunter2'));
  assert.ok(!text.includes('wd-sess'));
  assert.ok(!observations.some((o) => 'sessionToken' in o || 'password' in o || 'sessionCookie' in o || 'applicationId' in o));
});

test('replaying the same fixtures is idempotent through the reducer', () => {
  const { observations, links } = fixturesToObservations(scenario(), { configs: CONFIGS });
  const once = reduce(observations, links);
  const again = { ...once };
  for (const o of observations) {
    const r = applyObservation(again.state, o, { configs: CONFIGS, links });
    assert.equal(r.events.length + r.alerts.length + r.suggestions.length + r.navigation.length, 0);
    again.state = r.state;
  }
  assert.deepEqual(again.state, once.state);
});

test('application id is never used as a requisition, regardless of fixture order', () => {
  const dash = fx(NW.employerId, 'my_applications', { pageState: 'loaded', signedInEmail: EMAIL, activeApplications: [{ jobReqId: NW_APP, status: 'In Review' }] });
  const receipt = fx(NW.employerId, 'confirmation_email', { jobReqId: NW_REQ, toEmail: EMAIL, candidateHomeLink: NW_LINK });
  const { observations, droppedRows } = fixturesToObservations([dash, receipt], { configs: CONFIGS });
  assert.equal(droppedRows, 1);
  assert.deepEqual(observations[0].lists.active, []);
  const same = fixturesToObservations([fx(NW.employerId, 'confirmation_email', { jobReqId: NW_APP, toEmail: EMAIL, candidateHomeLink: NW_LINK })], { configs: CONFIGS });
  assert.deepEqual(same.rejected.map((r) => r.reason), ['requisition_equals_application_ref']);
});

test('malformed inputs are rejected with codes only and do not stop the batch', () => {
  const good = fx(NW.employerId, 'confirmation_email', { jobReqId: NW_REQ, toEmail: EMAIL });
  const bad = [
    null,
    'string fixture',
    { ...fx(NW.employerId, 'login_result', { result: 'success', signedInEmail: EMAIL }), fixtureId: undefined },
    { ...fx(NW.employerId, 'login_result', { result: 'success', signedInEmail: EMAIL }), memberId: '' },
    { ...fx(NW.employerId, 'login_result', { result: 'success', signedInEmail: EMAIL }), capturedAt: 'yesterday' },
    { ...fx(NW.employerId, 'login_result', { result: 'success', signedInEmail: EMAIL }), source: 'https://evil.example' },
    fx(NW.employerId, 'portal_scrape', {}),
    fx(NW.employerId, 'login_result', null),
    fx(NW.employerId, 'confirmation_email', { toEmail: EMAIL }),
    fx(NW.employerId, 'confirmation_email', { jobReqId: NW_REQ, toEmail: 'not-an-email' }),
    fx(NW.employerId, 'confirmation_email', { jobReqId: NW_REQ, toEmail: EMAIL, candidateHomeLink: 42 }),
    fx(NW.employerId, 'login_result', { result: 'maybe' }),
    fx(NW.employerId, 'login_result', { result: 'success' }),
    fx(NW.employerId, 'my_applications', { pageState: 'loaded', signedInEmail: EMAIL }),
    fx(NW.employerId, 'my_applications', { pageState: 'loaded', signedInEmail: EMAIL, activeApplications: 'R-1042' }),
    fx(NW.employerId, 'my_applications', { pageState: 'weird' }),
    fx(NW.employerId, 'candidate_tasks', { items: [{ id: 't-9', category: 'Quiz', jobReqId: NW_REQ }] }),
    fx(NW.employerId, 'candidate_tasks', { items: [{ id: 't-9', category: 'Task', jobReqId: NW_REQ, dueDate: 'soon' }] }),
    fx(NW.employerId, 'invitation_email', { invitationId: 'inv-1', toEmail: EMAIL }),
    fx(NW.employerId, 'applicant_decision', { decision: 'auto_reply' }),
    fx(NW.employerId, 'account_probe', { accountState: 'maybe' }),
  ];
  const { observations, rejected } = fixturesToObservations([good, ...bad], { configs: CONFIGS });
  assert.equal(observations.length, 1);
  assert.equal(rejected.length, bad.length);
  for (const r of rejected) {
    assert.deepEqual(Object.keys(r).sort(), ['fixtureId', 'index', 'reason']);
    assert.match(r.reason, /^[a-z_]+$/);
  }
  assertNoLeak('rejected', rejected);
  assert.ok(!JSON.stringify(rejected).includes('@'));
  assert.deepEqual(fixturesToObservations('nope').rejected.map((r) => r.reason), ['fixtures_not_array']);
});

test('malformed rows are dropped without dropping the dashboard; loading page draws no conclusion', () => {
  const { observations } = fixturesToObservations([
    fx(NW.employerId, 'my_applications', { pageState: 'loaded', signedInEmail: EMAIL, activeApplications: [null, { status: 'In Review' }, { jobReqId: NW_REQ, status: 7 }, { jobReqId: NW_REQ, status: 'Interview' }] }),
    fx(NW.employerId, 'my_applications', { pageState: 'loading' }),
  ], { configs: CONFIGS });
  assert.deepEqual(observations[0].lists.active, [{ requisitionId: NW_REQ, status: 'Interview', title: null }]);
  assert.equal(observations[1].loaded, false);
});

test('unverified confirmation link still reaches the reducer, which stops for manual review', () => {
  const spoof = 'https://northwind-careers.example/NorthwindCareers/userHome?Job_Application_ID=X';
  const { observations, links, rejected } = fixturesToObservations([fx(NW.employerId, 'confirmation_email', { jobReqId: NW_REQ, toEmail: EMAIL, candidateHomeLink: spoof })], { configs: CONFIGS });
  assert.deepEqual(rejected, []);
  assert.deepEqual(links, {});
  const acc = reduce(observations, links);
  assert.equal(acc.navigation.length, 0);
  assert.ok(acc.suggestions.some((s) => s.type === 'manual_check'));
});

test('adapter is pure: input fixtures are not mutated', () => {
  const input = scenario();
  const copy = structuredClone(input);
  fixturesToObservations(input, { configs: CONFIGS });
  assert.deepEqual(input, copy);
});

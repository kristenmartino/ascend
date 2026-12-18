// workday-tracking.test.mjs — fictional fixtures only. Run: node --test workday-tracking.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyObservation, createState, defineEmployerConfig, verifyDestination, preservesApplicationContext,
  roleKeyOf, roleView, findPersistenceViolations, safeCandidateHomeLink, PORTAL_MATCH_UNVERIFIED,
} from './workday-tracking.mjs';

// ---------- fictional fixtures (two employers, different portal configs and labels) ----------

const NW = defineEmployerConfig({
  employerId: 'emp-northwind', displayName: 'Northwind Freight (fictional)',
  portalOrigin: 'https://northwind.wd5.myworkdayjobs.example', sitePath: '/NorthwindCareers',
  statusMap: { 'Application Received': 'applied', 'In Review': 'under_review', 'Assessment': 'assessment',
    'Interview': 'interview', 'Offer': 'offer', 'Not Selected': 'closed' },
});
const CH = defineEmployerConfig({
  employerId: 'emp-contoso', displayName: 'Contoso Health (fictional)',
  portalOrigin: 'https://contoso.wd1.myworkdayjobs.example', sitePath: '/External', candidateHomePath: '/candidateHome',
  statusMap: { 'Submitted': 'applied', 'Screen': 'under_review', 'Candidate Assessment': 'assessment',
    'Interview Scheduled': 'interview', 'No Longer Under Consideration': 'closed' },
});
const CONFIGS = { [NW.employerId]: NW, [CH.employerId]: CH };

const AVA = 'm-ava', BEN = 'm-ben';
const AVA_EMAIL = 'ava.fiction@example.test', BEN_EMAIL = 'ben.fiction@example.test';
const NW_REQ = 'R-1042', NW_APP = 'JA-7731-NW', SECRET = 'TOKEN-ava-9f3c';
const NW_LINK = `https://northwind.wd5.myworkdayjobs.example/NorthwindCareers/userHome?Job_Application_ID=${NW_APP}&t=${SECRET}`;
const CH_REQ = 'JR-5530', CH_APP = 'APP-0042-CH';
const CH_LINK = `https://contoso.wd1.myworkdayjobs.example/External/candidateHome?Job_Application_ID=${CH_APP}&sig=${SECRET}`;

let clock = 0;
const at = () => new Date(Date.UTC(2026, 11, 1, 12, clock++)).toISOString();
const obs = (kind, fields) => ({ kind, observedAt: at(), ...fields });
const nw = (kind, f = {}) => obs(kind, { memberId: AVA, employerId: NW.employerId, ...f });
const ch = (kind, f = {}) => obs(kind, { memberId: AVA, employerId: CH.employerId, ...f });
const row = (requisitionId, status, title = 'Data Analyst') => ({ requisitionId, status, title });

function run(list, { state = createState(), links = {} } = {}) {
  const acc = { events: [], alerts: [], suggestions: [], navigation: [], log: [], state };
  for (const o of list) {
    const r = applyObservation(acc.state, o, { configs: CONFIGS, links });
    acc.state = r.state;
    for (const k of ['events', 'alerts', 'suggestions', 'navigation', 'log']) acc[k].push(...r[k]);
  }
  return acc;
}
const roleOf = (st, m, e, r) => st.roles[roleKeyOf(m, e, r)];
const types = (arr) => arr.map((x) => x.type);
const FORBIDDEN_ACTIONS = /submit|apply|reapply|create_account|register_now|reply|schedule|complete_task|withdraw/;
function assertNoSideEffects(acc) {
  for (const x of [...acc.suggestions, ...acc.navigation]) assert.doesNotMatch(x.type, FORBIDDEN_ACTIONS);
  for (const s of acc.suggestions) assert.equal(s.requiresUserAction, true);
  for (const e of acc.events) assert.doesNotMatch(e.type, /(^|_)(receipt|submission|count|credit|hold)(_|$)/);
}
function assertPrivate(acc) {
  const persisted = { state: acc.state, events: acc.events, alerts: acc.alerts, log: acc.log };
  assert.deepEqual(findPersistenceViolations(persisted), []);
  const text = JSON.stringify(persisted);
  assert.ok(!text.includes(SECRET), 'token leaked');
  assert.ok(!text.includes('myworkdayjobs'), 'portal URL leaked');
  assert.ok(!JSON.stringify(acc.log).includes('@'), 'email in log');
}

const nwReceipt = (f = {}) => nw('receipt', { requisitionId: NW_REQ, applicationEmail: AVA_EMAIL, jobTitle: 'Data Analyst', candidateHomeLink: NW_LINK, ...f });
const chReceipt = (f = {}) => ch('receipt', { requisitionId: CH_REQ, applicationEmail: AVA_EMAIL, jobTitle: 'Data Analyst', candidateHomeLink: CH_LINK, ...f });
const nwLinks = { [roleKeyOf(AVA, NW.employerId, NW_REQ)]: NW_LINK };

// ---------- detection and destination ----------

test('verified application-specific link is offered as transient navigation with context intact', () => {
  const acc = run([nwReceipt()]);
  const role = roleOf(acc.state, AVA, NW.employerId, NW_REQ);
  assert.equal(role.hasSpecificLink, true);
  assert.equal(role.applicationRef, NW_APP);
  assert.notEqual(role.applicationRef, role.requisitionId);
  assert.deepEqual(types(acc.suggestions), ['offer_portal_setup']);
  assert.equal(acc.navigation[0].url, NW_LINK);
  assert.equal(acc.navigation[0].linkKind, 'application_specific');
  assert.equal(acc.navigation[0].requiresUserAcceptance, true);
  assert.equal(new URL(acc.navigation[0].url).searchParams.get('Job_Application_ID'), NW_APP);
  assertPrivate(acc);
});

test('unverified destinations stop for manual check with no navigation', () => {
  for (const bad of [
    'https://northwind.wd5.myworkdayjobs.example.evil.test/NorthwindCareers/userHome',
    'http://northwind.wd5.myworkdayjobs.example/NorthwindCareers/userHome',
    'https://northwind.wd5.myworkdayjobs.example/OtherSite/userHome',
    'not a url',
  ]) {
    const acc = run([nwReceipt({ candidateHomeLink: bad })]);
    assert.equal(acc.navigation.length, 0, bad);
    assert.ok(acc.suggestions.some((s) => s.type === 'manual_check' && s.reason.startsWith('destination_unverified')), bad);
  }
  assert.equal(verifyDestination(NW_LINK, CH).ok, false); // a valid link for one employer is not valid for another
});

test('receipt without a specific link falls back to the generic portal', () => {
  const acc = run([nwReceipt({ candidateHomeLink: undefined })]);
  assert.equal(acc.navigation[0].linkKind, 'generic_fallback');
  assert.equal(acc.navigation[0].url, safeCandidateHomeLink(NW));
});

test('redirects must keep every original parameter on the verified host', () => {
  const kept = NW_LINK.replace('/userHome', '/userHome/applications') + '&lang=en';
  assert.equal(preservesApplicationContext(NW_LINK, kept, NW).ok, true);
  const dropped = 'https://northwind.wd5.myworkdayjobs.example/NorthwindCareers/userHome';
  assert.deepEqual(preservesApplicationContext(NW_LINK, dropped, NW), { ok: false, reason: 'dropped_param:Job_Application_ID' });
  const acc = run([nwReceipt(), nw('redirect', { requisitionId: NW_REQ, fromUrl: NW_LINK, toUrl: dropped })]);
  assert.equal(roleOf(acc.state, AVA, NW.employerId, NW_REQ).flowStep, 'halted');
  assert.ok(acc.suggestions.some((s) => s.reason === 'navigation_halted:dropped_param:Job_Application_ID'));
  assertPrivate(acc);
});

test('careers page alone does not offer setup without an accepted application', () => {
  const acc = run([nw('careers_page', { portalUrl: safeCandidateHomeLink(NW) })]);
  assert.equal(acc.suggestions.length, 0);
  assert.ok(acc.log.some((l) => l.event === 'portal_detected_no_receipt'));
});

test('unknown employer configuration asks for a manual check', () => {
  const acc = run([obs('receipt', { memberId: AVA, employerId: 'emp-unknown', requisitionId: 'X', applicationEmail: AVA_EMAIL })]);
  assert.deepEqual(types(acc.suggestions), ['manual_check']);
  assert.deepEqual(acc.state.roles, {});
});

// ---------- empty dashboard after generic login (Northwind) ----------

test('generic login, empty list, specific link in same session, one refresh, then exact requisition connects', () => {
  const acc = run([
    nwReceipt(),
    nw('account_status', { status: 'existing', email: AVA_EMAIL }),
    nw('login', { result: 'success', email: AVA_EMAIL, via: 'generic' }),
  ], { links: nwLinks });
  let role = roleOf(acc.state, AVA, NW.employerId, NW_REQ);
  assert.equal(role.tracking, 'unverified', 'login alone must not connect');

  const step1 = run([nw('dashboard', { loaded: true, email: AVA_EMAIL, attempt: 'initial', lists: { active: [], inactive: [] } })], { state: acc.state, links: nwLinks });
  assert.deepEqual(step1.navigation.map((n) => [n.type, n.sameSession, n.linkKind]), [['open_url', true, 'application_specific']]);
  assert.equal(new URL(step1.navigation[0].url).searchParams.get('t'), SECRET); // link handed over intact, transiently

  const step2 = run([nw('dashboard', { loaded: true, email: AVA_EMAIL, attempt: 'after_specific_link', lists: { active: [] } })], { state: step1.state, links: nwLinks });
  assert.deepEqual(types(step2.navigation), ['refresh_candidate_home']);

  // Row whose id equals the application ref (not the requisition) must not match.
  const decoy = run([nw('dashboard', { loaded: true, email: AVA_EMAIL, attempt: 'after_specific_link', lists: { active: [row(NW_APP, 'In Review')] } })], { state: step2.state });
  assert.equal(roleOf(decoy.state, AVA, NW.employerId, NW_REQ).tracking, 'unverified');

  const step3 = run([nw('dashboard', { loaded: true, email: AVA_EMAIL, attempt: 'after_refresh', lists: { active: [row(NW_REQ, 'In Review')], inactive: [] } })], { state: decoy.state });
  role = roleOf(step3.state, AVA, NW.employerId, NW_REQ);
  assert.equal(role.tracking, 'connected');
  assert.equal(role.employerStatus, 'In Review');
  assert.equal(role.ascendStage, 'under_review');
  assert.deepEqual(types(step3.events), ['tracking_connected', 'status_changed']);
  for (const a of [acc, step1, step2, decoy, step3]) { assertPrivate(a); assertNoSideEffects(a); }
});

test('dashboard that stays empty ends at portal-match-unverified with receipt preserved', () => {
  const acc = run([
    nwReceipt(),
    nw('login', { result: 'success', email: AVA_EMAIL }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, attempt: 'initial', lists: { active: [] } }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, attempt: 'after_specific_link', lists: { active: [] } }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, attempt: 'after_refresh', lists: { active: [] } }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, attempt: 'initial', lists: { active: [] } }), // later retry: no loop
  ], { links: nwLinks });
  const role = roleOf(acc.state, AVA, NW.employerId, NW_REQ);
  assert.equal(role.tracking, 'match_unverified');
  assert.equal(role.receiptConfirmed, true);
  assert.equal(role.ascendStage, null);
  assert.equal(roleView(role).label, PORTAL_MATCH_UNVERIFIED);
  assert.equal(types(acc.navigation).filter((t) => t === 'refresh_candidate_home').length, 1);
  assert.equal(acc.events.filter((e) => e.type === 'portal_match_unverified').length, 1);
  assert.ok(acc.suggestions.some((s) => s.type === 'manual_check' && s.neverReapply));
  assertNoSideEffects(acc);
});

test('expired specific link: generic fallback, refresh skips straight to refresh step', () => {
  const acc = run([
    nwReceipt(),
    nw('link_check', { requisitionId: NW_REQ, result: 'expired' }),
    nw('login', { result: 'success', email: AVA_EMAIL, via: 'generic' }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, attempt: 'initial', lists: { active: [] } }),
  ], { links: nwLinks });
  assert.ok(acc.navigation.some((n) => n.linkKind === 'generic_fallback' && n.url === safeCandidateHomeLink(NW)));
  assert.equal(acc.navigation.at(-1).type, 'refresh_candidate_home');
  assert.equal(roleOf(acc.state, AVA, NW.employerId, NW_REQ).tracking, 'unverified');
});

test('same title with a different requisition does not match; duplicate differing rows are ambiguous', () => {
  const sameTitle = run([
    nwReceipt(), nw('login', { result: 'success', email: AVA_EMAIL }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, attempt: 'after_refresh', lists: { active: [row('R-9999', 'In Review', 'Data Analyst')] } }),
  ]);
  const r1 = roleOf(sameTitle.state, AVA, NW.employerId, NW_REQ);
  assert.equal(r1.tracking, 'match_unverified');
  assert.deepEqual(r1.reviewReasons, ['same_title_different_requisition']);

  const ambiguous = run([
    nwReceipt(), nw('login', { result: 'success', email: AVA_EMAIL }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, lists: { active: [row(NW_REQ, 'In Review')], inactive: [row(NW_REQ, 'Not Selected')] } }),
  ]);
  const r2 = roleOf(ambiguous.state, AVA, NW.employerId, NW_REQ);
  assert.equal(r2.tracking, 'match_unverified');
  assert.equal(r2.employerStatus, null);
  assertNoSideEffects(ambiguous);
});

test('requisition appearing only in the inactive list still connects', () => {
  const acc = run([nwReceipt(), nw('login', { result: 'success', email: AVA_EMAIL }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, lists: { active: [], inactive: [row(NW_REQ, 'Not Selected')] } })]);
  const role = roleOf(acc.state, AVA, NW.employerId, NW_REQ);
  assert.equal(role.tracking, 'connected');
  assert.equal(role.ascendStage, 'closed');
});

test('dashboard not loaded or under a different email draws no conclusion', () => {
  const acc = run([nwReceipt(), nw('login', { result: 'success', email: AVA_EMAIL }),
    nw('dashboard', { loaded: false, email: AVA_EMAIL }),
    nw('dashboard', { loaded: true, email: 'someone.else@example.test', attempt: 'after_refresh', lists: { active: [row(NW_REQ, 'In Review')] } })]);
  assert.equal(roleOf(acc.state, AVA, NW.employerId, NW_REQ).tracking, 'unverified');
  assert.ok(types(acc.suggestions).includes('wait_for_dashboard'));
  assert.ok(acc.state.portals[JSON.stringify([AVA, NW.employerId])].reviewReasons.includes('dashboard_email_mismatch'));
});

// ---------- accounts and setup boundary ----------

test('provisioned and existing accounts get activation and sign-in offers; unclear pauses', () => {
  const prov = run([chReceipt(), ch('account_status', { status: 'provisioned', email: AVA_EMAIL })]);
  assert.equal(prov.suggestions.at(-1).type, 'offer_activation');
  const exist = run([chReceipt(), ch('account_status', { status: 'existing', email: AVA_EMAIL })]);
  assert.equal(exist.suggestions.at(-1).type, 'offer_sign_in');
  const unclear = run([chReceipt(), ch('account_status', { status: 'unknown' })]);
  assert.equal(unclear.suggestions.at(-1).type, 'pause_for_review');
  const conflict = run([chReceipt(), ch('account_status', { status: 'existing', email: AVA_EMAIL }), ch('account_status', { status: 'none', email: AVA_EMAIL })]);
  assert.equal(conflict.state.portals[JSON.stringify([AVA, CH.employerId])].account, 'unclear');
});

test('registration is offered once, prefilled, and an offer is never evidence of an account', () => {
  const acc = run([
    chReceipt(),
    ch('account_status', { status: 'none', email: AVA_EMAIL }),
    ch('account_status', { status: 'none', email: AVA_EMAIL }),            // retry
    ch('registration', { result: 'reported_complete' }),                    // applicant says done; no evidence yet
  ]);
  const offers = acc.suggestions.filter((s) => s.type === 'offer_registration');
  assert.equal(offers.length, 1);
  assert.equal(offers[0].prefillEmail, AVA_EMAIL);
  assert.deepEqual(offers[0].applicantHandles, ['password', 'terms', 'verification']);
  const portal = acc.state.portals[JSON.stringify([AVA, CH.employerId])];
  assert.equal(portal.account, 'none');
  assert.equal(roleOf(acc.state, AVA, CH.employerId, CH_REQ).tracking, 'unverified');

  const interrupted = run([ch('registration', { result: 'verification_pending' })], { state: acc.state });
  assert.equal(interrupted.state.portals[JSON.stringify([AVA, CH.employerId])].account, 'verification_pending');
  assert.equal(interrupted.suggestions.at(-1).type, 'resume_setup');

  const done = run([ch('login', { result: 'success', email: AVA_EMAIL, via: 'generic' })], { state: interrupted.state });
  assert.equal(done.state.portals[JSON.stringify([AVA, CH.employerId])].account, 'confirmed');
  assert.equal(roleOf(done.state, AVA, CH.employerId, CH_REQ).tracking, 'unverified');
  assertNoSideEffects(acc);
});

test('applicant can dismiss and later resume setup', () => {
  const acc = run([
    chReceipt({ candidateHomeLink: undefined }),
    ch('manual_decision', { decision: 'dismiss_setup' }),
    ch('account_status', { status: 'none', email: AVA_EMAIL }),
  ]);
  assert.equal(acc.suggestions.filter((s) => s.type === 'offer_registration').length, 0);
  const resumed = run([ch('manual_decision', { decision: 'resume_setup' })], { state: acc.state });
  assert.deepEqual(types(resumed.suggestions), ['offer_registration']);
});

test('login under a different email pauses and does not confirm the account', () => {
  const acc = run([nwReceipt(), nw('login', { result: 'success', email: 'other@example.test' })]);
  const portal = acc.state.portals[JSON.stringify([AVA, NW.employerId])];
  assert.notEqual(portal.account, 'confirmed');
  assert.ok(portal.reviewReasons.includes('login_email_mismatch'));
});

// ---------- invitations, isolation, identity ----------

test('repeated invitations are deduplicated and two roles share one account', () => {
  const inviteUrl = 'https://contoso.wd1.myworkdayjobs.example/External/activate?code=INVITE-xyz';
  const acc = run([
    chReceipt(),
    ch('receipt', { requisitionId: 'JR-5531', applicationEmail: AVA_EMAIL }),
    ch('invitation', { invitationId: 'inv-1', email: AVA_EMAIL, portalUrl: inviteUrl }),
    ch('invitation', { invitationId: 'inv-1', email: AVA_EMAIL, portalUrl: inviteUrl }),
    ch('invitation', { invitationId: 'inv-2', email: AVA_EMAIL, portalUrl: inviteUrl }),
    ch('login', { result: 'success', email: AVA_EMAIL }),
    ch('dashboard', { loaded: true, email: AVA_EMAIL, lists: { active: [row(CH_REQ, 'Screen'), row('JR-5531', 'Submitted')] } }),
  ]);
  assert.equal(acc.events.filter((e) => e.type === 'invitation_recorded').length, 1);
  assert.equal(acc.suggestions.filter((s) => s.type === 'offer_activation').length, 1);
  assert.equal(Object.keys(acc.state.portals).length, 1);
  assert.equal(roleOf(acc.state, AVA, CH.employerId, CH_REQ).ascendStage, 'under_review');
  assert.equal(roleOf(acc.state, AVA, CH.employerId, 'JR-5531').ascendStage, 'applied');
  assert.ok(!JSON.stringify(acc.state).includes('INVITE-xyz'));
  assertPrivate(acc);
});

test('invitation to an email that matches no application pauses for review', () => {
  const acc = run([chReceipt(), ch('invitation', { invitationId: 'inv-9', email: 'alias@example.test', portalUrl: safeCandidateHomeLink(CH) })]);
  assert.equal(acc.suggestions.at(-1).type, 'pause_for_review');
});

test('same requisition id at two employers: only the matching employer connects', () => {
  const shared = 'R-2000';
  const acc = run([
    nw('receipt', { requisitionId: shared, applicationEmail: AVA_EMAIL }),
    ch('receipt', { requisitionId: shared, applicationEmail: AVA_EMAIL }),
    nw('login', { result: 'success', email: AVA_EMAIL }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, lists: { active: [row(shared, 'Interview')] } }),
  ]);
  assert.equal(roleOf(acc.state, AVA, NW.employerId, shared).tracking, 'connected');
  assert.equal(roleOf(acc.state, AVA, CH.employerId, shared).tracking, 'unverified');
  assert.equal(Object.keys(acc.state.roles).length, 2);
});

test('member isolation: one member\'s observations never touch another\'s roles', () => {
  const acc = run([
    nwReceipt(),
    obs('receipt', { memberId: BEN, employerId: NW.employerId, requisitionId: NW_REQ, applicationEmail: BEN_EMAIL }),
    nw('login', { result: 'success', email: AVA_EMAIL }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, lists: { active: [row(NW_REQ, 'Offer')] } }),
    obs('login', { memberId: BEN, employerId: NW.employerId, result: 'success', email: AVA_EMAIL }), // wrong member's email
  ]);
  assert.equal(roleOf(acc.state, AVA, NW.employerId, NW_REQ).tracking, 'connected');
  const ben = roleOf(acc.state, BEN, NW.employerId, NW_REQ);
  assert.equal(ben.tracking, 'unverified');
  assert.equal(ben.employerStatus, null);
  assert.notEqual(acc.state.portals[JSON.stringify([BEN, NW.employerId])].account, 'confirmed');
});

// ---------- status sync ----------

function connectedNw() {
  return run([nwReceipt(), nw('login', { result: 'success', email: AVA_EMAIL }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, lists: { active: [row(NW_REQ, 'Application Received')] } })]);
}
const nwDash = (status, extra = {}) => nw('dashboard', { loaded: true, email: AVA_EMAIL, lists: { active: [row(NW_REQ, status)] }, ...extra });

test('unchanged replays record nothing; a change records exactly one entry', () => {
  const base = connectedNw();
  const acc = run([nwDash('Application Received'), nwDash('Application Received'), nwDash('Interview'), nwDash('Interview')], { state: base.state });
  assert.deepEqual(types(acc.events), ['status_changed']);
  const role = roleOf(acc.state, AVA, NW.employerId, NW_REQ);
  assert.equal(role.ascendStage, 'interview');
  assert.equal(role.statusSource, 'workday_candidate_home');
  const v = roleView(role, { now: role.lastSuccessfulCheckAt });
  assert.equal(v.label, 'Interview');
  assert.equal(v.needsRefresh, false);
});

test('identical observation id is ignored entirely', () => {
  const base = connectedNw();
  const o = { ...nwDash('Interview'), id: 'obs-77' };
  const first = run([o], { state: base.state });
  const second = run([o], { state: first.state });
  assert.equal(second.events.length, 0);
  assert.ok(second.log.some((l) => l.event === 'duplicate_observation'));
});

test('unfamiliar label is shown for review and not mapped', () => {
  const base = connectedNw();
  const acc = run([nwDash('Pending Background Check'), nwDash('Pending Background Check')], { state: base.state });
  const role = roleOf(acc.state, AVA, NW.employerId, NW_REQ);
  assert.equal(role.unreviewedStatus, 'Pending Background Check');
  assert.equal(role.employerStatus, 'Application Received');
  assert.equal(role.ascendStage, 'applied');
  assert.ok(role.reviewReasons.includes('unfamiliar_status'));
  assert.equal(acc.events.filter((e) => e.type === 'status_needs_review').length, 1);
});

test('conflicting labels at the same instant, and stale observations, change nothing', () => {
  const base = connectedNw();
  const instant = '2026-12-02T09:00:00.000Z';
  const conflict = run([
    { ...nwDash('In Review'), observedAt: instant },
    { ...nwDash('Not Selected'), observedAt: instant },
  ], { state: base.state });
  const role = roleOf(conflict.state, AVA, NW.employerId, NW_REQ);
  assert.equal(role.employerStatus, 'In Review');
  assert.ok(role.reviewReasons.includes('conflicting_status'));

  const stale = run([{ ...nwDash('Offer'), observedAt: '2026-11-01T00:00:00.000Z' }], { state: conflict.state });
  assert.equal(roleOf(stale.state, AVA, NW.employerId, NW_REQ).employerStatus, 'In Review');
  assert.ok(stale.log.some((l) => l.event === 'stale_observation_ignored'));
});

test('Contoso labels map through its own configuration', () => {
  const acc = run([chReceipt(), ch('login', { result: 'success', email: AVA_EMAIL }),
    ch('dashboard', { loaded: true, email: AVA_EMAIL, lists: { active: [row(CH_REQ, 'Candidate Assessment')] } }),
    ch('dashboard', { loaded: true, email: AVA_EMAIL, lists: { active: [row(CH_REQ, 'In Review')] } })]); // Northwind label, unfamiliar here
  const role = roleOf(acc.state, AVA, CH.employerId, CH_REQ);
  assert.equal(role.ascendStage, 'assessment');
  assert.equal(role.unreviewedStatus, 'In Review');
});

test('expired sign-in, failed check and disappearance preserve status and flag refresh once', () => {
  const base = connectedNw();
  const acc = run([
    nw('login', { result: 'expired' }),
    nw('check_failed', { reason: 'timeout' }),
  ], { state: base.state });
  let role = roleOf(acc.state, AVA, NW.employerId, NW_REQ);
  assert.equal(role.employerStatus, 'Application Received');
  assert.equal(role.needsRefresh, true);
  assert.equal(acc.events.filter((e) => e.type === 'refresh_needed').length, 1);
  assert.ok(types(acc.suggestions).includes('sign_in_again'));

  const recovered = run([nw('login', { result: 'success', email: AVA_EMAIL }), nwDash('Application Received')], { state: acc.state });
  assert.equal(roleOf(recovered.state, AVA, NW.employerId, NW_REQ).needsRefresh, false);

  const gone = run([nw('dashboard', { loaded: true, email: AVA_EMAIL, lists: { active: [], inactive: [] } })], { state: recovered.state });
  role = roleOf(gone.state, AVA, NW.employerId, NW_REQ);
  assert.equal(role.tracking, 'connected');
  assert.equal(role.employerStatus, 'Application Received');
  assert.equal(role.refreshReason, 'role_not_visible');
  assert.equal(roleView(role).needsRefresh, true);
});

test('old last check is shown as needing refresh', () => {
  const role = roleOf(connectedNw().state, AVA, NW.employerId, NW_REQ);
  assert.equal(roleView(role, { now: '2026-12-10T00:00:00.000Z', maxAgeMs: 3600_000 }).needsRefresh, true);
});

// ---------- alerts ----------

test('all three alert kinds appear once each, with safe link target, and no automatic response', () => {
  const base = connectedNw();
  const items = [
    { itemId: 'it-1', type: 'task', requisitionId: NW_REQ, title: 'Upload transcript', dueDate: '2026-12-20' },
    { itemId: 'it-2', type: 'assessment', requisitionId: NW_REQ, title: 'SQL assessment' },
    { itemId: 'it-3', type: 'interview', requisitionId: NW_REQ, title: 'Panel interview request', dueDate: '2026-12-22' },
  ];
  const acc = run([nw('tasks', { items }), nw('tasks', { items }), nw('tasks', { items: [{ ...items[0], dueDate: '2026-12-21' }] })], { state: base.state });
  assert.deepEqual(acc.alerts.map((a) => a.kind), ['new_task', 'new_assessment', 'interview_request']);
  assert.equal(acc.alerts[1].dueDate, null);
  assert.ok(acc.alerts.every((a) => a.linkTarget === 'candidate_home' && a.handledBy === 'applicant'));
  assert.equal(Object.values(acc.state.alerts).find((a) => a.itemId === 'it-1').dueDate, '2026-12-21');
  assert.equal(acc.navigation.length, 0);
  assertNoSideEffects(acc);
  assertPrivate(acc);
});

test('items for a role that is not connected raise no alert', () => {
  const acc = run([nwReceipt(), nw('tasks', { items: [{ itemId: 'it-9', type: 'interview', requisitionId: NW_REQ }] })]);
  assert.equal(acc.alerts.length, 0);
  assert.ok(acc.suggestions.some((s) => s.reason === 'item_for_unconnected_role'));
});

// ---------- manual decisions ----------

test('a manual stage is never overwritten by sync', () => {
  const base = connectedNw();
  const acc = run([nw('manual_decision', { decision: 'set_stage', requisitionId: NW_REQ, stage: 'interview' }), nwDash('Not Selected')], { state: base.state });
  const role = roleOf(acc.state, AVA, NW.employerId, NW_REQ);
  assert.equal(role.ascendStage, 'interview');
  assert.equal(role.employerStatus, 'Not Selected');
  assert.ok(acc.suggestions.some((s) => s.type === 'review_stage_difference' && s.mappedStage === 'closed'));
});

test('a manual match rejection holds against later dashboard rows', () => {
  const acc = run([nwReceipt(), nw('manual_decision', { decision: 'reject_match', requisitionId: NW_REQ }),
    nw('login', { result: 'success', email: AVA_EMAIL }), nwDash('In Review')]);
  assert.notEqual(roleOf(acc.state, AVA, NW.employerId, NW_REQ).tracking, 'connected');
});

// ---------- full scenario privacy check ----------

test('a full two-employer run leaves no URL, token or credential key in storage or logs', () => {
  const acc = run([
    nwReceipt(), chReceipt(),
    nw('account_status', { status: 'existing', email: AVA_EMAIL }), ch('account_status', { status: 'none', email: AVA_EMAIL }),
    nw('login', { result: 'success', email: AVA_EMAIL }), ch('registration', { result: 'verification_pending' }),
    ch('login', { result: 'success', email: AVA_EMAIL }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, attempt: 'initial', lists: { active: [] } }),
    nw('dashboard', { loaded: true, email: AVA_EMAIL, attempt: 'after_specific_link', lists: { active: [row(NW_REQ, 'Assessment')] } }),
    ch('dashboard', { loaded: true, email: AVA_EMAIL, lists: { active: [row(CH_REQ, 'Interview Scheduled')] } }),
    nw('tasks', { items: [{ itemId: 'a-1', type: 'assessment', requisitionId: NW_REQ }] }),
    ch('login', { result: 'expired' }),
  ], { links: { ...nwLinks, [roleKeyOf(AVA, CH.employerId, CH_REQ)]: CH_LINK } });
  assertPrivate(acc);
  assertNoSideEffects(acc);
  assert.ok(acc.navigation.some((n) => n.url === NW_LINK)); // only the transient channel carries the link
});

// workday-fixtures.mjs — Ascend #96 Phase 3. Pure adapter from fictional, intercepted
// Workday-style fixtures to the normalized observations that workday-tracking.mjs consumes.
//
// No I/O. Fields are copied by allow-list, so anything else in a fixture (cookies,
// passwords, session data, raw HTML) is dropped. Rejections carry index, fixtureId and a
// reason code only: never URLs, emails or payload values. Links pass through only on the
// observation fields that the reducer treats as transient input, and on the separate
// `links` map meant for ctx.links. Neither is meant for storage.
//
// Phase 3: a fixture can name its account through an email field. If two account fields in
// one fixture disagree, or a field holds anything but one email, the fixture is rejected as
// 'ambiguous_account' or 'bad_email' rather than guessed. Fixtures without an email are passed
// on without one; the reducer then uses the role they name or pauses when that is ambiguous.

import { verifyDestination, roleKeyOf } from './workday-tracking.mjs';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const SOURCE_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => typeof v === 'string' && ID_RE.test(v);
const isEmail = (v) => typeof v === 'string' && EMAIL_RE.test(v.trim());
const isIso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v));
const str = (v) => (typeof v === 'string' ? v : null);

class Reject extends Error {}
const fail = (reason) => { throw new Reject(reason); };
const need = (cond, reason) => { if (!cond) fail(reason); };

/** The one account email a payload names across `fields`, or undefined. Never picks between two. */
function accountEmail(p, fields, { required = false } = {}) {
  const present = fields.filter((f) => p[f] !== undefined && p[f] !== null);
  for (const f of present) {
    if (Array.isArray(p[f])) fail('ambiguous_account');
    need(isEmail(p[f]), required ? 'missing_or_bad_email' : 'bad_email');
  }
  const distinct = [...new Set(present.map((f) => p[f].trim().toLowerCase()))];
  need(distinct.length <= 1, 'ambiguous_account');
  if (required) need(distinct.length === 1, 'missing_or_bad_email');
  return present.length ? p[present[0]].trim() : undefined;
}
const withEmail = (email) => (email ? { email } : {});

const CATEGORY = { task: 'task', assessment: 'assessment', interview: 'interview' };
const DECISIONS = new Set(['dismiss_setup', 'resume_setup', 'reject_match', 'set_stage', 'clear_review']);
const ACCOUNT = new Set(['existing', 'provisioned', 'none', 'unknown']);

function mapRows(list, listName, applicationRefs) {
  if (list === undefined) return { rows: undefined, dropped: 0 };
  need(Array.isArray(list), `${listName}_not_array`);
  const rows = [];
  let dropped = 0;
  for (const r of list) {
    // A row must carry its own requisition id. An application id alone never stands in for it.
    if (!isObj(r) || !isId(r.jobReqId) || typeof r.status !== 'string' || applicationRefs.has(r.jobReqId)) { dropped++; continue; }
    rows.push({ requisitionId: r.jobReqId, status: r.status, title: str(r.jobTitle) });
  }
  return { rows, dropped };
}

const BUILDERS = {
  confirmation_email(p, ctx) {
    need(isId(p.jobReqId), 'missing_or_bad_requisition_id');
    const filedEmail = accountEmail(p, ['toEmail', 'applicationEmail'], { required: true });
    const o = { kind: 'receipt', requisitionId: p.jobReqId, applicationEmail: filedEmail, jobTitle: str(p.jobTitle), confirmed: p.confirmed !== false };
    if (p.candidateHomeLink !== undefined) {
      need(typeof p.candidateHomeLink === 'string', 'bad_link_type');
      const v = ctx.config ? verifyDestination(p.candidateHomeLink, ctx.config) : { ok: false };
      // Keep an unverified link on the observation so the reducer stops for manual review.
      if (v.ok && v.applicationRef) {
        need(v.applicationRef !== p.jobReqId, 'requisition_equals_application_ref');
        ctx.applicationRefs.add(v.applicationRef);
      }
      o.candidateHomeLink = p.candidateHomeLink;
    }
    return o;
  },
  invitation_email(p) {
    need(isId(p.invitationId), 'missing_or_bad_invitation_id');
    const email = accountEmail(p, ['toEmail'], { required: true });
    need(typeof p.portalUrl === 'string', 'missing_portal_url');
    return { kind: 'invitation', invitationId: p.invitationId, email, portalUrl: p.portalUrl };
  },
  careers_page(p) {
    need(typeof p.pageUrl === 'string', 'missing_page_url');
    return { kind: 'careers_page', portalUrl: p.pageUrl };
  },
  account_probe(p) {
    need(ACCOUNT.has(p.accountState), 'unknown_account_state');
    const email = accountEmail(p, ['email', 'signedInEmail']);
    return { kind: 'account_status', status: p.accountState, ...withEmail(email) };
  },
  registration_progress(p) {
    need(['verification_pending', 'abandoned', 'reported_complete'].includes(p.state), 'unknown_registration_state');
    return { kind: 'registration', result: p.state, ...withEmail(accountEmail(p, ['email'])) };
  },
  login_result(p) {
    need(['success', 'expired', 'failed'].includes(p.result), 'unknown_login_result');
    const email = accountEmail(p, ['signedInEmail', 'email'], { required: p.result === 'success' });
    return { kind: 'login', result: p.result, ...withEmail(email), via: p.via === 'specific' ? 'specific' : 'generic' };
  },
  my_applications(p, ctx) {
    need(['loaded', 'loading'].includes(p.pageState), 'unknown_page_state');
    need(['initial', 'after_specific_link', 'after_refresh', undefined].includes(p.attempt), 'unknown_attempt');
    if (p.pageState === 'loading') return { kind: 'dashboard', loaded: false, attempt: p.attempt ?? 'initial' };
    const email = accountEmail(p, ['signedInEmail', 'email'], { required: true });
    const active = mapRows(p.activeApplications, 'active', ctx.applicationRefs);
    const inactive = mapRows(p.inactiveApplications, 'inactive', ctx.applicationRefs);
    need(active.rows || inactive.rows, 'no_application_lists');
    ctx.droppedRows += active.dropped + inactive.dropped;
    const lists = {};
    if (active.rows) lists.active = active.rows;
    if (inactive.rows) lists.inactive = inactive.rows;
    return { kind: 'dashboard', loaded: true, email, attempt: p.attempt ?? 'initial', lists };
  },
  candidate_tasks(p) {
    need(Array.isArray(p.items), 'items_not_array');
    const email = accountEmail(p, ['email', 'signedInEmail']);
    const items = p.items.map((it) => {
      need(isObj(it) && isId(it.id) && isId(it.jobReqId), 'bad_item');
      const type = CATEGORY[String(it.category ?? '').toLowerCase()];
      need(type, 'unknown_item_category');
      if (it.dueDate !== undefined && it.dueDate !== null) need(typeof it.dueDate === 'string' && DATE_RE.test(it.dueDate), 'bad_due_date');
      return { itemId: it.id, type, requisitionId: it.jobReqId, title: str(it.title), dueDate: it.dueDate ?? null };
    });
    return { kind: 'tasks', items, ...withEmail(email) };
  },
  link_probe(p) {
    need(isId(p.jobReqId), 'missing_or_bad_requisition_id');
    need(['expired', 'valid'].includes(p.result), 'unknown_link_result');
    return { kind: 'link_check', requisitionId: p.jobReqId, result: p.result };
  },
  redirect(p) {
    need(typeof p.fromUrl === 'string' && typeof p.toUrl === 'string', 'missing_redirect_urls');
    return { kind: 'redirect', requisitionId: isId(p.jobReqId) ? p.jobReqId : undefined, fromUrl: p.fromUrl, toUrl: p.toUrl };
  },
  check_error(p) {
    const email = accountEmail(p, ['email', 'signedInEmail']);
    return { kind: 'check_failed', reason: typeof p.code === 'string' && ID_RE.test(p.code) ? p.code : 'unspecified', ...withEmail(email) };
  },
  applicant_decision(p) {
    need(DECISIONS.has(p.decision), 'unknown_decision');
    if (p.jobReqId !== undefined) need(isId(p.jobReqId), 'bad_requisition_id');
    const email = accountEmail(p, ['email']);
    return { kind: 'manual_decision', decision: p.decision, ...withEmail(email), ...(p.jobReqId ? { requisitionId: p.jobReqId } : {}), ...(p.stage ? { stage: String(p.stage) } : {}) };
  },
};

/**
 * @param fixtures  array of { fixtureId, memberId, employerId, capturedAt, source?, type, payload }
 * @param options   { configs: {employerId: config} }
 * @returns { observations, links, rejected }
 *   observations  ordered input for applyObservation (may hold transient links; do not store)
 *   links         { roleKey: verified Candidate Home link } for ctx.links (transient; do not store)
 *   rejected      [{ index, fixtureId, reason }] with no URLs, emails or payload values
 */
export function fixturesToObservations(fixtures, { configs = {} } = {}) {
  const out = { observations: [], links: {}, rejected: [], droppedRows: 0 };
  if (!Array.isArray(fixtures)) { out.rejected.push({ index: null, fixtureId: null, reason: 'fixtures_not_array' }); return out; }
  // Pre-pass: collect application ids from verified confirmation links per member + employer,
  // so a dashboard row carrying one of them is never read as a requisition, whatever the order.
  const refsByScope = new Map();
  for (const f of fixtures) {
    if (!isObj(f) || f.type !== 'confirmation_email' || !isObj(f.payload) || typeof f.payload.candidateHomeLink !== 'string') continue;
    const config = configs[f.employerId];
    const v = config ? verifyDestination(f.payload.candidateHomeLink, config) : { ok: false };
    if (!v.ok || !v.applicationRef) continue;
    const scope = `${f.memberId}\u0000${f.employerId}`;
    if (!refsByScope.has(scope)) refsByScope.set(scope, new Set());
    refsByScope.get(scope).add(v.applicationRef);
  }
  fixtures.forEach((f, index) => {
    const fixtureId = isObj(f) && isId(f.fixtureId) ? f.fixtureId : null;
    try {
      need(isObj(f), 'fixture_not_object');
      need(fixtureId, 'missing_or_bad_fixture_id');
      need(isId(f.memberId) && isId(f.employerId), 'missing_or_bad_identity');
      need(isIso(f.capturedAt), 'missing_or_bad_timestamp');
      const source = f.source ?? 'fixture';
      need(typeof source === 'string' && SOURCE_RE.test(source), 'bad_source');
      const build = Object.hasOwn(BUILDERS, f.type) ? BUILDERS[f.type] : null;
      need(build, 'unknown_fixture_type');
      need(isObj(f.payload), 'payload_not_object');
      const scope = `${f.memberId}\u0000${f.employerId}`;
      if (!refsByScope.has(scope)) refsByScope.set(scope, new Set());
      const ctx = { config: configs[f.employerId], applicationRefs: refsByScope.get(scope), droppedRows: 0 };
      const body = build(f.payload, ctx);
      out.droppedRows += ctx.droppedRows;
      const o = { id: fixtureId, source, memberId: f.memberId, employerId: f.employerId, observedAt: f.capturedAt, ...body };
      for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
      out.observations.push(o);
      if (o.kind === 'receipt' && o.candidateHomeLink && ctx.config && verifyDestination(o.candidateHomeLink, ctx.config).ok) {
        out.links[roleKeyOf(o.memberId, o.employerId, o.requisitionId)] = o.candidateHomeLink;
      }
    } catch (err) {
      if (!(err instanceof Reject)) throw err;
      out.rejected.push({ index, fixtureId, reason: err.message });
    }
  });
  return out;
}

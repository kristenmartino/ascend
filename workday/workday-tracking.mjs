// workday-tracking.mjs — Ascend #96, Workday Candidate Home tracking logic (Phase 3).
//
// Pure logic only. No network, storage, clock reads, browser control, sign-in,
// registration, submission, messaging or other side effects. Callers pass
// normalized observations; each call returns:
//   state       persistable tracking state (no URLs, tokens or credentials)
//   events      persistable history entries (one per real change)
//   alerts      persistable new-item alerts (deduplicated)
//   log         persistable diagnostics (ids and reason codes only, no emails or URLs)
//   suggestions advisory UI prompts; every one requires the applicant to act
//   navigation  TRANSIENT browser hints; may carry tokenized links; never persist
//
// Phase 3: account state is kept per original application email ("account") inside each
// member + employer portal. Every account gets an opaque id (a1, a2, ...). Observation
// dedup is scoped by member, employer, source, account id and local id. When an
// observation does not identify its account and the portal has more than one, the
// reducer changes nothing and asks for review instead of guessing.

export const SOURCE = 'workday_candidate_home';
export const STATE_VERSION = 2;
export const PORTAL_MATCH_UNVERIFIED = 'Application received · Portal match unverified';
export const ASCEND_STAGES = Object.freeze(['applied', 'under_review', 'assessment', 'interview', 'offer', 'closed']);
export const ALERT_KIND_BY_ITEM = Object.freeze({ task: 'new_task', assessment: 'new_assessment', interview: 'interview_request' });


const FORBIDDEN_KEYS = new Set(['password', 'token', 'secret', 'cookie', 'session', 'sessionid', 'otp', 'verificationcode', 'url', 'href', 'link']);
const SOURCE_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const OBS_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/; // no '@' or '/', so no emails or URLs in dedup keys

const key = (...parts) => JSON.stringify(parts);
export const roleKeyOf = (memberId, employerId, requisitionId) => key(memberId, employerId, requisitionId);
/** Phase 2 dedup key (member, employer, source, id). Kept only to honor keys recorded before migration. */
export const observationScopeKey = (obs) => key(obs.memberId, obs.employerId, obs.source ?? 'unspecified', String(obs.id));
/** Phase 3 dedup key. accountScope is an opaque account id or the literal 'portal'; never an email. */
export const observationDedupKey = (obs, accountScope) =>
  key(obs.memberId, obs.employerId, obs.source ?? 'unspecified', accountScope, String(obs.id));
const norm = (email) => String(email ?? '').trim().toLowerCase();
const isId = (v) => typeof v === 'string' && v.length > 0;
const time = (iso) => { const t = Date.parse(iso); return Number.isNaN(t) ? null : t; };
const pick = (v, allowed) => (allowed.includes(v) ? v : 'other');

// ---------- configuration and destination checks ----------

export function defineEmployerConfig(c) {
  const origin = new URL(c.portalOrigin);
  if (origin.protocol !== 'https:' || origin.origin !== c.portalOrigin) throw new Error('portalOrigin must be a bare https origin');
  if (!String(c.sitePath ?? '').startsWith('/')) throw new Error('sitePath must start with /');
  for (const stage of Object.values(c.statusMap ?? {})) {
    if (!ASCEND_STAGES.includes(stage)) throw new Error(`unknown Ascend stage: ${stage}`);
  }
  return Object.freeze({
    employerId: c.employerId,
    displayName: c.displayName ?? c.employerId,
    portalOrigin: c.portalOrigin,
    sitePath: c.sitePath.replace(/\/$/, ''),
    candidateHomePath: c.candidateHomePath ?? '/userHome',
    applicationParam: c.applicationParam ?? 'Job_Application_ID',
    statusMap: Object.freeze({ ...(c.statusMap ?? {}) }),
  });
}

/** Non-tokenized Candidate Home URL built from config. Safe to render; still not stored. */
export function safeCandidateHomeLink(config) {
  return config.portalOrigin + config.sitePath + config.candidateHomePath;
}

export function verifyDestination(rawUrl, config) {
  let u;
  try { u = new URL(rawUrl); } catch { return { ok: false, reason: 'unparseable_url' }; }
  if (u.protocol !== 'https:') return { ok: false, reason: 'not_https' };
  if (u.username || u.password) return { ok: false, reason: 'credentials_in_url' };
  if (u.origin !== config.portalOrigin) return { ok: false, reason: 'host_mismatch' };
  if (!(u.pathname === config.sitePath || u.pathname.startsWith(config.sitePath + '/'))) return { ok: false, reason: 'path_mismatch' };
  const refs = u.searchParams.getAll(config.applicationParam);
  if (refs.length > 1 || (refs.length && !OBS_ID_RE.test(refs[0]))) return { ok: false, reason: 'invalid_application_ref' };
  return { ok: true, applicationRef: refs[0] ?? null };
}

/** A redirect keeps context only if it stays on the verified portal and keeps every original query value. */
export function preservesApplicationContext(fromUrl, toUrl, config) {
  const dest = verifyDestination(toUrl, config);
  if (!dest.ok) return { ok: false, reason: dest.reason };
  const source = verifyDestination(fromUrl, config);
  if (!source.ok) return source;
  const from = new URL(fromUrl);
  const to = new URL(toUrl);
  for (const [k, v] of from.searchParams) {
    if (!to.searchParams.getAll(k).includes(v)) {
      return { ok: false, reason: k === config.applicationParam ? `dropped_param:${config.applicationParam}` : 'dropped_param' };
    }
  }
  return { ok: true };
}

// ---------- state ----------

export function createState() {
  return { version: STATE_VERSION, portals: {}, roles: {}, alerts: {}, seenObservationIds: [] };
}

function newPortal(memberId, employerId) {
  return {
    memberId, employerId,
    portalVerified: false,
    lastDashboardAt: null,
    needsReview: false,            // portal-level review: unmatched emails, ambiguous account input
    reviewReasons: [],
    accounts: {},                  // { accountId: account }, one per original application email
    nextAccountSeq: 0,
    // Read-only compatibility summary of the account fields. Mirrors the single account when
    // there is exactly one; 'multiple' / 'per_account' when there are several. Never read by the reducer.
    setup: 'not_started',
    account: 'unknown',
    invitationIds: [],
    invitationEmail: null,
    registrationOffered: false,
    lastLoginAt: null,
  };
}

function newAccount(portal, email) {
  portal.nextAccountSeq += 1;
  const acct = {
    accountId: `a${portal.nextAccountSeq}`,
    email,                         // normalized original application email (already held on roles)
    setup: 'not_started',          // not_started | offered | paused | dismissed | complete
    account: 'unknown',            // unknown | invited | provisioned | existing | none | verification_pending | unclear | confirmed
    invitationIds: [],
    invitationEmail: null,
    registrationOffered: false,    // at most one registration offer per authorized setup
    lastLoginAt: null,
    lastDashboardAt: null,
    needsReview: false,
    reviewReasons: [],
  };
  portal.accounts[acct.accountId] = acct;
  return acct;
}

function newRole(obs, accountId) {
  return {
    memberId: obs.memberId, employerId: obs.employerId, requisitionId: obs.requisitionId,
    accountId,
    applicationRef: null,          // opaque Workday application id; never used for matching
    applicationEmail: norm(obs.applicationEmail),
    jobTitle: obs.jobTitle ?? null,
    receiptConfirmed: obs.confirmed !== false,
    hasSpecificLink: false,
    tracking: 'unverified',        // unverified | connected | match_unverified
    flowStep: 'none',              // none | specific_link_opened | refreshed | halted
    employerStatus: null,
    statusSource: null,
    statusObservedAt: null,
    lastSuccessfulCheckAt: null,
    ascendStage: null,             // null = Ascend keeps its own stage
    unreviewedStatus: null,
    needsRefresh: false,
    refreshReason: null,
    needsReview: false,
    reviewReasons: [],
    manualStage: null,
    manualMatch: null,             // null | 'rejected'
    lastDashboardAt: null,
  };
}

const portalOf = (s, m, e) => (s.portals[key(m, e)] ??= newPortal(m, e));
const rolesOf = (s, m, e) => Object.values(s.roles).filter((r) => r.memberId === m && r.employerId === e);
const rolesOfAccount = (s, portal, accountId) => rolesOf(s, portal.memberId, portal.employerId).filter((r) => r.accountId === accountId);
const accountByEmail = (portal, email) => Object.values(portal.accounts).find((a) => a.email === norm(email)) ?? null;

function addReview(target, reason) {
  if (target.reviewReasons.includes(reason)) return false;
  target.reviewReasons.push(reason);
  target.needsReview = true;
  return true;
}

function syncSummary(portal) {
  const accts = Object.values(portal.accounts);
  if (accts.length === 1) {
    const a = accts[0];
    Object.assign(portal, {
      setup: a.setup, account: a.account, invitationIds: [...a.invitationIds], invitationEmail: a.invitationEmail,
      registrationOffered: a.registrationOffered, lastLoginAt: a.lastLoginAt,
    });
  } else if (accts.length > 1) {
    Object.assign(portal, {
      setup: 'per_account', account: 'multiple', invitationIds: [], invitationEmail: null,
      registrationOffered: accts.some((a) => a.registrationOffered), lastLoginAt: null,
    });
  }
}

// ---------- migration ----------

/**
 * Upgrades Phase 2 state (version 1, one shared account record per portal) to version 2.
 * - One distinct role email: the legacy record becomes that account unchanged.
 * - Several emails: the legacy record cannot be attributed, so each account starts 'unclear'
 *   (or 'unknown' if nothing was known) with review 'legacy_shared_account_state'; a dismissal
 *   is kept on every account; a login is attributed to none; invitation ids are kept on every
 *   account as already-seen; invitationEmail goes only to its own account.
 * - A role with no email gets accountId null and review 'missing_application_email'; it is then
 *   excluded from every account-scoped operation.
 * - Phase 2 dedup keys stay in seenObservationIds and are still honored.
 */
export function migrateState(old) {
  if (!old) return createState();
  if (old.version === STATE_VERSION) return structuredClone(old);
  const s = structuredClone(old);
  s.version = STATE_VERSION;
  s.portals ??= {};
  s.roles ??= {};
  s.alerts ??= {};
  s.seenObservationIds ??= [];
  // Portals implied by roles but missing from legacy state.
  for (const r of Object.values(s.roles)) s.portals[key(r.memberId, r.employerId)] ??= newPortal(r.memberId, r.employerId);
  for (const [pk, lp] of Object.entries(s.portals)) {
    const legacy = {
      setup: lp.setup ?? 'not_started', account: lp.account ?? 'unknown', invitationIds: [...(lp.invitationIds ?? [])],
      invitationEmail: lp.invitationEmail ?? null, registrationOffered: !!lp.registrationOffered, lastLoginAt: lp.lastLoginAt ?? null,
    };
    const portal = Object.assign(newPortal(lp.memberId, lp.employerId), {
      portalVerified: !!lp.portalVerified, lastDashboardAt: lp.lastDashboardAt ?? null,
      needsReview: !!lp.needsReview, reviewReasons: [...(lp.reviewReasons ?? [])],
    });
    s.portals[pk] = portal;
    const roles = rolesOf(s, portal.memberId, portal.employerId);
    for (const role of roles) role.applicationEmail = norm(role.applicationEmail);
    if (legacy.invitationEmail) legacy.invitationEmail = norm(legacy.invitationEmail);
    const emails = [...new Set(roles.map((r) => r.applicationEmail).filter(isId))];
    for (const email of emails) newAccount(portal, email);
    const accts = Object.values(portal.accounts);
    // Freeze the evidence at migration. Later receipts must never turn
    // an ambiguous legacy key into proof of ownership.
    const single = accts.length === 1 && roles.every(r => isId(norm(r.applicationEmail))) &&
      (!legacy.invitationEmail || norm(legacy.invitationEmail) === accts[0].email);
    portal.legacyAccountId = single ? accts[0].accountId : null;
    if (single) {
      Object.assign(accts[0], legacy, { invitationIds: [...legacy.invitationIds] });
    } else if (accts.length > 0) {
      for (const a of accts) {
        if (legacy.account !== 'unknown') { a.account = 'unclear'; addReview(a, 'legacy_shared_account_state'); }
        a.setup = legacy.setup === 'dismissed' ? 'dismissed' : legacy.account === 'unknown' ? legacy.setup : 'paused';
        a.registrationOffered = legacy.registrationOffered;
        a.invitationIds = [...legacy.invitationIds];
        if (legacy.invitationEmail && legacy.invitationEmail === a.email) a.invitationEmail = legacy.invitationEmail;
      }
    }
    for (const r of roles) {
      const a = isId(r.applicationEmail) ? accountByEmail(portal, r.applicationEmail) : null;
      r.accountId = a ? a.accountId : null;
      if (!a) addReview(r, 'missing_application_email');
      r.lastDashboardAt ??= null;
    }
    syncSummary(portal);
  }
  return s;
}

// ---------- account resolution ----------

const EMAIL_FIELD = { receipt: 'applicationEmail' };
const ROLE_SCOPED = new Set(['link_check', 'redirect']);

/**
 * Works out which account an observation belongs to, without mutating state.
 * Returns { status, accountId }:
 *   resolved   a known account (by email, by the role it names, or the portal's only account)
 *   new        a receipt under an email this portal has not seen; a new account will be created
 *   portal     portal-level observation, or the portal has no accounts yet
 *   unmatched  an email that matches no account at this portal
 *   ambiguous  no email or role to go by and several accounts exist: do not guess
 *   conflict   the email and the named role point at different accounts
 */
export function resolveAccount(state, obs) {
  const portal = state.portals[key(obs.memberId, obs.employerId)];
  const accts = portal ? Object.values(portal.accounts) : [];
  if (obs.kind === 'careers_page') return { status: 'portal', accountId: null };
  const email = obs[EMAIL_FIELD[obs.kind] ?? 'email'];
  const byEmail = email ? accts.find((a) => a.email === norm(email)) ?? null : null;
  const reqs = obs.kind === 'tasks'
    ? [...new Set((obs.items ?? []).map((i) => i?.requisitionId).filter(isId))]
    : isId(obs.requisitionId) && obs.kind !== 'receipt' ? [obs.requisitionId] : [];
  const roleAccts = [...new Set(reqs.map((r) => state.roles[key(obs.memberId, obs.employerId, r)]?.accountId).filter(isId))];
  // An explicit but unassigned role cannot fall back to a different role's mailbox.
  if (reqs.length && !roleAccts.length && obs.kind !== 'tasks') return { status: 'unmatched', accountId: null };
  if (email) {
    if (!byEmail) return { status: obs.kind === 'receipt' ? 'new' : 'unmatched', accountId: null };
    if (obs.kind !== 'tasks' && roleAccts.length && !roleAccts.includes(byEmail.accountId)) return { status: 'conflict', accountId: null };
    return { status: 'resolved', accountId: byEmail.accountId };
  }
  if (obs.kind === 'receipt') return { status: 'unmatched', accountId: null };
  // Task items each name their role, so a batch spanning accounts is handled item by item.
  if (obs.kind === 'tasks' && roleAccts.length !== 1) return { status: 'portal', accountId: null };
  if (roleAccts.length === 1) return { status: 'resolved', accountId: roleAccts[0] };
  if (roleAccts.length > 1) return { status: 'ambiguous', accountId: null };
  if (ROLE_SCOPED.has(obs.kind)) return { status: 'portal', accountId: null };
  if (accts.length === 0) return { status: 'portal', accountId: null };
  if (accts.length === 1) return { status: 'resolved', accountId: accts[0].accountId };
  return { status: 'ambiguous', accountId: null };
}

function makeFx(obs, out) {
  const base = { memberId: obs.memberId, employerId: obs.employerId };
  return {
    event: (type, d = {}) => out.events.push({ type, ...base, at: obs.observedAt, ...d }),
    suggest: (type, d = {}) => out.suggestions.push({ type, ...base, requiresUserAction: true, ...d }),
    navigate: (d) => out.navigation.push({ transient: true, ...base, ...d }),
    log: (event, d = {}) => out.log.push({ at: obs.observedAt, event, kind: typeof obs.kind === 'string' && OBS_ID_RE.test(obs.kind) ? obs.kind : null, ...base, ...d }),
  };
}

// ---------- entry point ----------

/**
 * @param state  previous state (not mutated); version 1 state is migrated first
 * @param obs    normalized fictional observation { id?, source?, kind, memberId, employerId, observedAt, ... }
 * @param ctx    { configs: {employerId: config}, links?: {roleKey: transient Candidate Home link} }
 */
export function applyObservation(state, obs, ctx = {}) {
  const s = state?.version === STATE_VERSION ? structuredClone(state) : migrateState(state);
  const out = { state: s, events: [], alerts: [], suggestions: [], navigation: [], log: [] };
  if (!obs || !isId(obs.memberId) || !isId(obs.employerId) || time(obs.observedAt) === null) {
    out.log.push({ event: 'rejected_observation', reason: 'missing_identity_or_time' });
    return out;
  }
  const fx = makeFx(obs, out);
  if (obs.source !== undefined && !SOURCE_RE.test(String(obs.source))) {
    fx.log('rejected_observation', { reason: 'invalid_source' });
    return out;
  }
  if (obs.id !== undefined && !(typeof obs.id === 'string' && OBS_ID_RE.test(obs.id))) {
    fx.log('rejected_observation', { reason: 'invalid_observation_id' });
    return out;
  }
  if (obs.kind === 'receipt' && obs.confirmed !== undefined && obs.confirmed !== true) {
    fx.suggest('manual_check', { reason: 'receipt_unconfirmed' });
    return out;
  }
  const res = resolveAccount(s, obs);
  // Only observations tied to one account, or to the portal itself, are recorded for dedup.
  // Unmatched, ambiguous and conflicting input changes no account state, so replays stay harmless.
  const scope = res.status === 'resolved' ? res.accountId : res.status === 'portal' ? 'portal' : null;
  const dedupKey = obs.id && scope ? observationDedupKey(obs, scope) : null;
  if (dedupKey && s.seenObservationIds.includes(dedupKey)) {
    fx.log('duplicate_observation');
    return out;
  }
  if (obs.id && s.seenObservationIds.includes(observationScopeKey(obs))) {
    // Phase 2 recorded no mailbox in the key. Only a distinct new receipt
    // can establish a second mailbox without replaying an existing role.
    const prior = s.portals[key(obs.memberId, obs.employerId)];
    const original = prior?.accounts?.[prior.legacyAccountId];
    const receipt = obs.kind === 'receipt';
    const role = s.roles[roleKeyOf(obs.memberId, obs.employerId, obs.requisitionId)];
    if (original && scope === original.accountId && (!receipt || role?.accountId === scope)) {
      fx.log('duplicate_observation');
      return out;
    }
    const distinct = original && receipt && isId(obs.requisitionId) && !role &&
      isId(obs.applicationEmail) && norm(obs.applicationEmail) &&
      norm(obs.applicationEmail) !== original.email &&
      (res.status === 'new' || res.status === 'resolved');
    if (!distinct) {
      // No acknowledgement. The caller retains the original input for review.
      out.disposition = 'held_for_review';
      fx.log('legacy_observation_ambiguous');
      fx.suggest('pause_for_review', { reason: 'legacy_observation_ambiguous' });
      return out;
    }
  }
  const config = ctx.configs?.[obs.employerId];
  if (!config || config.employerId !== obs.employerId) {
    fx.log('unknown_employer_config');
    fx.suggest('manual_check', { reason: 'unknown_employer_portal' });
    return out;
  }
  const handler = Object.hasOwn(HANDLERS, obs.kind) ? HANDLERS[obs.kind] : null;
  if (!handler) { fx.log('unsupported_observation_kind'); return out; }
  const portal = portalOf(s, obs.memberId, obs.employerId);
  if (res.status === 'unmatched' && (ROLE_SCOPED.has(obs.kind) || obs.kind === 'manual_decision')) {
    unmatchedEmail(portal, fx, 'account_unmatched');
    return out;
  }
  if (res.status === 'ambiguous' || res.status === 'conflict') {
    const reason = res.status === 'ambiguous' ? 'account_ambiguous' : 'account_conflict';
    fx.log(reason);
    if (addReview(portal, reason)) fx.suggest('pause_for_review', { reason });
    syncSummary(portal);
    return out;
  }
  const account = res.accountId ? portal.accounts[res.accountId] : null;
  // A rejected receipt must leave its ID available for a corrected observation.
  const accepted = handler(s, obs, config, fx, ctx, out, { portal, account, status: res.status });
  if (accepted === false) return out;
  // A new account created by a receipt is scoped after the handler runs.
  let finalKey = dedupKey;
  if (!finalKey && obs.id && res.status === 'new') {
    const created = accountByEmail(portal, obs.applicationEmail);
    if (created) finalKey = observationDedupKey(obs, created.accountId);
  }
  if (finalKey) {
    s.seenObservationIds.push(finalKey);
    // Exact replay protection for this offline history. Never evict another scope.
  }
  syncSummary(portal);
  return out;
}

// ---------- setup offers (advisory only) ----------

const OFFER_BY_ACCOUNT = {
  unknown: 'offer_portal_setup', invited: 'offer_activation', provisioned: 'offer_activation',
  existing: 'offer_sign_in', none: 'offer_registration', verification_pending: 'resume_setup',
  unclear: 'pause_for_review', confirmed: null,
};

function offerSetup(account, config, fx, { requisitionId = null, url = null, linkKind = 'generic_fallback', force = false } = {}) {
  if (account.setup === 'dismissed' && !force) { fx.log('setup_offer_suppressed_dismissed', { accountId: account.accountId }); return; }
  let type = OFFER_BY_ACCOUNT[account.account];
  if (!type) return;
  if (type === 'offer_registration') {
    if (account.registrationOffered && !force) { fx.log('registration_already_offered', { accountId: account.accountId }); return; }
    account.registrationOffered = true;
  }
  account.setup = type === 'pause_for_review' ? 'paused' : 'offered';
  fx.suggest(type, {
    requisitionId, linkKind, accountId: account.accountId,
    ...(type === 'offer_registration' ? { prefillEmail: account.email, applicantHandles: ['password', 'terms', 'verification'] } : {}),
  });
  if (type !== 'pause_for_review') {
    fx.navigate({ type: 'open_url', url: url ?? safeCandidateHomeLink(config), linkKind, purpose: type, requiresUserAcceptance: true, accountId: account.accountId });
  }
}

function unmatchedEmail(portal, fx, reason) {
  if (addReview(portal, reason)) fx.suggest('pause_for_review', { reason });
}

// ---------- handlers ----------
// Each handler receives { portal, account, status } from resolveAccount. `account` is null
// for portal-level and unmatched input; handlers never fall back to another account.

const HANDLERS = {
  receipt(s, obs, config, fx, ctx, out, { portal, account }) {
    const { memberId: m, employerId: e, requisitionId } = obs;
    if (!isId(requisitionId) || !norm(obs.applicationEmail)) {
      fx.suggest('manual_check', { reason: 'receipt_missing_requisition_or_email' });
      return false;
    }
    const k = key(m, e, requisitionId);
    const existing = s.roles[k];
    if (existing && existing.applicationEmail !== norm(obs.applicationEmail)) {
      if (addReview(existing, 'receipt_email_conflict')) fx.suggest('manual_check', { requisitionId, reason: 'receipt_email_conflict' });
      return false;
    }
    const acct = account ?? newAccount(portal, norm(obs.applicationEmail));
    const isNew = !existing;
    const role = (s.roles[k] ??= newRole(obs, acct.accountId));
    if (isNew) fx.event('role_tracking_created', { requisitionId, accountId: acct.accountId });

    let url = null;
    if (obs.candidateHomeLink) {
      const v = verifyDestination(obs.candidateHomeLink, config);
      if (!v.ok) {
        fx.log('destination_unverified', { requisitionId, reason: v.reason });
        fx.suggest('manual_check', { requisitionId, reason: `destination_unverified:${v.reason}` });
        return;
      }
      if (v.applicationRef) {
        if (role.applicationRef && role.applicationRef !== v.applicationRef) {
          if (addReview(role, 'application_ref_conflict')) fx.suggest('manual_check', { requisitionId, reason: 'application_ref_conflict' });
          return false;
        }
        role.applicationRef = v.applicationRef;
        url = obs.candidateHomeLink;
      }
      portal.portalVerified = true;
    }
    const linkGained = !!url && !role.hasSpecificLink;
    if (url) role.hasSpecificLink = true;
    if (isNew || linkGained) {
      offerSetup(acct, config, fx, { requisitionId, url, linkKind: url ? 'application_specific' : 'generic_fallback' });
    }
  },

  link_check(s, obs, config, fx) {
    const role = s.roles[key(obs.memberId, obs.employerId, obs.requisitionId)];
    if (!role) { fx.log('link_check_unknown_role', { requisitionId: obs.requisitionId ?? null }); return; }
    if (obs.result === 'expired' && role.hasSpecificLink) {
      role.hasSpecificLink = false;
      // The opened link can no longer complete. Allow the generic dashboard's
      // initial check without resetting an already used refresh or a halted flow.
      if (role.flowStep === 'specific_link_opened') role.flowStep = 'none';
      fx.log('specific_link_expired', { requisitionId: role.requisitionId });
      fx.suggest('use_generic_portal', { requisitionId: role.requisitionId, linkKind: 'generic_fallback', accountId: role.accountId });
      fx.navigate({ type: 'open_url', url: safeCandidateHomeLink(config), linkKind: 'generic_fallback', requiresUserAcceptance: true, accountId: role.accountId });
    }
  },

  redirect(s, obs, config, fx) {
    const role = s.roles[key(obs.memberId, obs.employerId, obs.requisitionId)];
    const r = preservesApplicationContext(obs.fromUrl, obs.toUrl, config);
    if (r.ok) { fx.log('redirect_context_preserved', { requisitionId: obs.requisitionId ?? null }); return; }
    if (role) role.flowStep = 'halted';
    fx.log('redirect_context_lost', { requisitionId: obs.requisitionId ?? null, reason: r.reason });
    fx.suggest('manual_check', { requisitionId: obs.requisitionId ?? null, reason: `navigation_halted:${r.reason}` });
  },

  invitation(s, obs, config, fx, ctx, out, { portal, account }) {
    const v = verifyDestination(obs.portalUrl, config);
    if (!v.ok) {
      fx.log('destination_unverified', { reason: v.reason });
      fx.suggest('manual_check', { reason: `destination_unverified:${v.reason}` });
      return;
    }
    portal.portalVerified = true;
    if (!account || !obs.email) { unmatchedEmail(portal, fx, 'invitation_email_unmatched'); return; }
    const email = norm(obs.email);
    if (account.invitationIds.includes(obs.invitationId) || account.invitationEmail === email) {
      if (isId(obs.invitationId) && !account.invitationIds.includes(obs.invitationId)) account.invitationIds.push(obs.invitationId);
      fx.log('duplicate_invitation', { invitationId: obs.invitationId ?? null, accountId: account.accountId });
      return;
    }
    if (isId(obs.invitationId)) account.invitationIds.push(obs.invitationId);
    account.invitationEmail = email;
    fx.event('invitation_recorded', { invitationId: obs.invitationId ?? null, accountId: account.accountId });
    if (['unknown', 'none'].includes(account.account)) account.account = 'invited';
    offerSetup(account, config, fx, { url: obs.portalUrl, linkKind: 'invitation' });
  },

  careers_page(s, obs, config, fx, ctx, out, { portal }) {
    const v = verifyDestination(obs.portalUrl, config);
    if (!v.ok) { fx.suggest('manual_check', { reason: `destination_unverified:${v.reason}` }); return; }
    portal.portalVerified = true;
    if (rolesOf(s, obs.memberId, obs.employerId).length === 0) { fx.log('portal_detected_no_receipt'); return; }
    for (const a of Object.values(portal.accounts)) if (a.setup === 'not_started') offerSetup(a, config, fx);
  },

  account_status(s, obs, config, fx, ctx, out, { portal, account }) {
    if (!account) { unmatchedEmail(portal, fx, 'account_status_email_unmatched'); return; }
    const prev = account.account;
    let next;
    if (obs.status === 'existing' || obs.status === 'provisioned') next = prev === 'confirmed' ? 'confirmed' : obs.status;
    else if (obs.status === 'none') next = ['existing', 'provisioned', 'invited', 'confirmed'].includes(prev) ? 'unclear' : 'none';
    else next = 'unclear';
    if (next === prev) return;
    account.account = next;
    if (next === 'unclear') addReview(account, 'account_status_unclear');
    fx.event('account_state_changed', { from: prev, to: next, accountId: account.accountId });
    offerSetup(account, config, fx);
  },

  registration(s, obs, config, fx, ctx, out, { portal, account }) {
    // Applicant-reported progress. Never evidence of a usable account.
    if (!account) { unmatchedEmail(portal, fx, 'registration_account_unmatched'); return; }
    if (account.account === 'confirmed') return;
    if (obs.result === 'verification_pending' && account.account !== 'verification_pending') {
      const prev = account.account;
      account.account = 'verification_pending';
      fx.event('account_state_changed', { from: prev, to: 'verification_pending', accountId: account.accountId });
      offerSetup(account, config, fx, { force: true });
    } else if (obs.result === 'abandoned') {
      fx.suggest('resume_or_dismiss_setup', { accountId: account.accountId });
    } else {
      fx.log('registration_reported_awaiting_sign_in', { result: pick(obs.result, ['reported_complete', 'verification_pending']), accountId: account.accountId });
    }
  },

  login(s, obs, config, fx, ctx, out, { portal, account, status }) {
    if (obs.result === 'success') {
      if (!account || !obs.email) { unmatchedEmail(portal, fx, 'login_email_mismatch'); return; }
      const prev = account.account;
      account.account = 'confirmed';
      account.setup = 'complete';
      account.lastLoginAt = obs.observedAt;
      if (prev !== 'confirmed') fx.event('account_state_changed', { from: prev, to: 'confirmed', accountId: account.accountId });
      fx.log('login_success_tracking_unverified', { via: pick(obs.via, ['generic', 'specific']), accountId: account.accountId });
      fx.navigate({ type: 'await_my_applications', sameSession: true, accountId: account.accountId });
      return;
    }
    if (status === 'unmatched') { unmatchedEmail(portal, fx, 'login_email_mismatch'); return; }
    if (!account) { fx.log('login_failure_no_account'); return; }
    markRefresh(s, portal, account, fx, `login_${pick(obs.result, ['expired', 'failed'])}`);
    if (obs.result === 'expired') fx.suggest('sign_in_again', { reason: 'session_expired', accountId: account.accountId });
  },

  check_failed(s, obs, config, fx, ctx, out, { portal, account, status }) {
    if (status === 'unmatched') { unmatchedEmail(portal, fx, 'check_failed_email_unmatched'); return; }
    if (!account) { fx.log('check_failed_no_account'); return; }
    markRefresh(s, portal, account, fx, 'check_failed');
  },

  dashboard(s, obs, config, fx, ctx, out, { portal, account }) {
    if (!obs.loaded) { fx.log('dashboard_not_loaded'); fx.suggest('wait_for_dashboard', account ? { accountId: account.accountId } : {}); return; }
    // A dashboard speaks only for roles on the account it is signed in to.
    // Roles on any other account are left untouched: no connect, update or missing mark.
    if (!account || !obs.email) { unmatchedEmail(portal, fx, 'dashboard_email_mismatch'); return; }
    const inScope = rolesOfAccount(s, portal, account.accountId);
    if (inScope.length === 0) { unmatchedEmail(portal, fx, 'dashboard_email_mismatch'); return; }
    const t = time(obs.observedAt);
    const fresh = inScope.filter((r) => !r.lastDashboardAt || t >= time(r.lastDashboardAt));
    if (fresh.length === 0) { fx.log('stale_observation_ignored'); return; }
    portal.lastDashboardAt = obs.observedAt;
    account.lastDashboardAt = obs.observedAt;

    const rows = Object.values(obs.lists ?? {}).flat().filter(Boolean);
    const attempt = obs.attempt ?? 'initial';
    for (const role of fresh) {
      role.lastDashboardAt = obs.observedAt;
      const exact = rows.filter((r) => r.requisitionId === role.requisitionId);
      const labels = [...new Set(exact.map((r) => r.status))];
      if (exact.length === 0) { handleMissing(s, role, rows, attempt, config, fx, ctx); continue; }
      if (role.manualMatch === 'rejected') { fx.log('match_skipped_manual_rejection', { requisitionId: role.requisitionId }); continue; }
      if (labels.length > 1) {
        if (role.tracking === 'connected') {
          if (addReview(role, 'conflicting_status')) fx.event('status_conflict', { requisitionId: role.requisitionId, labels });
          continue;
        }
        markUnverified(role, fx, 'ambiguous_portal_match');
        continue;
      }
      if (role.tracking !== 'connected') {
        role.tracking = 'connected';
        role.flowStep = 'none';
        fx.event('tracking_connected', { requisitionId: role.requisitionId, accountId: role.accountId });
      }
      applyStatus(role, labels[0], obs.observedAt, config, fx);
    }
  },

  tasks(s, obs, config, fx, ctx, out, { account }) {
    const { memberId: m, employerId: e } = obs;
    const named = !!obs.email; // when the observation names an account, items on other accounts are refused
    for (const item of obs.items ?? []) {
      const kind = ALERT_KIND_BY_ITEM[item?.type];
      if (!kind) { fx.log('unknown_item_type', { itemId: isId(item?.itemId) ? item.itemId : null }); continue; }
      const role = s.roles[key(m, e, item.requisitionId)];
      if (!role?.accountId || role.tracking !== 'connected') {
        fx.log('item_for_unconnected_role', { requisitionId: item.requisitionId ?? null, itemId: item.itemId ?? null });
        fx.suggest('manual_check', { requisitionId: item.requisitionId ?? null, reason: 'item_for_unconnected_role' });
        continue;
      }
      if (named && (!account || role.accountId !== account.accountId)) {
        fx.log('item_account_mismatch', { requisitionId: item.requisitionId, itemId: item.itemId ?? null });
        continue;
      }
      const ak = key(m, e, item.requisitionId, item.type, item.itemId);
      const existing = s.alerts[ak];
      if (existing) {
        if ((item.dueDate ?? null) !== existing.dueDate) existing.dueDate = item.dueDate ?? null;
        continue;
      }
      const alert = {
        kind, memberId: m, employerId: e, requisitionId: item.requisitionId, itemId: item.itemId,
        title: item.title ?? null, dueDate: item.dueDate ?? null, detectedAt: obs.observedAt,
        linkTarget: 'candidate_home', handledBy: 'applicant',
      };
      s.alerts[ak] = alert;
      out.alerts.push({ ...alert });
    }
  },

  manual_decision(s, obs, config, fx, ctx, out, { portal, account }) {
    const role = obs.requisitionId ? s.roles[key(obs.memberId, obs.employerId, obs.requisitionId)] : null;
    switch (obs.decision) {
      case 'dismiss_setup':
        if (!account) { fx.log('setup_decision_no_account'); return; }
        if (account.setup !== 'dismissed') { account.setup = 'dismissed'; fx.event('setup_dismissed', { accountId: account.accountId }); }
        return;
      case 'resume_setup':
        if (!account) { fx.log('setup_decision_no_account'); return; }
        if (account.setup === 'dismissed' || account.setup === 'paused') {
          account.setup = 'offered';
          fx.event('setup_resumed', { accountId: account.accountId });
          offerSetup(account, config, fx, { force: true });
        }
        return;
      case 'reject_match':
        if (role && role.manualMatch !== 'rejected') {
          role.manualMatch = 'rejected';
          if (role.tracking === 'connected') role.tracking = 'match_unverified';
          fx.event('manual_match_rejected', { requisitionId: role.requisitionId });
        }
        return;
      case 'set_stage':
        if (role && ASCEND_STAGES.includes(obs.stage) && role.manualStage !== obs.stage) {
          role.manualStage = obs.stage;
          role.ascendStage = obs.stage;
          fx.event('manual_stage_set', { requisitionId: role.requisitionId, stage: obs.stage });
        }
        return;
      case 'clear_review': {
        const t = role ?? account ?? portal;
        t.needsReview = false; t.reviewReasons = [];
        if (t.unreviewedStatus !== undefined) t.unreviewedStatus = null;
        return;
      }
      default:
        fx.log('unknown_manual_decision');
    }
  },
};

function markRefresh(s, portal, account, fx, reason) {
  for (const role of rolesOfAccount(s, portal, account.accountId)) {
    if (role.tracking !== 'connected' || role.needsRefresh) continue;
    role.needsRefresh = true;
    role.refreshReason = reason;
    fx.event('refresh_needed', { requisitionId: role.requisitionId, reason, accountId: account.accountId });
  }
}

function markUnverified(role, fx, reason) {
  addReview(role, reason);
  if (role.tracking === 'match_unverified') return;
  role.tracking = 'match_unverified';
  role.flowStep = 'none';
  fx.event('portal_match_unverified', { requisitionId: role.requisitionId, reason });
  fx.suggest('manual_check', { requisitionId: role.requisitionId, reason, neverReapply: true });
}

function handleMissing(s, role, rows, attempt, config, fx, ctx) {
  const rq = role.requisitionId;
  if (role.tracking === 'connected') {
    if (!role.needsRefresh) {
      role.needsRefresh = true;
      role.refreshReason = 'role_not_visible';
      fx.event('refresh_needed', { requisitionId: rq, reason: 'role_not_visible', accountId: role.accountId });
    }
    return;
  }
  if (role.tracking === 'match_unverified' || role.flowStep === 'halted') return;
  if (role.reviewReasons.some((r) => r === 'receipt_email_conflict' || r === 'application_ref_conflict')) return;
  const sameTitle = role.jobTitle && rows.some((r) => r.title === role.jobTitle);
  const reason = sameTitle ? 'same_title_different_requisition' : 'requisition_not_visible';
  if (attempt === 'initial') {
    if (role.flowStep !== 'none') return;
    const link = ctx.links?.[key(role.memberId, role.employerId, rq)];
    if (role.hasSpecificLink && link) {
      const destination = verifyDestination(link, config);
      if (!destination.ok || !role.applicationRef || destination.applicationRef !== role.applicationRef) {
        markUnverified(role, fx, 'application_ref_conflict');
        return;
      }
      role.flowStep = 'specific_link_opened';
      fx.navigate({ type: 'open_url', url: link, linkKind: 'application_specific', sameSession: true, requisitionId: rq, accountId: role.accountId });
      return;
    }
  }
  if (attempt === 'initial' || attempt === 'after_specific_link') {
    if (role.flowStep === 'refreshed') return;
    role.flowStep = 'refreshed';
    fx.navigate({ type: 'refresh_candidate_home', sameSession: true, requisitionId: rq, accountId: role.accountId });
    return;
  }
  markUnverified(role, fx, reason); // after_refresh: refresh happens once, then stop
}

function applyStatus(role, label, observedAt, config, fx) {
  const t = time(observedAt);
  const last = role.statusObservedAt ? time(role.statusObservedAt) : null;
  const rq = role.requisitionId;
  if (last !== null && t < last) { fx.log('stale_status_ignored', { requisitionId: rq }); return; }
  if (last !== null && t === last && label !== role.employerStatus) {
    if (addReview(role, 'conflicting_status')) fx.event('status_conflict', { requisitionId: rq, labels: [role.employerStatus, label] });
    return;
  }
  role.lastSuccessfulCheckAt = observedAt;
  role.needsRefresh = false;
  role.refreshReason = null;
  const stage = Object.hasOwn(config.statusMap, label) ? config.statusMap[label] : undefined;
  if (stage === undefined) {
    if (role.unreviewedStatus !== label) {
      role.unreviewedStatus = label;
      addReview(role, 'unfamiliar_status');
      fx.event('status_needs_review', { requisitionId: rq, label });
    }
    return;
  }
  role.unreviewedStatus = null;
  role.reviewReasons = role.reviewReasons.filter((r) => r !== 'unfamiliar_status');
  role.needsReview = role.reviewReasons.length > 0;
  if (label === role.employerStatus) return;
  const from = role.employerStatus;
  role.employerStatus = label;
  role.statusSource = SOURCE;
  role.statusObservedAt = observedAt;
  fx.event('status_changed', { requisitionId: rq, from, to: label, mappedStage: stage });
  if (role.manualStage) {
    if (role.manualStage !== stage) fx.suggest('review_stage_difference', { requisitionId: rq, manualStage: role.manualStage, mappedStage: stage });
  } else {
    role.ascendStage = stage;
  }
}

// ---------- views and guards ----------

export function roleView(role, { now = null, maxAgeMs = 24 * 3600 * 1000 } = {}) {
  const age = now && role.lastSuccessfulCheckAt ? time(now) - time(role.lastSuccessfulCheckAt) : null;
  const label = role.tracking === 'connected' ? role.employerStatus
    : role.tracking === 'match_unverified' && role.receiptConfirmed ? PORTAL_MATCH_UNVERIFIED
    : role.receiptConfirmed ? 'Application received' : null;
  return {
    requisitionId: role.requisitionId,
    label,
    employerStatus: role.employerStatus,
    source: role.statusSource,
    lastSuccessfulCheckAt: role.lastSuccessfulCheckAt,
    ascendStage: role.ascendStage,
    tracking: role.tracking,
    needsRefresh: role.needsRefresh || (age !== null && age > maxAgeMs),
    needsReview: role.needsReview,
  };
}

/** Lists paths in a value meant for storage or logs that hold a URL or a credential-shaped key. */
export function findPersistenceViolations(value, path = '$') {
  const found = [];
  if (typeof value === 'string') {
    if (/[a-z][a-z0-9+.-]*:\/\//i.test(value)) found.push(`${path}: url`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => found.push(...findPersistenceViolations(v, `${path}[${i}]`)));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(k.toLowerCase())) found.push(`${path}.${k}: forbidden key`);
      found.push(...findPersistenceViolations(v, `${path}.${k}`));
    }
  }
  return found;
}

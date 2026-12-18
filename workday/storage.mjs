// storage.mjs: standalone offline persistence prototype. Fictional domain; not wired to any application.
// Node 24, built-ins only. Every ingest and review retry runs as one BEGIN IMMEDIATE transaction.
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';

import { isAbsolute } from 'node:path';
import { openSync, closeSync, lstatSync } from 'node:fs';
import { applyObservation, createState, defineEmployerConfig, roleKeyOf } from './workday-tracking.mjs';

const FIELDS = ['member', 'employer', 'mailbox', 'source', 'eventId', 'role', 'kind', 'logicalTime'];
export const TABLES = Object.freeze(['member_state', 'seen', 'proof', 'history', 'alerts', 'review']);
const LIMITS = { retention: 1000, proofs: 4096, alerts: 256, reviews: 256 };
const SCHEMA = `
CREATE TABLE settings(id INTEGER PRIMARY KEY CHECK(id=1), format TEXT, policy TEXT);
CREATE TABLE member_state(member TEXT PRIMARY KEY, version INTEGER NOT NULL, body TEXT NOT NULL);
CREATE TABLE proof(scope TEXT PRIMARY KEY, fp TEXT NOT NULL, member TEXT NOT NULL);
CREATE INDEX proof_member ON proof(member);
CREATE TABLE seen(scope TEXT PRIMARY KEY REFERENCES proof(scope), outcome TEXT NOT NULL);
CREATE TABLE history(seq INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT, entry TEXT NOT NULL);
CREATE TABLE alerts(id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT, alert TEXT NOT NULL);
CREATE TABLE review(scope TEXT NOT NULL, fp TEXT NOT NULL, reason TEXT NOT NULL,
  resolution TEXT, PRIMARY KEY(scope,fp));`;

export class BusyError extends Error {
  constructor(cause) {
    super('store busy: another writer holds the lock; retry', { cause });
    this.retryable = true;
  }
}
const isBusy = (e) =>
  (e?.errcode & 0xff) === 5 || /database is locked|SQLITE_BUSY/i.test(e?.message ?? '');

// Bounded retry for multi-process callers. This is safe because a failed attempt committed nothing.
export function withRetry(fn, { attempts = 5, delayMs = 20 } = {}) {
  if (
    !Number.isInteger(attempts) ||
    attempts < 1 ||
    attempts > 20 ||
    !Number.isInteger(delayMs) ||
    delayMs < 0 ||
    delayMs > 1000
  )
    throw new RangeError('invalid retry policy');
  for (let i = 1; ; i++) {
    try {
      return fn();
    } catch (e) {
      if (!(e instanceof BusyError) || i >= attempts) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs * i);
    }
  }
}

// Only synthetic envelope fields enter the store. No arbitrary strings or raw payloads.
// A mailbox is an opaque fixture alias, never an address. Source names are canonical.
const patterns = {
  member: /^M-[A-Z0-9]{1,12}$/,
  employer: /^E-[A-Z0-9]{1,12}$/,
  mailbox: /^MB-[A-Z0-9]{1,12}$/,
  source: /^SRC-[A-Z0-9]{1,12}$/,
  eventId: /^L-[0-9]{1,12}$/,
  role: /^R[0-9]{1,10}$/,
  kind: /^(receipt|login|dashboard|tasks|expired)$/,
};
function normalize(input) {
  const e = {};
  for (const f of FIELDS) {
    const v = input?.[f];
    if (
      f === 'logicalTime'
        ? !Number.isSafeInteger(v) || v < 0 || v > 4102444800000
        : typeof v !== 'string' || !patterns[f].test(v)
    )
      throw new TypeError('unsafe field: ' + f);
    e[f] = v;
  }
  if (e.kind === 'receipt' && input.confirmed !== undefined && input.confirmed !== true)
    e.confirmed = false;
  if (e.kind === 'dashboard') {
    if (!['Screen', 'Interview'].includes(input.status)) throw new TypeError('invalid status');
    e.status = input.status;
  }
  if (e.kind === 'tasks') {
    if (typeof input.itemId !== 'string' || !/^T[0-9]{1,10}$/.test(input.itemId))
      throw new TypeError('invalid item');
    e.itemId = input.itemId;
  }
  return e;
}
function safeJson(value) {
  const body = JSON.stringify(value);
  if (!body || /@|:\/\/|www\.|"(?:secret|password|url|token|navigation|cookie|raw|hints)":/i.test(body))
    throw new TypeError('refusing to persist');
  return body;
}
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const scopeOf = (e) => digest([e.member, e.employer, e.mailbox, e.source, e.eventId]);
const hold = (reason) => ({ status: 'held', reason, ack: false });

// Translate the limited fixture vocabulary into the shipped reducer contract.
// Never accept free text, incoming account IDs, URLs, configs or navigation hints.
export function reduceFixture(prior, input) {
  const e = normalize(input);
  const { member: memberId, employer: employerId, role: requisitionId } = e;
  if (e.confirmed === false) return hold('unconfirmed-receipt');
  const mailbox = e.mailbox.toLowerCase();
  const state = prior ?? createState();
  const role = state.roles[roleKeyOf(memberId, employerId, requisitionId)];
  if (
    e.mailbox === 'MB-UNKNOWN' ||
    (role && role.applicationEmail !== mailbox) ||
    (!role && e.kind !== 'receipt')
  )
    return hold('account-ambiguous');
  if (e.kind === 'tasks' && role.tracking !== 'connected') return hold('unconnected');
  const config = defineEmployerConfig({
    employerId,
    portalOrigin: 'https://fiction.invalid',
    sitePath: '/fiction',
    statusMap: { Screen: 'under_review', Interview: 'interview' },
  });
  const obs = {
    memberId,
    employerId,
    source: e.source.toLowerCase(),
    id: e.eventId,
    observedAt: new Date(e.logicalTime).toISOString(),
    kind: e.kind,
  };
  if (e.kind === 'receipt') Object.assign(obs, { requisitionId, applicationEmail: mailbox });
  else obs.email = mailbox;
  if (e.kind === 'login' || e.kind === 'expired')
    Object.assign(obs, { kind: 'login', result: e.kind === 'login' ? 'success' : 'expired' });
  if (e.kind === 'dashboard') {
    // A partial dashboard must not mark sibling roles missing.
    if (
      Object.values(state.roles).some(
        (r) =>
          r.memberId === memberId &&
          r.employerId === employerId &&
          r.applicationEmail === mailbox &&
          r.requisitionId !== requisitionId,
      )
    )
      return hold('partial-dashboard');
    Object.assign(obs, { loaded: true, lists: { active: [{ requisitionId, status: e.status }] } });
  }
  if (e.kind === 'tasks') obs.items = [{ requisitionId, type: 'task', itemId: e.itemId }];
  const out = applyObservation(state, obs, { configs: { [employerId]: config } });
  if (
    out.disposition ||
    out.log.some((l) =>
      [
        'duplicate_observation',
        'account_ambiguous',
        'account_conflict',
        'rejected_observation',
      ].includes(l.event),
    ) ||
    out.state.seenObservationIds.length !== state.seenObservationIds.length + 1
  )
    return hold('reducer-review');
  return { state: out.state, history: out.events, alerts: out.alerts };
}

export class Store {
  #q = new Map();

  constructor(path, { create = false, limits = {}, faults = {} } = {}) {
    if (!isAbsolute(path)) throw new Error('absolute scratch path required');
    const policy = { ...LIMITS, ...limits };
    for (const [name, n] of Object.entries(policy))
      if (!Object.hasOwn(LIMITS, name) || !Number.isSafeInteger(n) || n < 1 || n > LIMITS[name])
        throw new RangeError('invalid limit');
    if (create) closeSync(openSync(path, 'wx', 0o600));
    else if (!lstatSync(path).isFile()) throw new Error('missing database');
    this.limits = Object.freeze(policy);
    this.faults = faults;
    this.db = new DatabaseSync(path);
    try {
      this.db.exec('PRAGMA busy_timeout=0; PRAGMA synchronous=FULL;');
      if (create) {
        this.db.exec('PRAGMA journal_mode=WAL; BEGIN IMMEDIATE;' + SCHEMA);
        this.q("INSERT INTO settings VALUES(1,'fiction-v1',?)").run(JSON.stringify(policy));
        this.db.exec('COMMIT');
      } else {
        const meta = this.q('SELECT * FROM settings WHERE id=1').get();
        if (meta?.format !== 'fiction-v1') throw new Error('unrecognized store');
        const saved = JSON.parse(meta.policy);
        if (
          Object.keys(limits).some((k) => saved[k] !== policy[k]) ||
          Object.keys(LIMITS).some(
            (k) => !Number.isSafeInteger(saved[k]) || saved[k] < 1 || saved[k] > LIMITS[k],
          )
        )
          throw new Error('policy mismatch');
        this.limits = Object.freeze(saved);
        for (const table of TABLES) this.count(table);
      }
    } catch (err) {
      this.db.close();
      throw isBusy(err) ? new BusyError(err) : err;
    }
  }
  q(sql) {
    let s = this.#q.get(sql);
    if (!s) this.#q.set(sql, (s = this.db.prepare(sql)));
    return s;
  }
  close() {
    this.db.close();
  }

  #tx(fn) {
    try {
      this.db.exec('BEGIN IMMEDIATE');
    } catch (e) {
      throw isBusy(e) ? new BusyError(e) : e;
    }
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      try {
        this.db.exec('ROLLBACK');
      } catch {}
      throw isBusy(e) ? new BusyError(e) : e;
    }
  }

  count(table) {
    if (!TABLES.includes(table)) throw new RangeError('unknown table');
    return this.q('SELECT count(*) AS n FROM ' + table).get().n;
  }
  state(member) {
    const row = this.q('SELECT version, body FROM member_state WHERE member=?').get(member);
    return row && { version: row.version, body: JSON.parse(row.body) };
  }
  #hold(scope, fp, reason) {
    if (this.count('review') >= this.limits.reviews) return hold('review-capacity');
    this.q('INSERT INTO review(scope,fp,reason) VALUES(?,?,?)').run(scope, fp, reason);
    return hold(reason);
  }
  // A review permits a retry against fresh evidence, never an override of the reducer.
  retryAfterReview(input) {
    if (
      ['email', 'signedInEmail', 'toEmail', 'applicationEmail', 'accountId'].some((k) =>
        Object.hasOwn(input, k),
      )
    )
      return hold('conflicting-identity');
    const ev = normalize(input);
    return this.#tx(() => {
      const result = this.q("DELETE FROM review WHERE scope=? AND fp=? AND reason!='id-conflict'").run(
        scopeOf(ev),
        digest(ev),
      );
      if (!result.changes) throw new Error('no matching retryable review');
      const outcome = this.#decide(ev);
      if (!outcome.ack) throw new Error('still held for review');
      return outcome;
    });
  }
  ingest(input) {
    const ev = normalize(input);
    if (ev.confirmed === false) return hold('unconfirmed-receipt');
    // The synthetic envelope has exactly one identity authority.
    if (
      ['email', 'signedInEmail', 'toEmail', 'applicationEmail', 'accountId'].some((k) =>
        Object.hasOwn(input, k),
      )
    )
      return hold('conflicting-identity');
    return this.#tx(() => this.#decide(ev));
  }
  #decide(ev) {
    const scope = scopeOf(ev),
      fp = digest(ev);
    // Refuse a missing state or proof row even when the hot cache has expired.
    const row = this.state(ev.member);
    const n = this.q('SELECT count(*) AS n FROM proof WHERE member=?').get(ev.member).n;
    if ((row?.version ?? 0) !== n || (row && row.body.seenObservationIds.length !== n))
      return hold('incomplete-proof');
    const pending = this.q('SELECT reason FROM review WHERE scope=? AND fp=?').get(scope, fp);
    if (pending) return hold(pending.reason);
    const proof = this.q('SELECT fp FROM proof WHERE scope=?').get(scope);
    if (proof) {
      if (proof.fp !== fp) return this.#hold(scope, fp, 'id-conflict');
      const prior = this.q('SELECT outcome FROM seen WHERE scope=?').get(scope);
      return { status: 'duplicate', ack: true, first: prior ? JSON.parse(prior.outcome) : null };
    }
    if (this.count('proof') >= this.limits.proofs) return hold('proof-capacity');
    const out = reduceFixture(row?.body, ev);
    if (out.status === 'held') return this.#hold(scope, fp, out.reason);
    if (this.count('alerts') + out.alerts.length > this.limits.alerts) return hold('alert-capacity');
    const version = (row?.version ?? 0) + 1,
      body = safeJson(out.state);
    const w = row
      ? this.q('UPDATE member_state SET version=?,body=? WHERE member=? AND version=?').run(
          version,
          body,
          ev.member,
          row.version,
        )
      : this.q('INSERT INTO member_state(member,version,body) VALUES (?,?,?)').run(
          ev.member,
          version,
          body,
        );
    if (w.changes !== 1) throw new BusyError(new Error('stale state version'));
    this.faults.afterState?.();
    for (const h of out.history)
      this.q('INSERT INTO history(scope,entry) VALUES(?,?)').run(scope, safeJson(h));
    this.faults.afterHistory?.();
    const alertIds = out.alerts.map((a) =>
      Number(
        this.q('INSERT INTO alerts(scope,alert) VALUES(?,?)').run(scope, safeJson(a)).lastInsertRowid,
      ),
    );
    this.faults.afterAlerts?.();
    const outcome = { status: 'applied', version, alertIds };
    this.q('INSERT INTO proof VALUES(?,?,?)').run(scope, fp, ev.member);
    this.q('INSERT INTO seen VALUES(?,?)').run(scope, safeJson(outcome));
    for (const table of ['seen', 'history']) {
      this.q(
        'DELETE FROM ' +
          table +
          ' WHERE rowid <= (SELECT rowid FROM ' +
          table +
          ' ORDER BY rowid DESC LIMIT 1 OFFSET ?)',
      ).run(this.limits.retention);
    }
    this.faults.beforeCommit?.();
    return { ...outcome, ack: true };
  }
}

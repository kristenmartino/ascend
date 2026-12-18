// Synthetic only. Every test owns its SQLite files.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Store, BusyError, withRetry, TABLES, reduceFixture } from './storage.mjs';
import { createState, observationScopeKey, roleKeyOf } from './workday-tracking.mjs';

const dir = mkdtempSync(join(tmpdir(), 'fictional-storage-'));
after(() => rmSync(dir, { recursive: true, force: true }));
let serial = 0;
const pathFor = () => join(dir, 'test-' + ++serial + '.sqlite');
const event = (n = 1, extra = {}) => ({
  member: 'M-A',
  employer: 'E-A',
  mailbox: 'MB-A',
  source: 'SRC-MAIL',
  eventId: 'L-' + n,
  logicalTime: n,
  role: 'R1',
  kind: 'receipt',
  ...extra,
});
const dashboard = event(2, { kind: 'dashboard', status: 'Screen' });
const task = event(3, { kind: 'tasks', itemId: 'T1' });
const create = (path, limits) => new Store(path, { create: true, limits });
const snapshot = (s) => TABLES.map((t) => s.db.prepare('SELECT * FROM ' + t).all());
const connect = (s) => {
  assert.equal(s.ingest(event()).ack, true);
  assert.equal(s.ingest(dashboard).ack, true);
};

test('explicit bootstrap, no silent recreate, no policy reset', () => {
  const p = pathFor();
  assert.throws(() => new Store(p));
  assert.equal(existsSync(p), false);
  for (const n of [-1, 0, NaN, 1.5, 1001]) assert.throws(() => create(p, { retention: n }), RangeError);
  assert.throws(() => withRetry(() => {}, { attempts: Infinity }), RangeError);
  create(p, { retention: 3 }).close();
  assert.throws(() => create(p));
  assert.throws(() => new Store(p, { limits: { retention: 4 } }));
  const s = new Store(p);
  assert.equal(s.limits.retention, 3);
  s.close();
  rmSync(p);
  assert.throws(() => new Store(p));
  assert.equal(existsSync(p), false);
  writeFileSync(p, '');
  assert.throws(() => new Store(p));
});

test('scopes include member, employer, source and mailbox, conflicting content held', () => {
  const s = create(pathFor());
  for (const fields of [
    {},
    { member: 'M-B' },
    { employer: 'E-B' },
    { source: 'SRC-OTHER' },
    { mailbox: 'MB-B', role: 'R2' },
  ]) {
    const e = event(1, fields);
    assert.equal(s.ingest(e).status, 'applied');
    assert.equal(s.ingest(e).status, 'duplicate');
  }
  assert.equal(s.count('proof'), 5);
  assert.equal(s.state('M-A').version, 4);
  assert.equal(s.state('M-B').version, 1);
  const clash = event(1, { role: 'R9' });
  assert.deepEqual(s.ingest(clash), { status: 'held', ack: false, reason: 'id-conflict' });
  assert.throws(() => s.retryAfterReview(clash));
  assert.equal(s.count('proof'), 5);
  s.close();
});

for (const point of ['afterState', 'afterHistory', 'afterAlerts', 'beforeCommit']) {
  test('atomic rollback and retry at ' + point, () => {
    const p = pathFor(),
      s = create(p);
    connect(s);
    const before = snapshot(s);
    s.faults[point] = () => {
      throw Error('injected');
    };
    assert.throws(() => s.ingest(task), /injected/);
    s.close();
    const r = new Store(p);
    assert.deepEqual(snapshot(r), before);
    assert.equal(r.ingest(task).status, 'applied');
    assert.equal(r.count('alerts'), 1);
    r.close();
    const again = new Store(p);
    assert.equal(again.ingest(task).status, 'duplicate');
    assert.equal(again.count('alerts'), 1);
    assert.equal(again.state('M-A').version, 3);
    again.close();
  });
}

test('exact held retry requires fresh evidence, remains unacknowledged on failure', () => {
  const p = pathFor(),
    a = create(p);
  assert.equal(a.ingest(task).ack, false);
  a.close();
  const s = new Store(p);
  assert.throws(() => s.retryAfterReview(task), /still held/);
  assert.equal(s.count('review'), 1);
  assert.equal(s.count('proof'), 0);
  connect(s);
  assert.equal(s.ingest(task).ack, false);
  assert.throws(() => s.retryAfterReview({ ...task, member: 'M-B' }));
  assert.equal(s.retryAfterReview(task).status, 'applied');
  assert.equal(s.count('review'), 0);
  assert.equal(s.ingest(task).status, 'duplicate');
  assert.equal(s.count('alerts'), 1);
  s.close();
});

test('mailbox ambiguity never acknowledges or connects another account', () => {
  const s = create(pathFor());
  connect(s);
  s.ingest(event(1, { mailbox: 'MB-B', role: 'R2' }));
  const before = s.state('M-A');
  for (const mailbox of ['MB-UNKNOWN', 'MB-A']) {
    const e = event(8, { role: 'R2', kind: 'login', mailbox });
    assert.equal(s.ingest(e).ack, false);
    assert.throws(() => s.retryAfterReview(e));
  }
  assert.deepEqual(s.state('M-A'), before);
  assert.equal(s.ingest(event(8, { role: 'R2', kind: 'login', mailbox: 'MB-B' })).ack, true);
  const body = s.state('M-A').body;
  assert.equal(body.roles[roleKeyOf('M-A', 'E-A', 'R2')].tracking, 'unverified');
  assert.equal(Object.values(body.portals)[0].accounts.a1.account, 'unknown');
  assert.equal(s.count('review'), 2);
  s.close();
});

test('actual reducer held_for_review on ambiguous legacy keys is never treated as success', () => {
  const mixed = reduceFixture(
    reduceFixture(createState(), event()).state,
    event(2, { mailbox: 'MB-B', role: 'R2' }),
  ).state;
  mixed.seenObservationIds.push(
    observationScopeKey({ memberId: 'M-A', employerId: 'E-A', source: 'src-mail', id: 'L-3' }),
  );
  const copy = structuredClone(mixed);
  assert.deepEqual(reduceFixture(mixed, event(3, { mailbox: 'MB-C', role: 'R3' })), {
    ack: false,
    status: 'held',
    reason: 'reducer-review',
  });
  assert.deepEqual(mixed, copy);
});

test('alert, review and proof limits stop before acknowledgment, without partial state', () => {
  const s = create(pathFor(), { alerts: 1, reviews: 1, proofs: 4 });
  connect(s);
  s.ingest(task);
  const before = s.state('M-A');
  assert.equal(s.ingest(event(4, { kind: 'tasks', itemId: 'T2' })).reason, 'alert-capacity');
  assert.equal(s.ingest(event(5, { mailbox: 'MB-X' })).ack, false);
  assert.equal(s.ingest(event(6, { mailbox: 'MB-X' })).reason, 'review-capacity');
  assert.deepEqual(s.state('M-A'), before);
  assert.equal(s.ingest(event(7)).ack, true);
  assert.equal(s.ingest(event(8)).reason, 'proof-capacity');
  assert.equal(s.ingest(task).status, 'duplicate');
  assert.equal(s.count('alerts'), 1);
  assert.equal(s.count('review'), 1);
  s.close();
});

test('1005+ new IDs, bounded detail, restart and missing proof', () => {
  const p = pathFor(),
    s = create(p);
  s.ingest(event());
  s.ingest(event(1, { mailbox: 'MB-B', role: 'R2' }));
  for (let i = 2; i <= 1006; i++)
    assert.equal(s.ingest(event(i, { role: 'R' + (i + 1), member: 'M-' + i })).ack, true);
  assert.equal(s.count('seen'), 1000);
  assert.equal(s.count('history'), 1000);
  s.close();
  const b = new Store(p);
  for (const e of [event(), event(1, { mailbox: 'MB-B', role: 'R2' })]) {
    assert.equal(b.ingest(e).status, 'duplicate');
    assert.equal(b.ingest({ ...e, logicalTime: 9999 }).ack, false);
  }
  assert.equal(b.state('M-A').version, 2);
  b.db.exec('DELETE FROM proof WHERE rowid=1');
  assert.equal(b.ingest(event()).reason, 'incomplete-proof');
  b.close();
});

test('no raw text, addresses, transient hints or auth material in files or rows', () => {
  const p = pathFor(),
    s = create(p);
  const needle = 'PRIVATE-FIXTURE';
  s.ingest({
    ...event(),
    raw: needle,
    replyTo: 'example@example.test',
    jobTitle: needle,
    navigation: ['https://example.test/' + needle],
    candidateHomeLink: 'https://example.test/' + needle,
    token: needle,
  });
  s.ingest(event(2, { kind: 'login' }));
  for (const f of ['member', 'mailbox', 'employer', 'role', 'source', 'eventId', 'kind'])
    assert.throws(() => s.ingest(event(3, { [f]: needle })));
  assert.throws(() => s.ingest({ ...dashboard, status: needle }));
  const bad = /PRIVATE-FIXTURE|example@|https?:|await_my_applications|example\.test/;
  assert.doesNotMatch(JSON.stringify(snapshot(s)), bad);
  assert.doesNotMatch(JSON.stringify(snapshot(s)), /@/);
  for (const name of readdirSync(dir))
    if (join(dir, name).startsWith(p)) assert.doesNotMatch(readFileSync(join(dir, name), 'latin1'), bad);
  s.close();
  assert.doesNotMatch(readFileSync(p, 'latin1'), bad);
});

test('two open connections observe atomic visibility and retry contention', () => {
  const p = pathFor(),
    a = create(p),
    b = new Store(p);
  a.faults.afterState = () => {
    assert.equal(b.state('M-A'), undefined);
    assert.throws(() => withRetry(() => b.ingest(dashboard), { attempts: 2, delayMs: 1 }), BusyError);
  };
  a.ingest(event());
  assert.equal(b.ingest(dashboard).version, 2);
  assert.deepEqual(a.state('M-A'), b.state('M-A'));
  a.close();
  b.close();
});

test('independent process contends, crashes before commit, restarts after lost acknowledgment', () => {
  const p = pathFor(),
    s = create(p);
  const child = (mode, expected) => {
    const code = `
   import {Store,BusyError} from './storage.mjs';
   const db=new Store(process.argv[1]);
   if(process.argv[2]==='crash') db.faults.beforeCommit=()=>process.exit(71);
   try {
     const out=db.ingest(JSON.parse(process.argv[3]));
     process.exit(out.status==='applied'?72:73);
   } catch(e){if(e instanceof BusyError)process.exit(70);throw e}
  `;
    const r = spawnSync(
      process.execPath,
      [
        '--permission',
        '--allow-fs-read=.',
        '--allow-fs-read=' + dir,
        '--allow-fs-write=' + dir,
        '--input-type=module',
        '-e',
        code,
        p,
        mode,
        JSON.stringify(task),
      ],
      { cwd: new URL('.', import.meta.url), env: {}, timeout: 10000, encoding: 'utf8' },
    );
    assert.equal(r.status, expected, r.stderr || String(r.error));
  };
  s.faults.afterState = () => child('overlap', 70);
  s.ingest(event());
  s.faults = {};
  s.ingest(dashboard);
  s.close();
  child('crash', 71);
  const b = new Store(p);
  assert.equal(b.count('alerts'), 0);
  assert.equal(b.state('M-A').version, 2);
  b.close();
  child('committed', 72);
  const c = new Store(p);
  assert.equal(c.ingest(task).status, 'duplicate');
  assert.equal(c.count('alerts'), 1);
  assert.equal(c.state('M-A').version, 3);
  c.close();
});

test('history and an actual alert roll back before commit and recover once', () => {
  const p = pathFor(),
    s = create(p);
  s.ingest(event());
  const before = snapshot(s);
  s.faults.afterHistory = () => {
    assert.ok(s.count('history') > before[TABLES.indexOf('history')].length);
    throw Error('after events');
  };
  assert.throws(() => s.ingest(dashboard), /after events/);
  assert.deepEqual(snapshot(s), before);
  s.faults = {};
  s.ingest(dashboard);
  s.faults.afterAlerts = () => {
    assert.equal(s.count('alerts'), 1);
    throw Error('after alert');
  };
  assert.throws(() => s.ingest(task), /after alert/);
  assert.equal(s.count('alerts'), 0);
  s.faults = {};
  assert.equal(s.ingest(task).ack, true);
  assert.equal(s.count('alerts'), 1);
  s.close();
});

test('a single-role page cannot mark a sibling missing or consume the observation', () => {
  const s = create(pathFor());
  s.ingest(event());
  s.ingest(event(4, { role: 'R2' }));
  const before = s.state('M-A');
  assert.deepEqual(s.ingest(dashboard), { status: 'held', ack: false, reason: 'partial-dashboard' });
  assert.deepEqual(s.state('M-A'), before);
  s.close();
});

test('unconfirmed receipt, conflicting identity and wrong role cannot consume a corrected ID', () => {
  const s = create(pathFor());
  assert.equal(s.ingest({ ...event(), confirmed: false }).ack, false);
  assert.equal(s.ingest({ ...event(), signedInEmail: 'other@example.test' }).ack, false);
  assert.equal(s.count('proof'), 0);
  assert.equal(s.ingest({ ...event(), confirmed: true }).ack, true);
  assert.equal(s.ingest(event(2, { role: 'R1', mailbox: 'MB-B' })).ack, false);
  assert.equal(s.ingest(event(2, { role: 'R2', mailbox: 'MB-B' })).ack, true);
  assert.equal(s.count('proof'), 2);
  assert.equal(s.count('review'), 1);
  s.close();
});

'use strict';
/**
 * Missions: daily/weekly goals derived from events the app already records,
 * with one capped XP claim per child, mission and UTC period.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kidscode-missions-'));
process.env.KIDSCODE_DB_PATH = path.join(tmpDir, 'missions.db');
process.env.JWT_SECRET = 'missions-test-secret';
process.env.AI_PROVIDER = 'offline';
require.cache[require.resolve('sqlite3')] = { id: 'sqlite3', filename: 'sqlite3', loaded: true, exports: require('./sqlite3-shim') };

const app = require('../server');
const { initializeDatabase, getDb } = require('../database');

let server;
let base;
const dbGet = (sql, p = []) => new Promise((res, rej) => getDb().get(sql, p, (e, r) => (e ? rej(e) : res(r))));
const dbRun = (sql, p = []) => new Promise((res, rej) => getDb().run(sql, p, function done(e) { if (e) rej(e); else res(this); }));
const dbAll = (sql, p = []) => new Promise((res, rej) => getDb().all(sql, p, (e, r) => (e ? rej(e) : res(r || []))));

async function http(method, url, body, token) {
  const res = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: res.status, body: json };
}

async function child(username) {
  const r = await http('POST', '/api/register', { username, email: `${username}@example.com`, password: 'secret123', age: 14 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { id: r.body.user.id, token: r.body.token };
}

const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const old = () => new Date(Date.now() - 30 * 86400000).toISOString().replace('T', ' ').slice(0, 19);
const finishedDuel = async (userId, when) => {
  const r = await dbRun(
    "INSERT INTO duel_matches (mode, difficulty, status, challenge_json, created_by, finished_at) VALUES ('code_race','easy','finished','{}',?,?)",
    [userId, when],
  );
  await dbRun('INSERT INTO duel_participants (match_id, user_id) VALUES (?, ?)', [r.lastID, userId]);
};
const xpOf = async (token) => (await http('GET', '/api/me', null, token)).body.user.xp || 0;
const find = (missions, id) => missions.find((m) => m.id === id);

test.before(async () => {
  await initializeDatabase();
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  server.close();
  try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
});

test('mission goals derive progress from existing events and stay child-only', async () => {
  const a = await child('missions_asha');
  const b = await child('missions_brahim');
  const parent = await http('POST', '/api/parent/register', {
    email: 'missions_parent@example.com', password: 'secret123', firstName: 'M', lastName: 'P', phoneNumber: '0700000099',
  });
  assert.equal(parent.status, 200, JSON.stringify(parent.body));

  assert.equal((await http('GET', '/api/missions')).status, 401, 'guests cannot list missions');
  assert.equal((await http('GET', '/api/missions', null, parent.body.token)).status, 403, 'adults cannot play child missions');
  const empty = await http('GET', '/api/missions', null, a.token);
  assert.equal(empty.status, 200, JSON.stringify(empty.body));
  assert.ok(empty.body.periods.day && empty.body.periods.week, 'both UTC period keys are returned');
  assert.equal(find(empty.body.missions, 'daily_lesson').progress, 0);
  assert.equal(find(empty.body.missions, 'daily_lesson').claimable, false);
  for (const m of empty.body.missions) {
    assert.ok(m.target > 0 && m.xp > 0 && m.icon, `mission ${m.id} is fully described`);
    assert.ok(['day', 'week'].includes(m.period));
  }

  for (const lessonId of [1, 2, 3]) {
    await dbRun('INSERT INTO progress (user_id, lesson_id, completed, updated_at) VALUES (?, ?, 1, ?)', [a.id, lessonId, stamp()]);
  }
  await dbRun('INSERT INTO progress (user_id, lesson_id, completed, updated_at) VALUES (?, ?, 1, ?)', [a.id, 99, old()]);
  await finishedDuel(a.id, stamp());
  await finishedDuel(a.id, old());
  await dbRun('INSERT INTO code_history (user_id, title, code, created_at) VALUES (?, ?, ?, ?)', [a.id, 't', 'x', stamp()]);
  await dbRun('INSERT INTO code_history (user_id, title, code, created_at) VALUES (?, ?, ?, ?)', [a.id, 't', 'x', old()]);
  await dbRun('INSERT INTO progress (user_id, lesson_id, completed, updated_at) VALUES (?, ?, 1, ?)', [b.id, 1, stamp()]);

  const mine = (await http('GET', '/api/missions', null, a.token)).body.missions;
  assert.equal(find(mine, 'daily_lesson').progress, 1, 'one lesson today');
  assert.equal(find(mine, 'daily_lesson').claimable, true);
  assert.equal(find(mine, 'weekly_lessons').progress, 3, 'three lessons this week');
  assert.equal(find(mine, 'daily_duel').progress, 1, 'one finished Arena duel today');
  assert.equal(find(mine, 'daily_code').progress, 1, 'one code save today');
  const theirs = (await http('GET', '/api/missions', null, b.token)).body.missions;
  assert.equal(find(theirs, 'weekly_lessons').progress, 1, 'another child\'s work is not counted');
  assert.equal(find(theirs, 'weekly_lessons').claimable, false);
});

test('a mission reward is locked until earned and claimed once per UTC period', async () => {
  const c = await child('missions_claim');
  const locked = await http('POST', '/api/missions/daily_lesson/claim', null, c.token);
  assert.equal(locked.status, 409, 'an unearned mission cannot be claimed');
  assert.equal(locked.body.code, 'mission_locked');
  const before = await xpOf(c.token);

  assert.equal((await http('POST', '/api/missions/nope/claim', null, c.token)).status, 404, 'unknown missions are rejected');
  await dbRun('INSERT INTO progress (user_id, lesson_id, completed, updated_at) VALUES (?, ?, 1, ?)', [c.id, 1, stamp()]);
  const claimed = await http('POST', '/api/missions/daily_lesson/claim', null, c.token);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
  assert.equal(claimed.body.xp, 20);
  assert.equal((await xpOf(c.token)) - before, 20, 'XP is added exactly once');

  const replay = await http('POST', '/api/missions/daily_lesson/claim', null, c.token);
  assert.equal(replay.status, 409, 'a second claim in the same period is refused');
  assert.equal(replay.body.code, 'mission_claimed');
  assert.equal(await xpOf(c.token), before + 20, 'a replayed claim pays nothing');

  assert.equal((await http('POST', '/api/missions/weekly_lessons/claim', null, c.token)).status, 409, 'the weekly goal still needs three lessons');
  for (const lessonId of [2, 3]) {
    await dbRun('INSERT INTO progress (user_id, lesson_id, completed, updated_at) VALUES (?, ?, 1, ?)', [c.id, lessonId, stamp()]);
  }
  const weekly = await http('POST', '/api/missions/weekly_lessons/claim', null, c.token);
  assert.equal(weekly.status, 200, JSON.stringify(weekly.body));
  assert.equal(await xpOf(c.token), before + 70, 'daily and weekly rewards are independent');

  const rows = await dbAll('SELECT mission_id, period, xp, progress, claimed_at FROM mission_claims WHERE user_id = ?', [c.id]);
  assert.equal(rows.length, 2, 'one auditable row per claim');
  assert.equal(rows.find((r) => r.mission_id === 'daily_lesson').xp, 20);
  assert.ok(rows.every((r) => r.claimed_at && r.period));
  await assert.rejects(
    dbRun('INSERT INTO mission_claims (user_id, mission_id, period, xp) VALUES (?, ?, ?, ?)', [c.id, 'daily_lesson', '2026-11-28', 20]),
    'the primary key blocks duplicate claims even without the route check',
  );
});

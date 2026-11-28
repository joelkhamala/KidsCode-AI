'use strict';
/**
 * Classroom competitions: teacher-created, time-boxed contests whose standings
 * are derived from the teacher's active students and their existing XP events.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kidscode-competitions-'));
process.env.KIDSCODE_DB_PATH = path.join(tmpDir, 'competitions.db');
process.env.JWT_SECRET = 'competitions-test-secret';
process.env.AI_PROVIDER = 'offline';
require.cache[require.resolve('sqlite3')] = { id: 'sqlite3', filename: 'sqlite3', loaded: true, exports: require('./sqlite3-shim') };

const app = require('../server');
const { initializeDatabase, getDb } = require('../database');

let server;
let base;
const dbGet = (sql, p = []) => new Promise((res, rej) => getDb().get(sql, p, (e, r) => (e ? rej(e) : res(r))));
const dbRun = (sql, p = []) => new Promise((res, rej) => getDb().run(sql, p, function done(e) { if (e) rej(e); else res(this); }));

async function http(method, url, body, token) {
  const res = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body == null ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: res.status, body: json };
}

async function teacher(email) {
  const r = await http('POST', '/api/teacher/register', {
    email, password: 'secret123', firstName: 'Test', lastName: 'Teacher', phoneNumber: '0700000000',
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { id: r.body.teacher?.id || r.body.user?.id, token: r.body.token };
}
async function child(username) {
  const r = await http('POST', '/api/register', { username, email: `${username}@example.com`, password: 'secret123', age: 14 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { id: r.body.user.id, token: r.body.token };
}
async function enroll(teacherId, studentId, className) {
  await dbRun(
    "INSERT INTO teacher_student_relationships (teacher_id, student_id, class_name, status) VALUES (?, ?, ?, 'active')",
    [teacherId, studentId, className],
  );
}
const within = () => new Date(Date.now() - 60 * 60 * 1000).toISOString();
const later = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();
const sqlTime = (iso) => new Date(iso).toISOString().replace('T', ' ').slice(0, 19);
const oldTime = () => new Date(Date.now() - 7 * 86400000).toISOString().replace('T', ' ').slice(0, 19);

async function duelXp(userId, when, xp) {
  const m = await dbRun(
    "INSERT INTO duel_matches (mode, difficulty, status, challenge_json, created_by, finished_at) VALUES ('code_race','easy','finished','{}',?,?)",
    [userId, when],
  );
  await dbRun('INSERT INTO duel_participants (match_id, user_id) VALUES (?, ?)', [m.lastID, userId]);
  await dbRun('INSERT INTO duel_payouts (match_id, user_id, xp) VALUES (?, ?, ?)', [m.lastID, userId, xp]);
}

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

test('classroom competitions are teacher-only, class-scoped and time-boxed', async () => {
  const owner = await teacher('competition-owner@example.com');
  const other = await teacher('competition-other@example.com');
  const a = await child('comp_a');
  const b = await child('comp_b');
  const c = await child('comp_c');
  const d = await child('comp_d');
  await enroll(owner.id, a.id, '5A');
  await enroll(owner.id, b.id, '5A');
  await enroll(owner.id, c.id, '5B');
  await enroll(other.id, d.id, '5A');

  const payload = { title: 'Friday Code Sprint', className: '5A', startsAt: within(), endsAt: later() };
  assert.equal((await http('GET', '/api/teacher/competitions')).status, 401, 'guests cannot list competitions');
  assert.equal((await http('POST', '/api/teacher/competitions', payload, a.token)).status, 403, 'children cannot create competitions');

  const badClass = await http('POST', '/api/teacher/competitions', { ...payload, className: '9Z' }, owner.token);
  assert.equal(badClass.status, 400, 'a teacher cannot open a competition for a class they do not teach');
  const badDates = await http('POST', '/api/teacher/competitions', { ...payload, startsAt: payload.endsAt }, owner.token);
  assert.equal(badDates.status, 400, 'the window must run forwards');
  const badTitle = await http('POST', '/api/teacher/competitions', { ...payload, title: '' }, owner.token);
  assert.equal(badTitle.status, 400, 'a title is required');

  const created = await http('POST', '/api/teacher/competitions', payload, owner.token);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.competition.id;
  assert.equal(created.body.competition.className, '5A');
  const replay = await http('POST', '/api/teacher/competitions', payload, owner.token);
  assert.equal(replay.status, 409, 'the same competition cannot be created twice');
  assert.equal((await http('GET', '/api/teacher/competitions', null, other.token)).body.competitions.length, 0, 'teachers see only their own contests');
  assert.equal((await http('GET', `/api/teacher/competitions/${id}/standings`, null, other.token)).status, 404, 'another teacher cannot read the standings');

  const badge = await dbGet('SELECT xp_reward FROM achievements WHERE id = 1', []);
  await duelXp(a.id, sqlTime(payload.startsAt), 20);
  await dbRun('INSERT INTO quiz_results (user_id, module_id, score, total_questions, percentage, xp_earned, completed_at) VALUES (?, 1, 5, 5, 100, 30, ?)', [a.id, sqlTime(within())]);
  await dbRun('INSERT INTO mission_claims (user_id, mission_id, period, xp) VALUES (?, ?, ?, 20)', [a.id, 'daily_lesson', '2026-11-28']);
  await dbRun('INSERT INTO user_achievements (user_id, achievement_id) VALUES (?, 1)', [a.id]);
  await dbRun('INSERT INTO mission_claims (user_id, mission_id, period, xp) VALUES (?, ?, ?, 15)', [b.id, 'daily_code', '2026-11-28']);
  await duelXp(b.id, oldTime(), 500);
  await duelXp(c.id, sqlTime(payload.startsAt), 900);
  await duelXp(d.id, sqlTime(payload.startsAt), 900);

  const res = await http('GET', `/api/teacher/competitions/${id}/standings`, null, owner.token);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.competition.id, id);
  const rows = res.body.standings;
  assert.deepEqual(rows.map((r) => r.studentId), [a.id, b.id], 'only active 5A students of this teacher appear');
  assert.equal(rows[0].xp, 70 + badge.xp_reward, 'XP sums qualifying duel, quiz, mission and badge events');
  assert.equal(rows[0].duels, 1);
  assert.equal(rows[1].xp, 15, 'events outside the window do not count');
  assert.equal(rows[1].duels, 0);
  for (const row of rows) {
    assert.ok(row.displayName, 'standings show a learner label');
    assert.equal(row.email, undefined, 'no email is exposed');
    assert.equal(row.phone, undefined, 'no phone number is exposed');
  }
  assert.equal((await http('GET', '/api/teacher/competitions/99999/standings', null, owner.token)).status, 404);
});

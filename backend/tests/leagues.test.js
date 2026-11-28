'use strict';
/**
 * Seasonal leagues and opt-in school championships. League standings read Arena
 * payouts without changing ratings or badges; championships read the teacher's
 * active classes and require an opted-in, teacher-managed school label.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kidscode-leagues-'));
process.env.KIDSCODE_DB_PATH = path.join(tmpDir, 'leagues.db');
process.env.JWT_SECRET = 'leagues-test-secret';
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
const sqlNow = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const within = () => new Date(Date.now() - 3600000).toISOString();
const later = () => new Date(Date.now() + 3600000).toISOString();

async function duel(userId, xp, winnerId = userId) {
  const m = await dbRun(
    "INSERT INTO duel_matches (mode, difficulty, status, challenge_json, created_by, winner_id, finished_at) VALUES ('code_race','easy','finished','{}',?,?,?)",
    [userId, winnerId, sqlNow()],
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

test('seasonal league standings are child-only and leave permanent progress alone', async () => {
  const t = await teacher('league-teacher@example.com');
  const a = await child('league_a');
  const b = await child('league_b');
  const adult = await teacher('league-adult@example.com');
  await duel(a.id, 60);
  await duel(b.id, 30);

  assert.equal((await http('GET', '/api/leagues/current')).status, 401, 'guests cannot see leagues');
  assert.equal((await http('GET', '/api/leagues/current', null, t.token)).status, 403, 'teachers cannot play leagues');

  const beforeRatings = (await dbGet('SELECT COUNT(*) AS n FROM duel_ratings')).n;
  const beforeBadges = (await dbGet('SELECT COUNT(*) AS n FROM user_achievements')).n;
  const res = await http('GET', '/api/leagues/current', null, a.token);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.season.key, new Date().toISOString().slice(0, 7));
  assert.deepEqual(res.body.standings.map((r) => r.studentId), [a.id, b.id]);
  assert.equal(res.body.standings[0].xp, 60);
  assert.equal(res.body.standings[0].wins, 1);
  assert.equal(res.body.standings[0].tier, 'Champion');
  assert.equal(res.body.standings[1].tier, 'Challenger');
  for (const row of res.body.standings) {
    assert.ok(row.name, 'standings show a learner label');
    assert.equal(row.email, undefined, 'no email is exposed');
    assert.equal(row.phone, undefined, 'no phone number is exposed');
  }
  assert.equal((await dbGet('SELECT COUNT(*) AS n FROM duel_ratings')).n, beforeRatings, 'reading a league does not change ratings');
  assert.equal((await dbGet('SELECT COUNT(*) AS n FROM user_achievements')).n, beforeBadges, 'reading a league does not award badges');
  assert.equal(adult.token.length > 0, true);
});

test('school championships require an opted-in teacher label and scoped active classes', async () => {
  const owner = await teacher('champion-owner@example.com');
  const other = await teacher('champion-other@example.com');
  const a = await child('champ_a');
  const b = await child('champ_b');
  const c = await child('champ_c');
  await enroll(owner.id, a.id, '5A');
  await enroll(owner.id, b.id, '5B');
  await enroll(other.id, c.id, '5A');
  await duel(a.id, 25);
  await dbRun('INSERT INTO quiz_results (user_id, module_id, score, total_questions, percentage, xp_earned, completed_at) VALUES (?, 1, 5, 5, 100, 30, ?)', [a.id, sqlNow()]);
  await dbRun('INSERT INTO mission_claims (user_id, mission_id, period, xp) VALUES (?, ?, ?, 20)', [b.id, 'daily_lesson', '2026-11-28']);

  const payload = { title: 'School Cup', classNames: ['5A', '5B'], startsAt: within(), endsAt: later() };
  assert.equal((await http('GET', '/api/teacher/school', null, owner.token)).body.label, null, 'school label starts unset');
  assert.equal((await http('POST', '/api/teacher/championships', payload, owner.token)).status, 400, 'label is required');
  assert.equal((await http('PUT', '/api/teacher/school', { label: '' }, owner.token)).status, 400, 'label cannot be empty');
  assert.equal((await http('PUT', '/api/teacher/school', { label: 'x'.repeat(100) }, owner.token)).status, 400, 'label has a length limit');
  const label = await http('PUT', '/api/teacher/school', { label: 'Sunshine School' }, owner.token);
  assert.equal(label.status, 200, JSON.stringify(label.body));
  assert.equal(label.body.label, 'Sunshine School');
  assert.equal((await http('GET', '/api/teacher/school', null, owner.token)).body.label, 'Sunshine School');

  assert.equal((await http('POST', '/api/teacher/championships', { ...payload, classNames: ['9Z'] }, owner.token)).status, 400, 'classes must be active for this teacher');
  assert.equal((await http('POST', '/api/teacher/championships', { ...payload, endsAt: payload.startsAt }, owner.token)).status, 400, 'window must run forwards');
  const created = await http('POST', '/api/teacher/championships', payload, owner.token);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.championship.id;
  assert.equal(created.body.championship.schoolLabel, 'Sunshine School');
  assert.deepEqual(created.body.championship.classNames, ['5A', '5B']);
  assert.equal((await http('POST', '/api/teacher/championships', payload, owner.token)).status, 409, 'replay is rejected');
  assert.equal((await http('GET', '/api/teacher/championships', null, other.token)).body.championships.length, 0, 'other teachers see no contest');
  assert.equal((await http('GET', `/api/teacher/championships/${id}/standings`, null, other.token)).status, 404, 'other teachers cannot read standings');
  assert.equal((await http('GET', '/api/teacher/championships')).status, 401, 'guests cannot list championships');

  const res = await http('GET', `/api/teacher/championships/${id}/standings`, null, owner.token);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.standings.map((r) => r.studentId), [a.id, b.id], 'only this teacher\'s active classes appear');
  assert.equal(res.body.standings[0].xp, 55, 'XP sums qualifying duel and quiz events');
  assert.equal(res.body.standings[1].xp, 20);
  for (const row of res.body.standings) {
    assert.ok(row.displayName, 'standings show a learner label');
    assert.equal(row.email, undefined, 'no email is exposed');
    assert.equal(row.phone, undefined, 'no phone number is exposed');
  }
  assert.equal((await http('GET', '/api/teacher/championships/99999/standings', null, owner.token)).status, 404);
});

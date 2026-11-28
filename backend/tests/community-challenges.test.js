'use strict';
/**
 * Community challenges: children propose practice prompts, the shared safety
 * gate blocks unsafe or identifying text before publication, and related
 * teachers/parents approve or reject once. Approved prompts never enter ranked duels.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kidscode-community-'));
process.env.KIDSCODE_DB_PATH = path.join(tmpDir, 'community.db');
process.env.JWT_SECRET = 'community-test-secret';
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
async function parent(email) {
  const r = await http('POST', '/api/parent/register', {
    email, password: 'secret123', firstName: 'Test', lastName: 'Parent',
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const row = await dbGet('SELECT id FROM users WHERE email = ?', [email]);
  return { id: row.id, token: r.body.token };
}
async function child(username) {
  const r = await http('POST', '/api/register', { username, email: `${username}@example.com`, password: 'secret123', age: 14 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { id: r.body.user.id, token: r.body.token };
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

test('community challenges are moderated once and approved prompts are practice-only', async () => {
  const owner = await teacher('community-owner@example.com');
  const other = await teacher('community-other@example.com');
  const guardian = await parent('community-parent@example.com');
  const author = await child('community_author');
  const stranger = await child('community_stranger');
  await dbRun(
    "INSERT INTO teacher_student_relationships (teacher_id, student_id, class_name, status) VALUES (?, ?, '7A', 'active')",
    [owner.id, author.id],
  );
  await dbRun('INSERT INTO parent_child_relationships (parent_id, child_id) VALUES (?, ?)', [guardian.id, author.id]);

  const proposal = {
    title: 'Turtle Square',
    prompt: 'Draw a square with four equal sides.',
    starterCode: 'function drawSquare() {\n  // your code here\n}',
    language: 'javascript',
    difficulty: 'easy',
  };
  assert.equal((await http('POST', '/api/community-challenges', proposal)).status, 401, 'guests cannot propose');
  assert.equal((await http('POST', '/api/community-challenges', proposal, owner.token)).status, 403, 'teachers cannot propose');
  assert.equal((await http('GET', '/api/community-challenges/approved')).status, 401, 'guests cannot see approved prompts');
  assert.equal((await http('GET', '/api/community-challenges/approved', null, owner.token)).status, 403, 'teachers cannot use the child practice list');

  const created = await http('POST', '/api/community-challenges', proposal, author.token);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.challenge.status, 'pending');
  assert.equal((await http('POST', '/api/community-challenges', proposal, author.token)).status, 409, 'replaying a proposal is rejected');
  const unsafe = await http('POST', '/api/community-challenges', { ...proposal, title: 'Email me', prompt: 'email me at kid@example.com' }, author.token);
  assert.equal(unsafe.status, 422, 'the shared safety gate blocks PII');
  assert.ok(unsafe.body.reasons.includes('email'), JSON.stringify(unsafe.body));

  const mine = await http('GET', '/api/community-challenges/mine', null, author.token);
  assert.equal(mine.status, 200);
  assert.equal(mine.body.challenges.length, 2, 'the blocked proposal is kept for audit');
  const blocked = mine.body.challenges.find((c) => c.status === 'blocked');
  assert.ok(blocked.reasons.includes('email'));
  assert.ok(!blocked.prompt.includes('kid@example.com'), 'raw PII is not stored');
  assert.equal((await http('GET', '/api/community-challenges/mine', null, stranger.token)).body.challenges.length, 0);

  assert.equal((await http('GET', '/api/community-challenges/moderation', null, author.token)).status, 403, 'children cannot moderate');
  assert.equal((await http('GET', '/api/community-challenges/moderation')).status, 401, 'guests cannot moderate');
  assert.equal((await http('GET', '/api/community-challenges/moderation', null, other.token)).body.proposals.length, 0, 'unrelated teachers see no proposals');
  assert.equal((await http('GET', '/api/community-challenges/moderation', null, guardian.token)).body.proposals.length, 1, 'a related parent sees the proposal');
  const queue = await http('GET', '/api/community-challenges/moderation', null, owner.token);
  assert.equal(queue.status, 200);
  assert.equal(queue.body.proposals.length, 1);
  const id = queue.body.proposals[0].id;

  assert.equal((await http('POST', `/api/community-challenges/moderation/${id}/decision`, { decision: 'approve' }, other.token)).status, 404, 'unrelated teacher cannot decide');
  assert.equal((await http('POST', `/api/community-challenges/moderation/${id}/decision`, { decision: 'maybe' }, owner.token)).status, 400, 'decision is an allowlist');
  assert.equal((await http('POST', `/api/community-challenges/moderation/${id}/decision`, { decision: 'approve', note: 'email me at me@example.com' }, owner.token)).status, 422, 'moderator notes use the same safety gate');
  const approved = await http('POST', `/api/community-challenges/moderation/${id}/decision`, { decision: 'approve', note: 'Good clear prompt' }, owner.token);
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal((await http('POST', `/api/community-challenges/moderation/${id}/decision`, { decision: 'reject' }, guardian.token)).status, 409, 'a decision cannot be replayed');
  assert.equal((await http('GET', '/api/community-challenges/moderation', null, owner.token)).body.proposals.length, 0, 'decided proposals leave the queue');

  const list = await http('GET', '/api/community-challenges/approved', null, stranger.token);
  assert.equal(list.status, 200);
  assert.equal(list.body.challenges.length, 1);
  const item = list.body.challenges[0];
  assert.equal(item.title, proposal.title);
  assert.equal(item.starterCode, proposal.starterCode);
  for (const key of ['authorId', 'moderatorId', 'decisionNote', 'email', 'phone']) {
    assert.equal(item[key], undefined, `${key} is not exposed`);
  }
  const after = await http('GET', '/api/community-challenges/mine', null, author.token);
  const own = after.body.challenges.find((c) => c.id === id);
  assert.equal(own.status, 'approved');
  assert.equal(own.moderatorId, undefined, 'the child cannot see who decided');
  assert.equal(own.decisionNote, undefined, 'the child cannot see moderator notes');

  const second = await http('POST', '/api/community-challenges', { ...proposal, title: 'Turtle Triangle' }, author.token);
  assert.equal(second.status, 201);
  const rejected = await http('POST', `/api/community-challenges/moderation/${second.body.challenge.id}/decision`, { decision: 'reject', note: 'Too vague' }, guardian.token);
  assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
  assert.equal((await http('GET', '/api/community-challenges/approved', null, stranger.token)).body.challenges.length, 1, 'rejected prompts are not published');
});

'use strict';
/**
 * Child-created practice challenges. The shared AI safety gate blocks unsafe or
 * identifying text before publication; related teachers/parents decide once,
 * and approved prompts are practice-only — ranked Arena matches use their own bank.
 */
const crypto = require('crypto');
const express = require('express');
const safety = require('./ai/safety');
const { getDb } = require('./database');

const all = (sql, p = []) => new Promise((res, rej) => getDb().all(sql, p, (e, r) => (e ? rej(e) : res(r || []))));
const get = (sql, p = []) => new Promise((res, rej) => getDb().get(sql, p, (e, r) => (e ? rej(e) : res(r))));
const run = (sql, p = []) => new Promise((res, rej) => getDb().run(sql, p, function done(e) { if (e) rej(e); else res(this); }));
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });

const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const LANGS = new Set(['javascript', 'python']);
const LEVELS = new Set(['easy', 'medium', 'hard']);
const reasonsOf = (...groups) => [...new Set(groups.flat().filter(Boolean))];

const VISIBLE = `(
  EXISTS (SELECT 1 FROM teacher_student_relationships t
    WHERE t.teacher_id = ? AND t.student_id = c.author_id AND t.status = 'active')
  OR EXISTS (SELECT 1 FROM parent_child_relationships p
    WHERE p.parent_id = ? AND p.child_id = c.author_id)
)`;
const scopeParams = (req) => [req.user.id, req.user.accountType === 'parent' ? req.user.id : 0];

function screenText(title, prompt, starterCode) {
  const titlePii = safety.redactPII(title);
  const promptPii = safety.redactPII(prompt);
  const codePii = safety.redactPII(starterCode, { isCode: true });
  const reasons = reasonsOf(
    safety.checkText(`${title}\n${prompt}`).reasons,
    safety.checkText(starterCode).reasons,
    titlePii.found, promptPii.found, codePii.found,
  );
  const blocked = !safety.checkText(`${title}\n${prompt}`).ok
    || !safety.checkText(starterCode).ok
    || reasons.includes('bullying')
    || titlePii.found.length > 0 || promptPii.found.length > 0 || codePii.found.length > 0;
  return {
    blocked,
    reasons,
    title: titlePii.text,
    prompt: promptPii.text,
    starterCode: codePii.text,
  };
}

function screenNote(note) {
  if (!note) return { blocked: false, reasons: [], note: null };
  const pii = safety.redactPII(note);
  const reasons = reasonsOf(safety.checkText(note).reasons, pii.found);
  return {
    blocked: !safety.checkText(note).ok || reasons.includes('bullying') || pii.found.length > 0,
    reasons,
    note: pii.text,
  };
}

const parseReasons = (row) => {
  try { return JSON.parse(row.moderation_reasons || '[]'); } catch { return []; }
};
const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (!err.status) console.error('Community challenges route error:', err.message);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not complete the request.', code: err.code });
  }
};

function createCommunityRouter() {
  const router = express.Router();

  router.post('/', wrap(async (req, res) => {
    const title = clean(req.body?.title, 80);
    const prompt = clean(req.body?.prompt, 1000);
    const starterCode = clean(req.body?.starterCode, 5000);
    const language = clean(req.body?.language, 20);
    const difficulty = clean(req.body?.difficulty, 20);
    if (title.length < 3 || prompt.length < 10 || !starterCode || !LANGS.has(language) || !LEVELS.has(difficulty)) {
      throw fail(400, 'Provide a title, prompt, starter code, language and difficulty.', 'invalid_challenge');
    }
    const screened = screenText(title, prompt, starterCode);
    const fingerprint = crypto.createHash('sha256')
      .update(JSON.stringify([screened.title, screened.prompt, screened.starterCode, language]))
      .digest('hex');
    const added = await run(
      `INSERT OR IGNORE INTO community_challenges
        (author_id, title, prompt, starter_code, language, difficulty, fingerprint, status, moderation_reasons)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, screened.title, screened.prompt, screened.starterCode, language, difficulty, fingerprint,
        screened.blocked ? 'blocked' : 'pending', screened.blocked ? JSON.stringify(screened.reasons) : null],
    );
    if (!added.changes) throw fail(409, 'You already proposed that challenge.', 'challenge_exists');
    if (screened.blocked) {
      return res.status(422).json({ error: 'That text is not allowed.', code: 'challenge_blocked', reasons: screened.reasons });
    }
    res.status(201).json({
      challenge: {
        id: added.lastID, title: screened.title, prompt: screened.prompt,
        starterCode: screened.starterCode, language, difficulty, status: 'pending',
      },
    });
  }));

  router.get('/mine', wrap(async (req, res) => {
    const rows = await all(
      `SELECT id, title, prompt, starter_code AS starterCode, language, difficulty, status, moderation_reasons,
        created_at AS createdAt, decided_at AS decidedAt
       FROM community_challenges WHERE author_id = ? ORDER BY id DESC LIMIT 50`,
      [req.user.id],
    );
    res.json({
      challenges: rows.map((row) => ({
        id: row.id, title: row.title, prompt: row.prompt, starterCode: row.starterCode,
        language: row.language, difficulty: row.difficulty, status: row.status,
        reasons: parseReasons(row), createdAt: row.createdAt, decidedAt: row.decidedAt,
      })),
    });
  }));

  router.get('/approved', wrap(async (req, res) => {
    const rows = await all(
      `SELECT id, title, prompt, starter_code AS starterCode, language, difficulty, decided_at AS approvedAt
       FROM community_challenges WHERE status = 'approved' ORDER BY decided_at DESC, id DESC LIMIT 50`,
    );
    res.json({ challenges: rows });
  }));

  return router;
}

function createCommunityModerationRouter() {
  const router = express.Router();

  router.get('/', wrap(async (req, res) => {
    const params = scopeParams(req);
    const rows = await all(
      `SELECT c.id, c.title, c.prompt, c.starter_code AS starterCode, c.language, c.difficulty, c.created_at AS createdAt,
        COALESCE(NULLIF(u.display_name, ''), u.username) AS authorName
       FROM community_challenges c JOIN users u ON u.id = c.author_id
       WHERE c.status = 'pending' AND ${VISIBLE}
       ORDER BY c.created_at DESC, c.id DESC LIMIT 50`,
      params,
    );
    res.json({ proposals: rows });
  }));

  router.post('/:id/decision', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const decision = req.body?.decision;
    if (decision !== 'approve' && decision !== 'reject') {
      throw fail(400, 'Decision must be approve or reject.', 'invalid_decision');
    }
    const params = scopeParams(req);
    const proposal = await get(
      `SELECT c.id, c.status FROM community_challenges c WHERE c.id = ? AND ${VISIBLE}`,
      [id, ...params],
    );
    if (!proposal) throw fail(404, 'Proposal not found.', 'proposal_not_found');
    if (proposal.status !== 'pending') throw fail(409, 'This proposal was already decided.', 'decision_exists');
    const note = screenNote(clean(req.body?.note, 500));
    if (note.blocked) throw fail(422, 'That note is not allowed.', 'invalid_note', note.reasons);
    const updated = await run(
      `UPDATE community_challenges
       SET status = ?, moderator_id = ?, moderator_type = ?, decision_note = ?, decided_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'pending'`,
      [decision === 'approve' ? 'approved' : 'rejected', req.user.id, req.user.accountType, note.note, id],
    );
    if (!updated.changes) throw fail(409, 'This proposal was already decided.', 'decision_exists');
    res.json({ id, status: decision === 'approve' ? 'approved' : 'rejected' });
  }));

  return router;
}

module.exports = { createCommunityRouter, createCommunityModerationRouter };

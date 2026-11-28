'use strict';
/**
 * Teacher classroom competitions. The roster is the teacher's active class
 * relationships; standings are read-only sums of XP and duels from events the
 * app already stores. No child contact details leave the server.
 */
const express = require('express');
const { getDb } = require('./database');

const all = (sql, p = []) => new Promise((res, rej) => getDb().all(sql, p, (e, r) => (e ? rej(e) : res(r || []))));
const get = (sql, p = []) => new Promise((res, rej) => getDb().get(sql, p, (e, r) => (e ? rej(e) : res(r))));
const run = (sql, p = []) => new Promise((res, rej) => getDb().run(sql, p, function done(e) { if (e) rej(e); else res(this); }));
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });

const clean = (v, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const sqlTime = (v) => {
  if (typeof v !== 'string' || v.length > 40) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString().replace('T', ' ').slice(0, 19) : null;
};

const standingsSql = (classCount) => `
  SELECT u.id AS studentId, COALESCE(NULLIF(u.display_name, ''), u.username) AS displayName,
    (SELECT COUNT(*) FROM duel_payouts dp JOIN duel_matches dm ON dm.id = dp.match_id
      WHERE dp.user_id = u.id AND dm.status = 'finished' AND dm.finished_at BETWEEN ? AND ?) AS duels,
    (SELECT COALESCE(SUM(dp.xp), 0) FROM duel_payouts dp JOIN duel_matches dm ON dm.id = dp.match_id
      WHERE dp.user_id = u.id AND dm.finished_at BETWEEN ? AND ?) +
    (SELECT COALESCE(SUM(qr.xp_earned), 0) FROM quiz_results qr
      WHERE qr.user_id = u.id AND qr.completed_at BETWEEN ? AND ?) +
    (SELECT COALESCE(SUM(a.xp_reward), 0) FROM user_achievements ua JOIN achievements a ON a.id = ua.achievement_id
      WHERE ua.user_id = u.id AND ua.unlocked_at BETWEEN ? AND ?) +
    (SELECT COALESCE(SUM(mc.xp), 0) FROM mission_claims mc
      WHERE mc.user_id = u.id AND mc.claimed_at BETWEEN ? AND ?) AS xp
  FROM users u
  JOIN teacher_student_relationships tsr ON tsr.student_id = u.id
  WHERE tsr.teacher_id = ? AND tsr.class_name IN (${new Array(classCount).fill('?').join(', ')}) AND tsr.status = 'active' AND u.account_type = 'child'
  GROUP BY u.id
  ORDER BY xp DESC, studentId ASC`;

async function standingsForClasses({ teacherId, classes, startsAt, endsAt }) {
  const range = [startsAt, endsAt];
  return all(standingsSql(classes.length), [...range, ...range, ...range, ...range, ...range, teacherId, ...classes]);
}

function createClassCompetitionsRouter() {
  const router = express.Router();
  const wrap = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (!err.status) console.error('Competitions route error:', err.message);
      res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not complete the request.', code: err.code });
    }
  };

  router.get('/', wrap(async (req, res) => {
    const rows = await all(
      `SELECT id, title, class_name AS className, starts_at AS startsAt, ends_at AS endsAt, created_at AS createdAt
       FROM class_competitions WHERE teacher_id = ? ORDER BY id DESC LIMIT 50`,
      [req.user.id],
    );
    res.json({ competitions: rows });
  }));

  router.post('/', wrap(async (req, res) => {
    const title = clean(req.body?.title);
    const className = clean(req.body?.className);
    const startsAt = sqlTime(req.body?.startsAt);
    const endsAt = sqlTime(req.body?.endsAt);
    if (!title || !className || !startsAt || !endsAt || Date.parse(startsAt) >= Date.parse(endsAt)
      || Date.parse(endsAt) - Date.parse(startsAt) > 30 * 86400000) {
      throw fail(400, 'Provide a title, an active class and a window of at most 30 days.', 'invalid_competition');
    }
    const active = await get(
      'SELECT 1 FROM teacher_student_relationships WHERE teacher_id = ? AND class_name = ? AND status = ? LIMIT 1',
      [req.user.id, className, 'active'],
    );
    if (!active) throw fail(400, 'That class is not active for this teacher.', 'unknown_class');
    const added = await run(
      'INSERT OR IGNORE INTO class_competitions (teacher_id, title, class_name, starts_at, ends_at) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, title, className, startsAt, endsAt],
    );
    if (!added.changes) throw fail(409, 'This competition already exists.', 'competition_exists');
    res.status(201).json({
      competition: {
        id: added.lastID, title, className, startsAt, endsAt,
      },
    });
  }));

  router.get('/:id/standings', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const comp = await get('SELECT * FROM class_competitions WHERE id = ? AND teacher_id = ?', [id, req.user.id]);
    if (!comp) throw fail(404, 'Competition not found.', 'competition_not_found');
    const standings = await standingsForClasses({
      teacherId: req.user.id, classes: [comp.class_name], startsAt: comp.starts_at, endsAt: comp.ends_at,
    });
    res.json({
      competition: {
        id: comp.id, title: comp.title, className: comp.class_name,
        startsAt: comp.starts_at, endsAt: comp.ends_at,
      },
      standings,
    });
  }));

  return router;
}

module.exports = { createClassCompetitionsRouter, standingsForClasses };

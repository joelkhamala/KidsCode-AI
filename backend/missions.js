'use strict';
/**
 * Child missions: server-defined daily/weekly goals whose progress comes from
 * events the app already records. The browser never supplies progress or XP;
 * one PRIMARY KEY row per (user, mission, UTC period) guards every reward.
 */
const express = require('express');
const { getDb } = require('./database');

const all = (sql, p = []) => new Promise((res, rej) => getDb().all(sql, p, (e, r) => (e ? rej(e) : res(r || []))));
const get = (sql, p = []) => new Promise((res, rej) => getDb().get(sql, p, (e, r) => (e ? rej(e) : res(r))));
const run = (sql, p = []) => new Promise((res, rej) => getDb().run(sql, p, function done(e) { if (e) rej(e); else res(this); }));
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });

const MISSIONS = [
  { id: 'daily_lesson', period: 'day', source: 'lesson', target: 1, xp: 20, icon: '📚' },
  { id: 'daily_duel', period: 'day', source: 'duel', target: 1, xp: 20, icon: '⚔️' },
  { id: 'daily_code', period: 'day', source: 'code', target: 1, xp: 15, icon: '💾' },
  { id: 'weekly_lessons', period: 'week', source: 'lesson', target: 3, xp: 50, icon: '📚' },
  { id: 'weekly_duels', period: 'week', source: 'duel', target: 3, xp: 60, icon: '🏆' },
];
const missionOf = (id) => MISSIONS.find((m) => m.id === id);

const PROGRESS_SQL = {
  lesson: 'SELECT COUNT(DISTINCT lesson_id) AS n FROM progress WHERE user_id = ? AND completed = 1 AND updated_at >= ?',
  duel: `SELECT COUNT(DISTINCT p.match_id) AS n FROM duel_participants p
         JOIN duel_matches m ON m.id = p.match_id
         WHERE p.user_id = ? AND m.status = 'finished' AND m.finished_at >= ?`,
  code: 'SELECT COUNT(*) AS n FROM code_history WHERE user_id = ? AND created_at >= ?',
};

/** UTC day key and Monday-based UTC week key, with matching SQLite bounds. */
function periods() {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const shift = (now.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - shift));
  const week = monday.toISOString().slice(0, 10);
  return { day, week, since: { day: `${day} 00:00:00`, week: `${week} 00:00:00` } };
}

const progressFor = async (source, userId, since) => ((await get(PROGRESS_SQL[source], [userId, since])).n || 0);

async function missionState(userId) {
  const p = periods();
  const rows = await all('SELECT mission_id, period, claimed_at FROM mission_claims WHERE user_id = ?', [userId]);
  const claims = new Map(rows.map((r) => [`${r.mission_id}:${r.period}`, r]));
  const missions = [];
  for (const m of MISSIONS) {
    const done = await progressFor(m.source, userId, p.since[m.period]);
    const claim = claims.get(`${m.id}:${p[m.period]}`);
    missions.push({
      id: m.id, period: m.period, periodKey: p[m.period], icon: m.icon,
      target: m.target, xp: m.xp, progress: Math.min(done, m.target),
      claimable: !claim && done >= m.target, claimed: !!claim, claimedAt: claim?.claimed_at || null,
    });
  }
  return { periods: { day: p.day, week: p.week }, missions };
}

function createMissionsRouter({ authenticateToken }) {
  const router = express.Router();
  router.use(authenticateToken, (req, res, next) => {
    if (req.user.accountType !== 'child') {
      return res.status(403).json({ error: 'Child account required', code: 'CHILD_ACCOUNT_REQUIRED' });
    }
    next();
  });

  const wrap = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (!err.status) console.error('Missions route error:', err.message);
      res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not update missions. Please try again.', code: err.code });
    }
  };

  router.get('/', wrap(async (req, res) => {
    res.json(await missionState(req.user.id));
  }));

  router.post('/:id/claim', wrap(async (req, res) => {
    const mission = missionOf(req.params.id);
    if (!mission) throw fail(404, 'Mission not found.', 'mission_not_found');
    const p = periods();
    const key = p[mission.period];
    const done = await progressFor(mission.source, req.user.id, p.since[mission.period]);
    if (done < mission.target) throw fail(409, 'Finish the goal before claiming it.', 'mission_locked');

    await run('BEGIN IMMEDIATE');
    let added;
    try {
      const fresh = await progressFor(mission.source, req.user.id, p.since[mission.period]);
      if (fresh < mission.target) throw fail(409, 'Finish the goal before claiming it.', 'mission_locked');
      added = await run(
        'INSERT OR IGNORE INTO mission_claims (user_id, mission_id, period, xp, progress) VALUES (?, ?, ?, ?, ?)',
        [req.user.id, mission.id, key, mission.xp, Math.min(fresh, mission.target)],
      );
      if (!added.changes) throw fail(409, 'Mission already claimed.', 'mission_claimed');
      await run('UPDATE users SET xp = xp + ? WHERE id = ?', [mission.xp, req.user.id]);
      await run('COMMIT');
    } catch (err) {
      await run('ROLLBACK').catch(() => {});
      throw err;
    }
    const user = await get('SELECT xp FROM users WHERE id = ?', [req.user.id]);
    res.json({ missionId: mission.id, xp: mission.xp, totalXp: user.xp || 0 });
  }));

  return router;
}

module.exports = { createMissionsRouter };

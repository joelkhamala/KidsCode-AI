'use strict';
/**
 * Seasonal leagues are read-only, time-windowed standings over existing Arena
 * payouts. School championships are opt-in teacher contests over the teacher's
 * own active classes; the school is a verified label, not a new account field.
 */
const express = require('express');
const { getDb } = require('./database');
const { standingsForClasses } = require('./class-competitions');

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
const isoTime = (v) => (typeof v === 'string' ? v.replace(' ', 'T') + 'Z' : v);
const classesOf = (row) => {
  try {
    const parsed = JSON.parse(row.class_names);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (!err.status) console.error('Leagues route error:', err.message);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not complete the request.', code: err.code });
  }
};

function currentSeason() {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const key = `${year}-${String(month + 1).padStart(2, '0')}`;
  return {
    key,
    startsAt: `${key}-01T00:00:00.000Z`,
    endsAt: new Date(Date.UTC(year, month + 1, 1)).toISOString(),
    startsSql: `${key}-01 00:00:00`,
    endsSql: new Date(Date.UTC(year, month + 1, 1)).toISOString().replace('T', ' ').slice(0, 19),
  };
}

const tierFor = (rank, total) => {
  if (rank <= Math.max(1, Math.ceil(total * 0.1))) return 'Champion';
  if (rank <= Math.max(3, Math.ceil(total * 0.3))) return 'Challenger';
  return 'Rising';
};

function createLeaguesRouter() {
  const router = express.Router();
  router.get('/current', wrap(async (req, res) => {
    const season = currentSeason();
    const rows = await all(
      `SELECT u.id AS studentId, COALESCE(NULLIF(u.display_name, ''), u.username) AS name,
         COALESCE(SUM(pay.xp), 0) AS xp,
         COALESCE(SUM(CASE WHEN dm.winner_id = pay.user_id THEN 1 ELSE 0 END), 0) AS wins
       FROM duel_payouts pay
       JOIN duel_matches dm ON dm.id = pay.match_id
       JOIN users u ON u.id = pay.user_id
       WHERE u.account_type = 'child' AND pay.created_at >= ? AND pay.created_at < ?
       GROUP BY u.id ORDER BY xp DESC, studentId ASC LIMIT 50`,
      [season.startsSql, season.endsSql],
    );
    res.json({
      season: { key: season.key, startsAt: season.startsAt, endsAt: season.endsAt },
      standings: rows.map((row, index) => ({
        rank: index + 1,
        studentId: row.studentId,
        name: row.name,
        xp: row.xp,
        wins: row.wins,
        tier: tierFor(index + 1, rows.length),
      })),
    });
  }));
  return router;
}

function createTeacherSchoolRouter() {
  const router = express.Router();
  router.get('/', wrap(async (req, res) => {
    const row = await get('SELECT label FROM teacher_schools WHERE teacher_id = ?', [req.user.id]);
    res.json({ label: row?.label || null });
  }));
  router.put('/', wrap(async (req, res) => {
    const raw = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
    const label = clean(raw, 60);
    if (label.length < 2 || raw.length > 60) throw fail(400, 'Provide a school label of two to sixty characters.', 'invalid_school_label');
    await run(
      `INSERT INTO teacher_schools (teacher_id, label) VALUES (?, ?)
       ON CONFLICT(teacher_id) DO UPDATE SET label = excluded.label, updated_at = CURRENT_TIMESTAMP`,
      [req.user.id, label],
    );
    res.json({ label });
  }));
  return router;
}

function createSchoolChampionshipsRouter() {
  const router = express.Router();

  router.get('/', wrap(async (req, res) => {
    const rows = await all(
      `SELECT c.id, c.title, c.class_names, c.starts_at AS startsAt, c.ends_at AS endsAt, s.label AS schoolLabel
       FROM school_championships c LEFT JOIN teacher_schools s ON s.teacher_id = c.teacher_id
       WHERE c.teacher_id = ? ORDER BY c.id DESC LIMIT 50`,
      [req.user.id],
    );
    res.json({
      championships: rows.map((row) => ({
        id: row.id, title: row.title, classNames: classesOf(row), schoolLabel: row.schoolLabel || null,
        startsAt: isoTime(row.startsAt), endsAt: isoTime(row.endsAt),
      })),
    });
  }));

  router.post('/', wrap(async (req, res) => {
    const title = clean(req.body?.title);
    const classes = [...new Set((Array.isArray(req.body?.classNames) ? req.body.classNames : [])
      .map((value) => clean(value, 40)).filter(Boolean))];
    const startsAt = sqlTime(req.body?.startsAt);
    const endsAt = sqlTime(req.body?.endsAt);
    if (!title || classes.length < 1 || classes.length > 10 || !startsAt || !endsAt
      || Date.parse(startsAt) >= Date.parse(endsAt)
      || Date.parse(endsAt) - Date.parse(startsAt) > 30 * 86400000) {
      throw fail(400, 'Provide a title, active classes and a window of at most 30 days.', 'invalid_championship');
    }
    const school = await get('SELECT label FROM teacher_schools WHERE teacher_id = ?', [req.user.id]);
    if (!school) throw fail(400, 'Set a school label before creating a championship.', 'school_label_required');
    const marks = classes.map(() => '?').join(', ');
    const active = await all(
      `SELECT DISTINCT class_name FROM teacher_student_relationships
       WHERE teacher_id = ? AND status = 'active' AND class_name IN (${marks})`,
      [req.user.id, ...classes],
    );
    if (active.length !== classes.length) throw fail(400, 'Every class must be active for this teacher.', 'unknown_class');
    const added = await run(
      'INSERT OR IGNORE INTO school_championships (teacher_id, title, class_names, starts_at, ends_at) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, title, JSON.stringify(classes), startsAt, endsAt],
    );
    if (!added.changes) throw fail(409, 'This championship already exists.', 'championship_exists');
    res.status(201).json({
      championship: {
        id: added.lastID, title, classNames: classes, schoolLabel: school.label,
        startsAt: isoTime(startsAt), endsAt: isoTime(endsAt),
      },
    });
  }));

  router.get('/:id/standings', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const comp = await get('SELECT * FROM school_championships WHERE id = ? AND teacher_id = ?', [id, req.user.id]);
    if (!comp) throw fail(404, 'Championship not found.', 'championship_not_found');
    const school = await get('SELECT label FROM teacher_schools WHERE teacher_id = ?', [req.user.id]);
    const standings = await standingsForClasses({
      teacherId: req.user.id, classes: classesOf(comp), startsAt: comp.starts_at, endsAt: comp.ends_at,
    });
    res.json({
      competition: {
        id: comp.id, title: comp.title, classNames: classesOf(comp), schoolLabel: school?.label || null,
        startsAt: isoTime(comp.starts_at), endsAt: isoTime(comp.ends_at),
      },
      standings,
    });
  }));

  return router;
}

module.exports = { createLeaguesRouter, createTeacherSchoolRouter, createSchoolChampionshipsRouter };

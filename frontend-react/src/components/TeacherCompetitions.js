import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { teacherAPI } from '../services/api';
import { useToast } from '../context/ToastContext';

/** Teacher-only contests; the server scopes standings to active classes. */
const TeacherCompetitions = ({ students }) => {
  const { t } = useTranslation();
  const { notify } = useToast();
  const classes = useMemo(
    () => [...new Set(students.map((s) => s.className).filter(Boolean))].sort(),
    [students],
  );
  const [list, setList] = useState([]);
  const [standings, setStandings] = useState(null);
  const [form, setForm] = useState({ title: '', className: '', startsAt: '', endsAt: '' });
  const [working, setWorking] = useState(false);

  const localTime = (hours) => new Date(Date.now() + hours * 3600000).toISOString().slice(0, 16);
  useEffect(() => {
    if (classes.length && !form.className) {
      setForm((f) => ({ ...f, className: classes[0], startsAt: localTime(0), endsAt: localTime(24) }));
    }
  }, [classes, form.className]);

  const refresh = useCallback(async () => {
    try {
      setList((await teacherAPI.competitions()).data.competitions || []);
    } catch {
      setList([]);
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const create = async (event) => {
    event.preventDefault();
    setWorking(true);
    try {
      await teacherAPI.createCompetition({
        title: form.title,
        className: form.className,
        startsAt: new Date(form.startsAt).toISOString(),
        endsAt: new Date(form.endsAt).toISOString(),
      });
      setForm((f) => ({ ...f, title: '' }));
      await refresh();
      notify(t('teacher.compCreated'), 'success');
    } catch (err) {
      notify(err.response?.data?.error || t('teacher.compError'), 'error');
    } finally {
      setWorking(false);
    }
  };

  const view = async (id) => {
    try {
      setStandings((await teacherAPI.competitionStandings(id)).data);
    } catch (err) {
      notify(err.response?.data?.error || t('teacher.compError'), 'error');
    }
  };

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  return (
    <section className="space-y-5" aria-labelledby="teacher-competitions-title">
      <div className="card p-5 sm:p-7">
        <h2 id="teacher-competitions-title" className="font-display text-2xl text-slate-800">🏅 {t('teacher.compTitle')}</h2>
        <p className="text-sm font-semibold text-slate-500 mt-1">{t('teacher.compHelp')}</p>
        {classes.length ? (
          <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={create}>
            <div>
              <label className="form-label" htmlFor="comp-title">{t('teacher.compName')}</label>
              <input id="comp-title" className="form-input" value={form.title} onChange={set('title')} maxLength={80} required />
            </div>
            <div>
              <label className="form-label" htmlFor="comp-class">{t('teacher.compClass')}</label>
              <select id="comp-class" className="form-input" value={form.className} onChange={set('className')} required>
                {classes.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </div>
            <div>
              <label className="form-label" htmlFor="comp-start">{t('teacher.compStart')}</label>
              <input id="comp-start" className="form-input" type="datetime-local" value={form.startsAt} onChange={set('startsAt')} required />
            </div>
            <div>
              <label className="form-label" htmlFor="comp-end">{t('teacher.compEnd')}</label>
              <input id="comp-end" className="form-input" type="datetime-local" value={form.endsAt} onChange={set('endsAt')} required />
            </div>
            <button type="submit" className="btn-primary sm:col-span-2 justify-center" disabled={working}>{t('teacher.compCreate')}</button>
          </form>
        ) : (
          <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm font-semibold text-slate-600">{t('teacher.compNoClass')}</p>
        )}
      </div>

      <div className="card p-5 sm:p-7">
        {list.length === 0 ? (
          <p className="text-sm font-semibold text-slate-600">{t('teacher.compEmpty')}</p>
        ) : (
          <ul className="space-y-2">
            {list.map((comp) => (
              <li key={comp.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3">
                <span className="font-bold text-slate-800">{comp.title} · {comp.className}</span>
                <button type="button" className="btn-secondary" onClick={() => view(comp.id)}>{t('teacher.compView')}</button>
              </li>
            ))}
          </ul>
        )}
        {standings && (
          <div className="mt-5 border-t border-slate-200 pt-4">
            <h3 className="font-display text-xl text-slate-800">{standings.competition.title}</h3>
            <table className="mt-3 w-full text-left text-sm">
              <thead>
                <tr className="text-slate-500">
                  <th scope="col">{t('teacher.compRank')}</th>
                  <th scope="col">{t('teacher.compStudent')}</th>
                  <th scope="col">{t('teacher.compPoints')}</th>
                  <th scope="col">{t('teacher.compDuels')}</th>
                </tr>
              </thead>
              <tbody>
                {standings.standings.map((row, index) => (
                  <tr key={row.studentId} className="border-t border-slate-100 font-semibold text-slate-700">
                    <td>{index + 1}</td>
                    <td>{row.displayName}</td>
                    <td>{row.xp}</td>
                    <td>{row.duels}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};

export default TeacherCompetitions;

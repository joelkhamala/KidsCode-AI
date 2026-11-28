import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { teacherAPI } from '../services/api';
import { useToast } from '../context/ToastContext';

/** Opt-in school label and championships over the teacher's active classes. */
const TeacherChampionships = ({ students }) => {
  const { t } = useTranslation();
  const { notify } = useToast();
  const classes = useMemo(
    () => [...new Set(students.map((s) => s.className).filter(Boolean))].sort(),
    [students],
  );
  const [label, setLabel] = useState(null);
  const [labelInput, setLabelInput] = useState('');
  const [list, setList] = useState([]);
  const [standings, setStandings] = useState(null);
  const [form, setForm] = useState({ title: '', classNames: [], startsAt: '', endsAt: '' });
  const [working, setWorking] = useState(false);

  const localTime = (hours) => new Date(Date.now() + hours * 3600000).toISOString().slice(0, 16);
  useEffect(() => {
    if (classes.length && !form.classNames.length) {
      setForm((f) => ({ ...f, classNames: [classes[0]], startsAt: localTime(0), endsAt: localTime(24) }));
    }
  }, [classes, form.classNames.length]);

  const refresh = useCallback(async () => {
    try {
      const [school, competitions] = await Promise.all([teacherAPI.getSchool(), teacherAPI.championships()]);
      setLabel(school.data.label);
      setLabelInput(school.data.label || '');
      setList(competitions.data.championships || []);
    } catch {
      setList([]);
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const saveLabel = async (event) => {
    event.preventDefault();
    setWorking(true);
    try {
      const res = await teacherAPI.setSchool(labelInput);
      setLabel(res.data.label);
      notify(t('teacher.schoolSaved'), 'success');
      await refresh();
    } catch (err) {
      notify(err.response?.data?.error || t('teacher.champError'), 'error');
    } finally {
      setWorking(false);
    }
  };

  const create = async (event) => {
    event.preventDefault();
    setWorking(true);
    try {
      await teacherAPI.createChampionship({
        title: form.title,
        classNames: form.classNames,
        startsAt: new Date(form.startsAt).toISOString(),
        endsAt: new Date(form.endsAt).toISOString(),
      });
      setForm((f) => ({ ...f, title: '' }));
      await refresh();
      notify(t('teacher.champCreated'), 'success');
    } catch (err) {
      notify(err.response?.data?.error || t('teacher.champError'), 'error');
    } finally {
      setWorking(false);
    }
  };

  const view = async (id) => {
    try {
      setStandings((await teacherAPI.championshipStandings(id)).data);
    } catch (err) {
      notify(err.response?.data?.error || t('teacher.champError'), 'error');
    }
  };

  const toggleClass = (name) => setForm((f) => ({
    ...f,
    classNames: f.classNames.includes(name) ? f.classNames.filter((c) => c !== name) : [...f.classNames, name],
  }));
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  return (
    <section className="space-y-5" aria-labelledby="teacher-championships-title">
      <div className="card p-5 sm:p-7">
        <h2 id="teacher-championships-title" className="font-display text-2xl text-slate-800">🏫 {t('teacher.schoolTitle')}</h2>
        <p className="text-sm font-semibold text-slate-500 mt-1">{t('teacher.schoolLabelHelp')}</p>
        <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={saveLabel}>
          <div className="min-w-48 flex-1">
            <label className="form-label" htmlFor="school-label">{t('teacher.schoolLabel')}</label>
            <input id="school-label" className="form-input" value={labelInput} onChange={(e) => setLabelInput(e.target.value)} maxLength={60} required />
          </div>
          <button type="submit" className="btn-primary" disabled={working}>{t('teacher.schoolSave')}</button>
        </form>
        {label && <p className="mt-2 text-sm font-bold text-emerald-700">✓ {label}</p>}
      </div>

      <div className="card p-5 sm:p-7">
        <h3 className="font-display text-xl text-slate-800">{t('teacher.champTitle')}</h3>
        <p className="text-sm font-semibold text-slate-500 mt-1">{t('teacher.champHelp')}</p>
        {classes.length ? (
          <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={create}>
            <div>
              <label className="form-label" htmlFor="champ-title">{t('teacher.compName')}</label>
              <input id="champ-title" className="form-input" value={form.title} onChange={set('title')} maxLength={80} required />
            </div>
            <fieldset className="rounded-xl border border-slate-200 p-3">
              <legend className="form-label">{t('teacher.champClasses')}</legend>
              <div className="flex flex-wrap gap-3">
                {classes.map((name) => (
                  <label key={name} className="flex items-center gap-2 text-sm font-bold text-slate-700">
                    <input type="checkbox" checked={form.classNames.includes(name)} onChange={() => toggleClass(name)} />
                    {name}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <label className="form-label" htmlFor="champ-start">{t('teacher.compStart')}</label>
              <input id="champ-start" className="form-input" type="datetime-local" value={form.startsAt} onChange={set('startsAt')} required />
            </div>
            <div>
              <label className="form-label" htmlFor="champ-end">{t('teacher.compEnd')}</label>
              <input id="champ-end" className="form-input" type="datetime-local" value={form.endsAt} onChange={set('endsAt')} required />
            </div>
            <button type="submit" className="btn-primary sm:col-span-2 justify-center" disabled={working || !label || !form.classNames.length}>
              {t('teacher.champCreate')}
            </button>
            {!label && <p className="text-sm font-bold text-amber-700 sm:col-span-2">{t('teacher.champNoLabel')}</p>}
          </form>
        ) : (
          <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm font-semibold text-slate-600">{t('teacher.compNoClass')}</p>
        )}

        {list.length === 0 ? (
          <p className="mt-5 text-sm font-semibold text-slate-600">{t('teacher.champEmpty')}</p>
        ) : (
          <ul className="mt-5 space-y-2">
            {list.map((champ) => (
              <li key={champ.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3">
                <span className="font-bold text-slate-800">{champ.title} · {champ.schoolLabel || t('teacher.schoolLabel')} · {champ.classNames.join(', ')}</span>
                <button type="button" className="btn-secondary" onClick={() => view(champ.id)}>{t('teacher.champView')}</button>
              </li>
            ))}
          </ul>
        )}
        {standings && (
          <div className="mt-5 border-t border-slate-200 pt-4">
            <h4 className="font-display text-xl text-slate-800">{standings.competition.title}</h4>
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

export default TeacherChampionships;

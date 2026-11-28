import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { missionAPI } from '../../services/api';
import { useToast } from '../../context/ToastContext';

/** Daily and weekly goals derived from the child's existing learning events. */
const Missions = ({ busy, onClaimed }) => {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [state, setState] = useState(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      setState((await missionAPI.list()).data);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const claim = async (id) => {
    try {
      const res = await missionAPI.claim(id);
      notify(t('duel.missionReward', { xp: res.data.xp }), 'success');
      await reload();
      if (onClaimed) onClaimed();
    } catch (err) {
      notify(err.response?.data?.error || t('duel.missionLoadError'), 'error');
    }
  };

  return (
    <section className="card p-5 sm:p-7" aria-labelledby="arena-missions-title">
      <h2 id="arena-missions-title" className="font-display text-2xl text-slate-800">🎯 {t('duel.missionTitle')}</h2>
      <p className="text-sm font-semibold text-slate-500 mt-1">{t('duel.missionHelp')}</p>
      {failed && (
        <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-800" role="alert">
          {t('duel.missionLoadError')}{' '}
          <button type="button" className="underline" onClick={reload}>{t('duel.missionRetry')}</button>
        </p>
      )}
      {!state && !failed && <p className="mt-3 text-sm font-semibold text-slate-500">{t('duel.missionLoading')}</p>}
      {state && ['day', 'week'].map((period) => (
        <div key={period} className="mt-4">
          <h3 className="text-xs font-extrabold uppercase tracking-wide text-indigo-700">
            {t(period === 'day' ? 'duel.missionDaily' : 'duel.missionWeekly')}
          </h3>
          <ul className="mt-2 space-y-2">
            {state.missions.filter((m) => m.period === period).map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3">
                <span className="min-w-0 flex-1 font-bold text-slate-800">{m.icon} {t(`duel.mission.${m.id}`)}</span>
                <span className="text-sm font-semibold text-slate-600">{t('duel.missionProgress', { done: m.progress, target: m.target })}</span>
                <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-200" role="progressbar"
                  aria-label={t(`duel.mission.${m.id}`)} aria-valuemin={0} aria-valuemax={m.target} aria-valuenow={m.progress}>
                  <div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.round(m.progress / m.target * 100)}%` }} />
                </div>
                {m.claimed ? (
                  <span className="text-sm font-extrabold text-emerald-700">✓ {t('duel.missionClaimed')}</span>
                ) : (
                  <button type="button" className="btn-primary" disabled={busy || !m.claimable} onClick={() => claim(m.id)}>
                    {t('duel.missionClaim', { xp: m.xp })}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
};

export default Missions;

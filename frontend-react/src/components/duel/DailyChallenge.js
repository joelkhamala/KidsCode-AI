import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { duelAPI } from '../../services/api';

/** One deterministic solo challenge per UTC day, playable once for a capped reward. */
const DailyChallenge = ({ onStart, onReplay, busy }) => {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    duelAPI.daily()
      .then((res) => { if (live) setData(res.data); })
      .catch(() => { if (live) setError(t('duel.dailyError')); });
    return () => { live = false; };
  }, [t]);

  const play = async () => {
    setError('');
    try {
      if (data.played && data.matchId) return onReplay(data.matchId);
      const res = await duelAPI.startDaily();
      await onStart(res.data.matchId);
    } catch (err) {
      setError(err?.response?.data?.error || t('duel.dailyError'));
    }
  };

  return (
    <section className="card p-5 sm:p-6" aria-labelledby="duel-daily-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wide text-indigo-600">{data?.day || '—'}</p>
          <h2 id="duel-daily-title" className="font-display text-2xl text-slate-800">📅 {t('duel.dailyTitle')}</h2>
          <p className="text-sm font-semibold text-slate-600">{t('duel.dailySubtitle')}</p>
        </div>
        {data && (
          <span className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-extrabold text-emerald-700">
            {t('duel.dailyBest', { score: data.bestScore })}
          </span>
        )}
      </div>
      {error && <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-800" role="alert">{error}</p>}
      {data && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4">
          <div>
            <p className="font-extrabold text-slate-800">{data.challenge.title}</p>
            <p className="text-xs font-semibold text-slate-600">{data.challenge.instructions}</p>
            {data.played && <p className="mt-1 text-xs font-bold text-emerald-700">{t('duel.dailyDone')}</p>}
          </div>
          <button type="button" disabled={busy} onClick={play} className="btn-primary px-4 py-2 text-sm disabled:opacity-60">
            {data.played ? t('duel.dailyReplay') : t('duel.dailyPlay')}
          </button>
        </div>
      )}
    </section>
  );
};

export default DailyChallenge;

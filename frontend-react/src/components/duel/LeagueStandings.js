import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { leagueAPI } from '../../services/api';

/** Read-only monthly Arena standings; the server owns all scoring and tiers. */
const LeagueStandings = () => {
  const { t } = useTranslation();
  const [state, setState] = useState(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      setState((await leagueAPI.current()).data);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  return (
    <section className="card p-5 sm:p-7" aria-labelledby="arena-league-title">
      <h2 id="arena-league-title" className="font-display text-2xl text-slate-800">🏆 {t('duel.leagueTitle')}</h2>
      <p className="text-sm font-semibold text-slate-500 mt-1">{t('duel.leagueHelp')}</p>
      {failed && (
        <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-800" role="alert">
          {t('duel.leagueError')}{' '}
          <button type="button" className="underline" onClick={reload}>{t('duel.leagueRetry')}</button>
        </p>
      )}
      {!state && !failed && <p className="mt-3 text-sm font-semibold text-slate-500" role="status">{t('duel.leagueLoading')}</p>}
      {state && (
        <>
          <p className="mt-3 text-xs font-extrabold uppercase tracking-wide text-indigo-700">
            {t('duel.leagueSeason', { season: state.season.key })}
          </p>
          {state.standings.length === 0 ? (
            <p className="mt-3 text-sm font-semibold text-slate-600">{t('duel.leagueEmpty')}</p>
          ) : (
            <table className="mt-3 w-full text-left text-sm">
              <thead>
                <tr className="text-slate-500">
                  <th scope="col">{t('duel.leagueRank')}</th>
                  <th scope="col">{t('duel.leagueLearner')}</th>
                  <th scope="col">{t('duel.leaguePoints')}</th>
                  <th scope="col">{t('duel.leagueWins')}</th>
                  <th scope="col">{t('duel.leagueTier')}</th>
                </tr>
              </thead>
              <tbody>
                {state.standings.map((row) => (
                  <tr key={row.studentId} className="border-t border-slate-100 font-semibold text-slate-700">
                    <td>{row.rank}</td>
                    <td>{row.name}</td>
                    <td>{row.xp}</td>
                    <td>{row.wins}</td>
                    <td>{t(`duel.tier.${row.tier}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
};

export default LeagueStandings;

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { duelAPI } from '../../services/api';
import { useToast } from '../../context/ToastContext';

/** Arena MVP: eight-child single-elimination brackets built from normal duels. */
const Tournaments = ({ mode, difficulty, busy, currentUserId, onPlay }) => {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [list, setList] = useState([]);
  const [selected, setSelected] = useState(null);
  const [working, setWorking] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await duelAPI.tournaments();
      setList(res.data.tournaments || []);
    } catch {
      setList([]);
    }
  }, []);
  const open = useCallback(async (id) => {
    try {
      setSelected((await duelAPI.tournament(id)).data.tournament);
    } catch (err) {
      notify(err.response?.data?.error || t('duel.tourneyError'), 'error');
    }
  }, [notify, t]);

  useEffect(() => { refresh(); }, [refresh]);

  const create = async () => {
    setWorking(true);
    try {
      const res = await duelAPI.createTournament(mode, difficulty);
      await refresh();
      await open(res.data.tournamentId);
    } catch (err) {
      notify(err.response?.data?.error || t('duel.tourneyError'), 'error');
    } finally {
      setWorking(false);
    }
  };
  const enter = async (id) => {
    setWorking(true);
    try {
      const res = await duelAPI.enterTournament(id);
      await refresh();
      if (res.data.matchId) onPlay(res.data.matchId); else await open(id);
    } catch (err) {
      notify(err.response?.data?.error || t('duel.tourneyError'), 'error');
    } finally {
      setWorking(false);
    }
  };

  const nameOf = (id) => selected?.players.find((p) => p.id === id)?.name || '—';
  const myMatchId = selected?.rounds.flatMap((r) => r.matches)
    .find((m) => m.matchId && (m.player1Id === currentUserId || m.player2Id === currentUserId))?.matchId;

  return (
    <section className="card p-5 sm:p-7" aria-labelledby="arena-tournaments-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="arena-tournaments-title" className="font-display text-2xl text-slate-800">🏆 {t('duel.tourneyTitle')}</h2>
          <p className="text-sm font-semibold text-slate-500 mt-1">{t('duel.tourneyHelp')}</p>
        </div>
        <button type="button" className="btn-primary" disabled={busy || working} onClick={create}>
          {t('duel.tourneyCreate')}
        </button>
      </div>
      {list.length === 0 ? (
        <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm font-semibold text-slate-600">{t('duel.tourneyEmpty')}</p>
      ) : (
        <ul className="mt-4 space-y-2">
          {list.map((tourney) => (
            <li key={tourney.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3">
              <span className="font-bold text-slate-800">
                #{tourney.id} · {t(`duel.mode.${tourney.mode}`)} · {t(`duel.${tourney.difficulty}`)}
              </span>
              <span className="text-sm font-semibold text-slate-600">
                {tourney.players}/{tourney.size} · {tourney.status === 'open' ? t('duel.tourneyOpen') : t('duel.tourneyRunning')}
              </span>
              <button type="button" className="btn-secondary" onClick={() => open(tourney.id)}>{t('duel.tourneyView')}</button>
              {tourney.status === 'open' && (
                <button type="button" className="btn-primary" disabled={busy || working} onClick={() => enter(tourney.id)}>
                  {t('duel.tourneyEnter')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {selected && (
        <div className="mt-5 border-t border-slate-200 pt-4">
          <h3 className="font-display text-xl text-slate-800">
            {t('duel.tourneyBracket')} #{selected.id}
            {selected.winnerId ? ` · 🏆 ${nameOf(selected.winnerId)}` : ''}
          </h3>
          {myMatchId && (
            <button type="button" className="btn-primary mt-3" onClick={() => onPlay(myMatchId)}>{t('duel.tourneyOpenMatch')}</button>
          )}
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {selected.rounds.map((round) => (
              <div key={round.round} className="rounded-xl bg-indigo-50 p-3">
                <h4 className="text-xs font-extrabold uppercase tracking-wide text-indigo-700">
                  {t('duel.tourneyRound', { n: round.round })}
                </h4>
                <ul className="mt-2 space-y-1 text-sm font-semibold text-slate-700">
                  {round.matches.map((m) => (
                    <li key={m.slot}>
                      {nameOf(m.player1Id)} vs {nameOf(m.player2Id)}
                      {m.winnerId ? ` · 🏆 ${nameOf(m.winnerId)}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

export default Tournaments;

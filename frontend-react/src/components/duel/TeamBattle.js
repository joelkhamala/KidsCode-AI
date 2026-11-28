import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** 2v2 battle setup: the creator picks one teammate and two opponents from friends. */
const TeamBattle = ({ friends, mode, difficulty, busy, onStart }) => {
  const { t } = useTranslation();
  const defaults = useMemo(() => friends.slice(0, 3).map((f) => String(f.id)), [friends]);
  const [teammateId, setTeammateId] = useState('');
  const [opponents, setOpponents] = useState(['', '']);

  useEffect(() => {
    setTeammateId(defaults[0] || '');
    setOpponents([defaults[1] || '', defaults[2] || '']);
  }, [defaults]);

  const valid = teammateId && opponents.every(Boolean) && new Set([teammateId, ...opponents]).size === 3;
  const optionsFor = (selected) => friends.filter((f) => !selected.includes(String(f.id)));

  return (
    <section className="card p-5 sm:p-7" aria-labelledby="arena-team-title">
      <h2 id="arena-team-title" className="font-display text-2xl text-slate-800">🛡️ {t('duel.teamTitle')}</h2>
      <p className="text-sm font-semibold text-slate-500 mt-1">{t('duel.teamHelp')}</p>
      <p className="text-xs font-bold text-indigo-600 mt-1">{t(`duel.mode.${mode}`)} · {t(`duel.${difficulty}`)}</p>
      {friends.length < 3 ? (
        <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm font-semibold text-slate-600">{t('duel.teamNeedFriends')}</p>
      ) : (
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) onStart({ teammateId: Number(teammateId), opponentIds: opponents.map(Number) });
          }}
        >
          <div>
            <label htmlFor="duel-team-mate" className="block text-xs font-bold text-slate-600 mb-1">{t('duel.teamMate')}</label>
            <select
              id="duel-team-mate"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-800"
              value={teammateId}
              onChange={(e) => setTeammateId(e.target.value)}
            >
              {optionsFor(opponents).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
          {opponents.map((value, index) => (
            <div key={index}>
              <label htmlFor={`duel-team-opponent-${index}`} className="block text-xs font-bold text-slate-600 mb-1">
                {t('duel.teamOpponent', { n: index + 1 })}
              </label>
              <select
                id={`duel-team-opponent-${index}`}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-800"
                value={value}
                onChange={(e) => setOpponents((prev) => prev.map((v, i) => (i === index ? e.target.value : v)))}
              >
                <option value="">—</option>
                {optionsFor([teammateId, ...opponents.filter((_, i) => i !== index)]).map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </div>
          ))}
          <button type="submit" className="btn-primary" disabled={!valid || busy}>{t('duel.teamStart')}</button>
        </form>
      )}
    </section>
  );
};

export default TeamBattle;

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../FriendsKit';
import { duelAPI } from '../../services/api';

/** Read-only personal replay; the server returns only this child's attempts. */
const ReplayDialog = ({ matchId, onClose }) => {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    duelAPI.replay(matchId)
      .then((res) => { if (live) setData(res.data); })
      .catch((err) => { if (live) setError(err?.response?.data?.error || t('duel.replayError')); });
    return () => { live = false; };
  }, [matchId, t]);

  return (
    <Dialog title={t('duel.replayTitle')} onClose={onClose} wide>
      {error && <p className="rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-800" role="alert">{error}</p>}
      {!error && !data && <p className="p-6 text-center font-semibold text-slate-600" role="status" aria-busy="true">{t('duel.replayLoading')}</p>}
      {data && (
        <div className="space-y-4">
          <p className="text-sm font-semibold text-slate-600">
            {t(`duel.mode.${data.challenge.mode}`)} · {t(`duel.${data.challenge.difficulty}`)} · {t(`duel.result.${data.match.result}`)} · {data.match.you?.score || 0} {t('duel.score')}
          </p>
          <div className="rounded-xl bg-slate-50 p-4">
            <h3 className="font-display text-xl text-slate-800">{data.challenge.title}</h3>
            <p className="text-sm font-semibold text-slate-600">{data.challenge.instructions}</p>
          </div>
          {!data.attempts?.length && <p className="rounded-xl bg-slate-50 p-6 text-center font-semibold text-slate-600">{t('duel.replayEmpty')}</p>}
          <ol className="space-y-3">
            {(data.attempts || []).map((a) => (
              <li key={a.attempt} className="rounded-xl border border-slate-200 p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-800">{t('duel.replayAttempt', { n: a.attempt })}</span>
                  <span className="text-xs font-bold text-indigo-600">
                    {a.verdict.passed ? t('duel.replayPassed') : t('duel.replayFailed')} · {a.score} {t('duel.score')}
                  </span>
                </div>
                {typeof a.payload?.code === 'string' && (
                  <pre className="output-panel overflow-x-auto whitespace-pre-wrap break-words text-xs"><code>{a.payload.code}</code></pre>
                )}
                {Array.isArray(a.payload?.answers) && (
                  <p className="text-sm font-bold text-slate-700">
                    {t('duel.replayAnswers', { answers: a.payload.answers.map((v) => String.fromCharCode(65 + v)).join(', ') })}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Dialog>
  );
};

export default ReplayDialog;

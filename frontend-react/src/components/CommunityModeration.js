import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { communityAPI } from '../services/api';
import { useToast } from '../context/ToastContext';

/** Teacher/parent queue; the server limits proposals to children in their care. */
const CommunityModeration = () => {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [proposals, setProposals] = useState([]);
  const [notes, setNotes] = useState({});
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      setProposals((await communityAPI.moderation()).data.proposals || []);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const decide = async (id, decision) => {
    setBusy(true);
    try {
      await communityAPI.decide(id, decision, notes[id] || '');
      notify(t('community.decided'), 'success');
      await reload();
    } catch (err) {
      notify(err.response?.data?.error || t('community.error'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card p-5 sm:p-7" aria-labelledby="community-moderation-title">
      <h2 id="community-moderation-title" className="font-display text-2xl text-slate-800">🛡️ {t('community.reviewTitle')}</h2>
      <p className="text-sm font-semibold text-slate-500 mt-1">{t('community.helpMod')}</p>
      {failed && (
        <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-800" role="alert">
          {t('community.error')}{' '}
          <button type="button" className="underline" onClick={reload}>{t('community.retry')}</button>
        </p>
      )}
      {loading && <p className="mt-3 text-sm font-semibold text-slate-500" role="status">{t('community.loading')}</p>}
      {!loading && !failed && proposals.length === 0 && (
        <p className="mt-3 text-sm font-semibold text-slate-600">{t('community.emptyQueue')}</p>
      )}
      <ul className="mt-3 space-y-3">
        {proposals.map((item) => (
          <li key={item.id} className="rounded-xl bg-slate-50 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold text-slate-800">{item.title}</span>
              <span className="text-xs font-semibold text-slate-500">{t('community.author', { name: item.authorName })}</span>
              <span className="text-xs font-extrabold uppercase text-indigo-700">
                {t(`community.lang.${item.language}`)} · {t(`community.level.${item.difficulty}`)}
              </span>
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-sm font-bold text-indigo-700">{t('community.viewDetails')}</summary>
              <p className="mt-2 text-sm font-semibold text-slate-700">{item.prompt}</p>
              <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100"><code>{item.starterCode}</code></pre>
            </details>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <div className="min-w-48 flex-1">
                <label className="form-label" htmlFor={`community-note-${item.id}`}>{t('community.noteLabel')}</label>
                <input
                  id={`community-note-${item.id}`}
                  className="form-input"
                  value={notes[item.id] || ''}
                  onChange={(event) => setNotes((n) => ({ ...n, [item.id]: event.target.value }))}
                  maxLength={500}
                />
              </div>
              <button type="button" className="btn-primary" disabled={busy} onClick={() => decide(item.id, 'approve')}>
                {t('community.approve')}
              </button>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => decide(item.id, 'reject')}>
                {t('community.reject')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default CommunityModeration;

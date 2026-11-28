import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { communityAPI } from '../../services/api';
import { useToast } from '../../context/ToastContext';

const EMPTY = { title: '', prompt: '', starterCode: '', language: 'javascript', difficulty: 'easy' };

/** Child proposals and approved practice prompts; ranked duels keep their own bank. */
const CommunityChallenges = () => {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [mine, approved] = await Promise.all([communityAPI.mine(), communityAPI.approved()]);
      setData({ mine: mine.data.challenges || [], approved: approved.data.challenges || [] });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await communityAPI.submit(form);
      setForm(EMPTY);
      notify(t('community.sent'), 'success');
      await reload();
    } catch (err) {
      const reasons = err.response?.data?.reasons;
      const message = reasons?.length
        ? `${t('community.blocked')} ${reasons.join(', ')}`
        : err.response?.data?.error || t('community.error');
      notify(message, 'error');
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  return (
    <section className="card p-5 sm:p-7 space-y-5" aria-labelledby="arena-community-title">
      <div>
        <h2 id="arena-community-title" className="font-display text-2xl text-slate-800">💡 {t('community.title')}</h2>
        <p className="text-sm font-semibold text-slate-500 mt-1">{t('community.help')}</p>
        <p className="text-xs font-bold text-indigo-700 mt-1">{t('community.practiceOnly')}</p>
      </div>

      <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
        <div>
          <label className="form-label" htmlFor="community-title">{t('community.titleLabel')}</label>
          <input id="community-title" className="form-input" value={form.title} onChange={set('title')} maxLength={80} required />
        </div>
        <div className="sm:col-span-2">
          <label className="form-label" htmlFor="community-prompt">{t('community.promptLabel')}</label>
          <textarea id="community-prompt" className="form-input" rows={3} value={form.prompt} onChange={set('prompt')} maxLength={1000} required />
        </div>
        <div className="sm:col-span-2">
          <label className="form-label" htmlFor="community-code">{t('community.codeLabel')}</label>
          <textarea id="community-code" className="form-input font-mono" rows={4} value={form.starterCode} onChange={set('starterCode')} maxLength={5000} required />
        </div>
        <div>
          <label className="form-label" htmlFor="community-language">{t('community.languageLabel')}</label>
          <select id="community-language" className="form-input" value={form.language} onChange={set('language')}>
            <option value="javascript">{t('community.lang.javascript')}</option>
            <option value="python">{t('community.lang.python')}</option>
          </select>
        </div>
        <div>
          <label className="form-label" htmlFor="community-difficulty">{t('community.difficultyLabel')}</label>
          <select id="community-difficulty" className="form-input" value={form.difficulty} onChange={set('difficulty')}>
            {['easy', 'medium', 'hard'].map((level) => <option key={level} value={level}>{t(`community.level.${level}`)}</option>)}
          </select>
        </div>
        <button type="submit" className="btn-primary sm:col-span-2 justify-center" disabled={busy}>{t('community.submit')}</button>
      </form>

      {failed && (
        <p className="rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-800" role="alert">
          {t('community.error')}{' '}
          <button type="button" className="underline" onClick={reload}>{t('community.retry')}</button>
        </p>
      )}
      {!data && !failed && <p className="text-sm font-semibold text-slate-500" role="status">{t('community.loading')}</p>}

      {data && (
        <>
          <div>
            <h3 className="font-display text-xl text-slate-800">{t('community.myTitle')}</h3>
            {data.mine.length === 0 ? (
              <p className="mt-2 text-sm font-semibold text-slate-600">{t('community.emptyMine')}</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {data.mine.map((item) => (
                  <li key={item.id} className="rounded-xl bg-slate-50 p-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-bold text-slate-800">{item.title}</span>
                      <span className="text-xs font-extrabold uppercase text-indigo-700">
                        {t(`community.status.${item.status}`)}
                      </span>
                    </div>
                    {item.reasons?.length > 0 && (
                      <p className="mt-1 text-xs font-semibold text-rose-700">
                        {t('community.reasons', { reasons: item.reasons.join(', ') })}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="font-display text-xl text-slate-800">{t('community.approvedTitle')}</h3>
            {data.approved.length === 0 ? (
              <p className="mt-2 text-sm font-semibold text-slate-600">{t('community.emptyApproved')}</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {data.approved.map((item) => (
                  <li key={item.id} className="rounded-xl bg-emerald-50 p-3">
                    <details>
                      <summary className="cursor-pointer font-bold text-slate-800">
                        {item.title} · {t(`community.lang.${item.language}`)} · {t(`community.level.${item.difficulty}`)}
                      </summary>
                      <p className="mt-2 text-sm font-semibold text-slate-700">{item.prompt}</p>
                      <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100"><code>{item.starterCode}</code></pre>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
};

export default CommunityChallenges;

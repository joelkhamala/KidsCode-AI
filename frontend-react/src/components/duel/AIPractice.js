import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { aiAPI } from '../../services/api';

/** Arena practice card that reuses the existing AI Coach generator and explainer. */
const AIPractice = () => {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState(null);
  const [explanation, setExplanation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    setExplanation('');
    try {
      const res = await aiAPI.next({ language: 'javascript', locale: i18n.language === 'sw' ? 'sw' : 'en', fresh: true });
      setData(res.data);
    } catch (err) {
      setError(err?.response?.data?.error || t('duel.aiError'));
    } finally {
      setBusy(false);
    }
  }, [i18n.language, t]);

  useEffect(() => { load(); }, [load]);

  const explain = async () => {
    if (!data?.recommendation?.concept) return;
    setBusy(true);
    setError('');
    try {
      const res = await aiAPI.explain({
        concept: data.recommendation.concept,
        language: 'javascript',
        level: data.recommendation.level,
        locale: i18n.language === 'sw' ? 'sw' : 'en',
        question: data.activity?.prompt,
      });
      setExplanation(res.data.explanation || res.data.title || '');
    } catch (err) {
      setError(err?.response?.data?.error || t('duel.aiError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card p-5 sm:p-6" aria-labelledby="duel-ai-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wide text-indigo-600">
            {data?.recommendation ? `${data.recommendation.concept} · ${data.recommendation.level}` : 'AI'}
          </p>
          <h2 id="duel-ai-title" className="font-display text-2xl text-slate-800">🤖 {t('duel.aiTitle')}</h2>
          <p className="text-sm font-semibold text-slate-600">{t('duel.aiSubtitle')}</p>
        </div>
        <button type="button" disabled={busy} onClick={load} className="btn-secondary px-3 py-1.5 text-xs disabled:opacity-60">
          {t('duel.aiNew')}
        </button>
      </div>
      {error && <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-800" role="alert">{error}</p>}
      {data && (
        <div className="mt-4 rounded-xl bg-slate-50 p-4">
          <p className="font-bold text-slate-800">{data.activity.prompt}</p>
          {data.activity.code && <pre className="output-panel mt-2 overflow-x-auto whitespace-pre-wrap text-xs"><code>{data.activity.code}</code></pre>}
          {Array.isArray(data.activity.options) && (
            <ul className="mt-2 text-sm font-semibold text-slate-700">
              {data.activity.options.map((option, index) => <li key={index}>{String.fromCharCode(65 + index)}. {option}</li>)}
            </ul>
          )}
          <button type="button" disabled={busy} onClick={explain} className="btn-primary mt-4 px-4 py-2 text-sm disabled:opacity-60">
            {t('duel.aiExplain')}
          </button>
          {explanation && <p className="mt-3 rounded-xl bg-indigo-50 p-3 text-sm font-semibold text-indigo-900">{explanation}</p>}
        </div>
      )}
    </section>
  );
};

export default AIPractice;

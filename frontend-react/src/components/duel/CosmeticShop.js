import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { duelAPI } from '../../services/api';

/** Non-functional Arena cosmetics; ownership and balance are enforced by the server. */
const CosmeticShop = ({ onChanged }) => {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData((await duelAPI.cosmetics()).data);
    } catch (err) {
      setError(err?.response?.data?.error || t('duel.shopError'));
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  const act = async (item, action) => {
    setBusy(true);
    setError('');
    try {
      await (action === 'buy' ? duelAPI.buyCosmetic(item.id) : duelAPI.equipCosmetic(item.id));
      await load();
      onChanged?.();
    } catch (err) {
      setError(err?.response?.data?.error || t('duel.shopError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card p-5 sm:p-6" aria-labelledby="duel-shop-title">
      <h3 id="duel-shop-title" className="font-display text-2xl text-slate-800 mb-1">🛍️ {t('duel.shopTitle')}</h3>
      <p className="text-xs font-semibold text-slate-500 mb-4">{t('duel.shopHelp')}</p>
      {error && <p className="mb-3 rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-800" role="alert">{error}</p>}
      {!data && !error && <p className="p-4 text-center font-semibold text-slate-600" role="status" aria-busy="true">…</p>}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {(data?.items || []).map((item) => (
          <li key={item.id} className="rounded-xl border border-slate-200 p-3">
            <span className="text-2xl" aria-hidden="true">{item.icon}</span>
            <p className="font-extrabold text-slate-800">{item.name}</p>
            <p className="mb-2 text-xs font-semibold text-slate-500">
              {item.price} {t(`duel.${item.currency}`)}
            </p>
            {data.equipped === item.id ? (
              <span className="text-xs font-extrabold text-emerald-700">{t('duel.equipped')}</span>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => act(item, item.owned ? 'equip' : 'buy')}
                className="btn-secondary px-3 py-1.5 text-xs disabled:opacity-60"
              >
                {item.owned ? t('duel.equip') : t('duel.buy')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

export default CosmeticShop;

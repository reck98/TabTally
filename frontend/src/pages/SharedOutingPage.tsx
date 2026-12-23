import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Calendar, MapPin, Users, CheckCircle2 } from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { apiFetch, ApiError } from '../services/api';
import { formatDate, formatMoney } from '../utils/format';
import type { OutingDetailResponse } from '../types';

export const SharedOutingPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<OutingDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<OutingDetailResponse>(`/api/v1/shared/${encodeURIComponent(token)}`, {}, false);
        if (active) setData(res);
      } catch (err) {
        if (active) setError(err instanceof ApiError ? err.message : 'This shared link is unavailable.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="min-h-screen bg-cream">
      <header className="bg-white border-b border-beige">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <BrandMark />
          <span className="text-xs font-medium px-2.5 py-1 rounded bg-cream border border-beige text-brown">
            Read-only summary
          </span>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {loading ? (
          <div className="tt-card h-56 animate-pulse bg-cream-light" />
        ) : error || !data ? (
          <div className="tt-card p-10 text-center">
            <h1 className="font-display text-3xl font-medium text-brown">Link unavailable</h1>
            <p className="mt-2 text-brown-muted">{error || 'This shared outing could not be found.'}</p>
            <Link to="/login" className="tt-btn-primary mt-6 inline-flex">
              Open TabTally
            </Link>
          </div>
        ) : (
          <>
            <div className="tt-card p-6">
              <h1 className="font-display text-3xl font-medium text-brown">{data.outing.name}</h1>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-brown-muted">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-4 h-4" />
                  {formatDate(data.outing.date)}
                </span>
                {data.outing.location && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-4 h-4" />
                    {data.outing.location}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-4 h-4" />
                  {data.summary.participant_count} participants
                </span>
              </div>
              <div className="mt-5 pt-4 border-t border-beige/70 flex items-center justify-between">
                <span className="text-sm text-brown-muted">Grand total</span>
                <span className="font-display text-2xl font-semibold text-brown tabular-nums">
                  {formatMoney(data.summary.grand_total_minor, data.outing.currency)}
                </span>
              </div>
            </div>

            <section className="tt-card overflow-hidden">
              <div className="px-6 py-4 border-b border-beige bg-cream-light">
                <h2 className="font-display text-xl font-medium text-brown">Settlements</h2>
              </div>
              {data.summary.suggested_settlements.length === 0 ? (
                <div className="p-6 flex items-center gap-2 text-[#166534] font-medium text-sm">
                  <CheckCircle2 className="w-4 h-4" />
                  All balances are settled.
                </div>
              ) : (
                <div className="divide-y divide-beige/70">
                  {data.summary.suggested_settlements.map((s, idx) => (
                    <div key={idx} className="px-6 py-3.5 flex items-center justify-between gap-4 text-sm">
                      <span>
                        <strong className="text-brown">{s.from_name}</strong>{' '}
                        <span className="text-brown-muted">pays</span>{' '}
                        <strong className="text-brown">{s.to_name}</strong>
                      </span>
                      <span className="font-semibold text-burgundy tabular-nums">
                        {formatMoney(s.amount_minor, data.outing.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="tt-card overflow-hidden">
              <div className="px-6 py-4 border-b border-beige bg-cream-light">
                <h2 className="font-display text-xl font-medium text-brown">Participant summary</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-beige text-left text-xs text-brown-muted">
                      <th className="px-6 py-3 font-medium">Name</th>
                      <th className="px-4 py-3 font-medium text-right">Consumed</th>
                      <th className="px-4 py-3 font-medium text-right">Paid</th>
                      <th className="px-6 py-3 font-medium text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-beige/70">
                    {data.summary.participant_balances.map((b) => (
                      <tr key={b.participant_id}>
                        <td className="px-6 py-3 font-medium text-brown">{b.name}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatMoney(b.consumed_minor, data.outing.currency)}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatMoney(b.paid_minor, data.outing.currency)}</td>
                        <td className={`px-6 py-3 text-right font-semibold tabular-nums ${
                          b.net_balance_minor > 0 ? 'text-[#166534]' : b.net_balance_minor < 0 ? 'text-[#991B1B]' : 'text-brown-muted'
                        }`}>
                          {b.net_balance_minor > 0 ? '+' : ''}
                          {formatMoney(b.net_balance_minor, data.outing.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="tt-card overflow-hidden">
              <div className="px-6 py-4 border-b border-beige bg-cream-light">
                <h2 className="font-display text-xl font-medium text-brown">Itemized expenses ({data.expenses.length})</h2>
              </div>
              <div className="divide-y divide-beige/70">
                {data.expenses.map((e) => (
                  <div key={e.id} className="px-6 py-3.5 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink">{e.description}</p>
                      <p className="text-xs text-brown-muted mt-0.5">
                        {e.category} · Paid by {e.payer_name} · {e.allocations.map((a) => a.participant_name).join(', ')}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-brown tabular-nums shrink-0">
                      {formatMoney(e.total_amount_minor, data.outing.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
};

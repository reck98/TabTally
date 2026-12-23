import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import { apiFetch, ApiError } from '../services/api';
import { useToast } from '../contexts/ToastContext';
import { formatDate, formatMoney } from '../utils/format';
import type { OutingSummaryPreview } from '../types';

export const SettlementsPage: React.FC = () => {
  const { showToast } = useToast();
  const [outings, setOutings] = useState<OutingSummaryPreview[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const list = await apiFetch<OutingSummaryPreview[]>('/api/v1/outings');
        if (active) setOutings(list);
      } catch (err) {
        showToast(err instanceof ApiError ? err.message : 'Failed to load settlements', 'error');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [showToast]);

  const pending = outings.filter((o) => !o.is_settled);
  const settled = outings.filter((o) => o.is_settled);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl sm:text-4xl font-medium text-brown">Settlements</h1>
        <p className="mt-1 text-[15px] text-brown-muted">
          Review pending balances across outings and record completed or partial payments.
        </p>
      </div>

      {loading ? (
        <div className="tt-card h-40 animate-pulse bg-cream-light" />
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="font-display text-2xl font-medium text-brown flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#92400E]" />
              Pending ({pending.length})
            </h2>
            {pending.length === 0 ? (
              <div className="tt-card p-6 text-sm text-brown-muted">
                Everything is settled right now.
              </div>
            ) : (
              <div className="tt-card divide-y divide-beige/70 overflow-hidden">
                {pending.map((o) => (
                  <Link
                    key={o.id}
                    to={`/outings/${o.id}?tab=settlements`}
                    className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-cream-light transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-brown truncate">{o.name}</p>
                      <p className="text-xs text-brown-muted mt-0.5">
                        {formatDate(o.date)} · {o.participant_count} friends
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-semibold text-burgundy tabular-nums">
                        {formatMoney(o.pending_settlement_minor, o.currency)}
                      </span>
                      <ArrowRight className="w-4 h-4 text-brown-muted" />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-2xl font-medium text-brown flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-[#166534]" />
              Settled ({settled.length})
            </h2>
            {settled.length === 0 ? (
              <div className="tt-card p-6 text-sm text-brown-muted">
                Completed outings will appear here once every balance reaches zero.
              </div>
            ) : (
              <div className="tt-card divide-y divide-beige/70 overflow-hidden">
                {settled.map((o) => (
                  <Link
                    key={o.id}
                    to={`/outings/${o.id}?tab=settlements`}
                    className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-cream-light transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-brown truncate">{o.name}</p>
                      <p className="text-xs text-brown-muted mt-0.5">{formatDate(o.date)}</p>
                    </div>
                    <span className="text-sm font-medium text-[#166534] tabular-nums">
                      {formatMoney(o.grand_total_minor, o.currency)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};

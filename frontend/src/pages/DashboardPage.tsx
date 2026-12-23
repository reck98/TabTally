import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Calendar, MapPin, Users, ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import { apiFetch, ApiError } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { formatDate, formatMoney } from '../utils/format';
import type { DashboardResponse } from '../types';

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<DashboardResponse>('/api/v1/dashboard');
        if (active) setData(res);
      } catch (err) {
        showToast(err instanceof ApiError ? err.message : 'Failed to load dashboard', 'error');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [showToast]);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-medium text-brown">
            Welcome back, {user?.username}
          </h1>
          <p className="mt-1.5 text-[15px] text-brown-muted">
            Track group outings, itemized bills, and who owes whom.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/outings?new=1')}
          className="tt-btn-primary w-full sm:w-auto shrink-0"
        >
          <Plus className="w-4 h-4" />
          Create new outing
        </button>
      </div>

      {/* Metrics */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="tt-card p-5 h-28 animate-pulse bg-cream-light" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="tt-card p-5">
            <p className="text-[13px] font-medium text-brown-muted">Total expenditure</p>
            <p className="mt-2 font-display text-2xl sm:text-[28px] font-medium text-brown tabular-nums">
              {formatMoney(data?.stats.total_expenditure_minor || 0)}
            </p>
          </div>
          <div className="tt-card p-5">
            <p className="text-[13px] font-medium text-brown-muted">Pending settlements</p>
            <p className="mt-2 font-display text-2xl sm:text-[28px] font-medium text-burgundy tabular-nums">
              {formatMoney(data?.stats.pending_settlement_minor || 0)}
            </p>
          </div>
          <div className="tt-card p-5">
            <p className="text-[13px] font-medium text-brown-muted">Active outings</p>
            <p className="mt-2 font-display text-2xl sm:text-[28px] font-medium text-brown tabular-nums">
              {data?.stats.active_outings || 0}
            </p>
          </div>
          <div className="tt-card p-5">
            <p className="text-[13px] font-medium text-brown-muted">Completed</p>
            <p className="mt-2 font-display text-2xl sm:text-[28px] font-medium text-brown tabular-nums">
              {data?.stats.completed_outings || 0}
            </p>
          </div>
        </div>
      )}

      {/* Recent Outings */}
      <section aria-labelledby="recent-outings-heading">
        <div className="flex items-center justify-between mb-4">
          <h2 id="recent-outings-heading" className="font-display text-2xl font-medium text-brown">
            Recent outings
          </h2>
          {data && data.outings.length > 0 && (
            <Link to="/outings" className="text-sm font-medium text-burgundy hover:underline inline-flex items-center gap-1">
              View all
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2].map((i) => (
              <div key={i} className="tt-card p-5 h-36 animate-pulse bg-cream-light" />
            ))}
          </div>
        ) : !data || data.outings.length === 0 ? (
          <div className="tt-card p-8 sm:p-12 text-center">
            <h3 className="font-display text-2xl font-medium text-brown">No outings yet</h3>
            <p className="mt-2 text-[15px] text-brown-muted max-w-md mx-auto">
              Create your first outing, add friends, and start entering itemized expenses. TabTally calculates exact shares automatically.
            </p>
            <button
              type="button"
              onClick={() => navigate('/outings?new=1')}
              className="tt-btn-primary mt-6"
            >
              <Plus className="w-4 h-4" />
              Create your first outing
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.outings.slice(0, 6).map((outing) => (
              <Link
                key={outing.id}
                to={`/outings/${outing.id}`}
                className="tt-card tt-card-link p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-xl font-medium text-brown truncate">
                      {outing.name}
                    </h3>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-brown-muted">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {formatDate(outing.date)}
                      </span>
                      {outing.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" />
                          {outing.location}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {outing.participant_count} friends
                      </span>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium ${
                      outing.is_settled
                        ? 'bg-[#EBF5EE] text-[#166534]'
                        : 'bg-[#FEF5E7] text-[#92400E]'
                    }`}
                  >
                    {outing.is_settled ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Settled
                      </>
                    ) : (
                      <>
                        <Clock className="w-3.5 h-3.5" />
                        Pending
                      </>
                    )}
                  </span>
                </div>

                <div className="pt-3 border-t border-beige/70 flex items-center justify-between text-sm">
                  <span className="text-brown-muted">
                    {outing.expense_count} {outing.expense_count === 1 ? 'expense' : 'expenses'}
                  </span>
                  <span className="font-semibold text-brown tabular-nums">
                    {formatMoney(outing.grand_total_minor, outing.currency)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

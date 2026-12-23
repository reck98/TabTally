import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Calendar, MapPin, Users, Search, CheckCircle2, Clock } from 'lucide-react';
import { apiFetch, ApiError } from '../services/api';
import { useToast } from '../contexts/ToastContext';
import { Modal } from '../components/Modal';
import { formatDate, formatMoney, todayIso } from '../utils/format';
import type { OutingStatus, OutingSummaryPreview } from '../types';

export const OutingsPage: React.FC = () => {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [outings, setOutings] = useState<OutingSummaryPreview[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OutingStatus>('all');

  const [createOpen, setCreateOpen] = useState(searchParams.get('new') === '1');
  const [name, setName] = useState('');
  const [date, setDate] = useState(todayIso());
  const [location, setLocation] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadOutings = useCallback(async () => {
    try {
      const list = await apiFetch<OutingSummaryPreview[]>('/api/v1/outings');
      setOutings(list);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to load outings', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadOutings();
  }, [loadOutings]);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setCreateOpen(true);
    }
  }, [searchParams]);

  const closeModal = () => {
    setCreateOpen(false);
    if (searchParams.has('new')) {
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const created = await apiFetch<OutingSummaryPreview>('/api/v1/outings', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          date,
          location: location.trim() || null,
          currency,
          description: description.trim() || null,
        }),
      });
      showToast('Outing created.');
      closeModal();
      setName('');
      setLocation('');
      setDescription('');
      navigate(`/outings/${created.id}`);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not create outing', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = outings.filter((o) => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return o.name.toLowerCase().includes(q) || (o.location || '').toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-medium text-brown">My outings</h1>
          <p className="mt-1 text-[15px] text-brown-muted">Manage dinners, trips, and shared group bills.</p>
        </div>
        <button type="button" onClick={() => setCreateOpen(true)} className="tt-btn-primary w-full sm:w-auto">
          <Plus className="w-4 h-4" />
          New outing
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-brown-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            className="tt-input pl-10"
            placeholder="Search outings or locations..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {(['all', 'active', 'completed', 'archived'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`px-3.5 min-h-[44px] rounded-lg text-sm font-medium capitalize border transition-colors whitespace-nowrap ${
                statusFilter === s
                  ? 'bg-brown text-white border-brown'
                  : 'bg-white text-brown-muted border-beige hover:text-brown'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="tt-card h-36 animate-pulse bg-cream-light" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="tt-card p-10 text-center">
          <h3 className="font-display text-2xl font-medium text-brown">No matching outings</h3>
          <p className="mt-2 text-sm text-brown-muted">
            {outings.length === 0
              ? 'Create your first outing to start splitting expenses.'
              : 'Try adjusting your search or status filter.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((outing) => (
            <Link
              key={outing.id}
              to={`/outings/${outing.id}`}
              className="tt-card tt-card-link p-5 flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-display text-xl font-medium text-brown truncate">{outing.name}</h2>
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
                      {outing.participant_count}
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
                  Pending: <strong className="text-burgundy tabular-nums">{formatMoney(outing.pending_settlement_minor, outing.currency)}</strong>
                </span>
                <span className="font-semibold text-brown tabular-nums">
                  {formatMoney(outing.grand_total_minor, outing.currency)}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={closeModal}
        title="Create new outing"
        description="You can add friends and itemized expenses right after creating it."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="outing-name" className="tt-label">Outing name</label>
            <input
              id="outing-name"
              type="text"
              required
              className="tt-input"
              placeholder="Dinner at Restaurant XYZ"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="outing-date" className="tt-label">Date</label>
              <input
                id="outing-date"
                type="date"
                required
                className="tt-input"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="outing-currency" className="tt-label">Currency</label>
              <select
                id="outing-currency"
                className="tt-input"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="outing-location" className="tt-label">Location (optional)</label>
            <input
              id="outing-location"
              type="text"
              className="tt-input"
              placeholder="Indiranagar, Bengaluru"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="outing-desc" className="tt-label">Notes (optional)</label>
            <textarea
              id="outing-desc"
              rows={2}
              className="tt-input min-h-[76px]"
              placeholder="Birthday dinner with college friends"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
            <button type="button" onClick={closeModal} className="tt-btn-secondary w-full sm:w-auto">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="tt-btn-primary w-full sm:w-auto">
              {submitting ? 'Creating...' : 'Create outing'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  MapPin,
  Users,
  Plus,
  Pencil,
  Trash2,
  Share2,
  Download,
  Copy,
  CheckCircle2,
  Search,
  MessageCircle,
  Link2Off,
} from 'lucide-react';
import { apiFetch, ApiError, downloadFile } from '../services/api';
import { useToast } from '../contexts/ToastContext';
import { Modal } from '../components/Modal';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  buildSettlementInstructions,
  formatDate,
  formatMoney,
  getInitials,
  todayIso,
} from '../utils/format';
import type {
  Expense,
  ExpenseCategory,
  OutingDetailResponse,
  SettlementTransfer,
  SplitMethod,
} from '../types';

type TabId = 'overview' | 'expenses' | 'participants' | 'settlements';

const CATEGORIES: ExpenseCategory[] = [
  'Food',
  'Drinks',
  'Transport',
  'Accommodation',
  'Entertainment',
  'Shopping',
  'Miscellaneous',
];

const SPLIT_METHODS: { value: SplitMethod; label: string }[] = [
  { value: 'equal', label: 'Equal split' },
  { value: 'individual', label: 'Individual item' },
  { value: 'shared', label: 'Shared among selected' },
  { value: 'unequal', label: 'Custom amounts' },
  { value: 'percentage', label: 'Percentage (%)' },
  { value: 'quantity', label: 'By quantity' },
];

export const OutingDetailPage: React.FC = () => {
  const { outingId } = useParams<{ outingId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const initialTab = (searchParams.get('tab') as TabId) || 'overview';
  const [tab, setTab] = useState<TabId>(
    ['overview', 'expenses', 'participants', 'settlements'].includes(initialTab) ? initialTab : 'overview'
  );

  const [data, setData] = useState<OutingDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters
  const [expSearch, setExpSearch] = useState('');
  const [expCategory, setExpCategory] = useState<'all' | ExpenseCategory>('all');

  // Participant modal
  const [partOpen, setPartOpen] = useState(false);
  const [partName, setPartName] = useState('');
  const [partEmail, setPartEmail] = useState('');
  const [partPhone, setPartPhone] = useState('');
  const [savingPart, setSavingPart] = useState(false);

  // Expense modal
  const [expOpen, setExpOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [expDesc, setExpDesc] = useState('');
  const [expCat, setExpCat] = useState<ExpenseCategory>('Food');
  const [expAmount, setExpAmount] = useState('');
  const [expQty, setExpQty] = useState('1');
  const [expDate, setExpDate] = useState(todayIso());
  const [expPayer, setExpPayer] = useState('');
  const [expSplit, setExpSplit] = useState<SplitMethod>('equal');
  const [expSelectedIds, setExpSelectedIds] = useState<string[]>([]);
  const [expCustomValues, setExpCustomValues] = useState<Record<string, string>>({});
  const [expIsAdjustment, setExpIsAdjustment] = useState(false);
  const [expAdjType, setExpAdjType] = useState<'gst' | 'service_charge' | 'tip' | 'discount' | 'misc'>('gst');
  const [expNotes, setExpNotes] = useState('');
  const [keepAdding, setKeepAdding] = useState(false);
  const [savingExp, setSavingExp] = useState(false);

  // Payment modal
  const [payOpen, setPayOpen] = useState(false);
  const [payFrom, setPayFrom] = useState('');
  const [payTo, setPayTo] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayIso());
  const [payRef, setPayRef] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  // Share modal
  const [shareOpen, setShareOpen] = useState(false);
  const [newShareUrl, setNewShareUrl] = useState<string | null>(null);
  const [creatingShare, setCreatingShare] = useState(false);

  // Delete confirmations
  const [deleteOutingOpen, setDeleteOutingOpen] = useState(false);
  const [deleteExpenseTarget, setDeleteExpenseTarget] = useState<Expense | null>(null);

  const loadData = useCallback(async () => {
    if (!outingId) return;
    try {
      const res = await apiFetch<OutingDetailResponse>(`/api/v1/outings/${outingId}`);
      setData(res);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to load outing', 'error');
      navigate('/outings');
    } finally {
      setLoading(false);
    }
  }, [outingId, showToast, navigate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const changeTab = (next: TabId) => {
    setTab(next);
    const sp = new URLSearchParams(searchParams);
    sp.set('tab', next);
    setSearchParams(sp, { replace: true });
  };

  const openAddExpense = () => {
    if (!data || data.participants.length === 0) {
      showToast('Add at least one friend before adding an expense.', 'error');
      changeTab('participants');
      setPartOpen(true);
      return;
    }
    setEditingExpense(null);
    setExpDesc('');
    setExpCat('Food');
    setExpAmount('');
    setExpQty('1');
    setExpDate(data.outing.date || todayIso());
    setExpPayer(data.participants[0].id);
    setExpSplit('equal');
    setExpSelectedIds(data.participants.map((p) => p.id));
    setExpCustomValues({});
    setExpIsAdjustment(false);
    setExpAdjType('gst');
    setExpNotes('');
    setExpOpen(true);
  };

  const openEditExpense = (exp: Expense) => {
    setEditingExpense(exp);
    setExpDesc(exp.description);
    setExpCat(exp.category);
    setExpAmount((exp.total_amount_minor / 100).toFixed(2));
    setExpQty(String(exp.quantity));
    setExpDate(exp.date);
    setExpPayer(exp.payer_participant_id);
    setExpSplit(exp.split_method);
    setExpSelectedIds(exp.allocations.map((a) => a.participant_id));
    const vals: Record<string, string> = {};
    for (const a of exp.allocations) {
      if (a.share_value !== null && a.share_value !== undefined) {
        vals[a.participant_id] = String(a.share_value);
      } else {
        vals[a.participant_id] = (a.amount_minor / 100).toFixed(2);
      }
    }
    setExpCustomValues(vals);
    setExpIsAdjustment(exp.is_adjustment);
    setExpAdjType((exp.adjustment_type as typeof expAdjType) || 'gst');
    setExpNotes(exp.notes || '');
    setKeepAdding(false);
    setExpOpen(true);
  };

  const handleSaveParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outingId) return;
    setSavingPart(true);
    try {
      await apiFetch(`/api/v1/outings/${outingId}/participants`, {
        method: 'POST',
        body: JSON.stringify({
          name: partName.trim(),
          email: partEmail.trim() || null,
          phone: partPhone.trim() || null,
        }),
      });
      setPartName('');
      setPartEmail('');
      setPartPhone('');
      setPartOpen(false);
      await loadData();
      showToast('Participant added.');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not add participant', 'error');
    } finally {
      setSavingPart(false);
    }
  };

  const handleDeleteParticipant = async (pid: string) => {
    try {
      await apiFetch(`/api/v1/participants/${pid}`, { method: 'DELETE' });
      await loadData();
      showToast('Participant removed.');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not remove participant', 'error');
    }
  };

  const toggleBeneficiary = (pid: string) => {
    setExpSelectedIds((prev) =>
      prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]
    );
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outingId || !data) return;
    const numericAmount = parseFloat(expAmount);
    if (Number.isNaN(numericAmount)) {
      showToast('Please enter a valid amount.', 'error');
      return;
    }
    if (expSelectedIds.length === 0) {
      showToast('Select at least one person who consumed this item.', 'error');
      return;
    }

    const allocations = expSelectedIds.map((pid) => {
      if (expSplit === 'equal' || expSplit === 'shared' || (expSplit === 'individual' && expSelectedIds.length === 1)) {
        return { participant_id: pid, value: null };
      }
      const v = parseFloat(expCustomValues[pid] || '0');
      return { participant_id: pid, value: Number.isNaN(v) ? 0 : v };
    });

    const payload = {
      description: expDesc.trim(),
      category: expCat,
      amount: numericAmount,
      quantity: parseFloat(expQty) || 1,
      payer_participant_id: expPayer,
      split_method: expSplit,
      allocations,
      is_adjustment: expIsAdjustment,
      adjustment_type: expIsAdjustment ? expAdjType : null,
      date: expDate,
      notes: expNotes.trim() || null,
    };

    setSavingExp(true);
    try {
      if (editingExpense) {
        await apiFetch(`/api/v1/expenses/${editingExpense.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast('Expense updated.');
        setExpOpen(false);
      } else {
        await apiFetch(`/api/v1/outings/${outingId}/expenses`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Expense added.');
        if (keepAdding) {
          setExpDesc('');
          setExpAmount('');
          setExpQty('1');
          setExpNotes('');
        } else {
          setExpOpen(false);
        }
      }
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not save expense', 'error');
    } finally {
      setSavingExp(false);
    }
  };

  const handleDeleteExpense = async () => {
    if (!deleteExpenseTarget) return;
    try {
      await apiFetch(`/api/v1/expenses/${deleteExpenseTarget.id}`, { method: 'DELETE' });
      setDeleteExpenseTarget(null);
      await loadData();
      showToast('Expense deleted.');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not delete expense', 'error');
    }
  };

  const openRecordPayment = (s: SettlementTransfer) => {
    setPayFrom(s.from_participant_id);
    setPayTo(s.to_participant_id);
    setPayAmount((s.amount_minor / 100).toFixed(2));
    setPayDate(todayIso());
    setPayRef('');
    setPayOpen(true);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outingId) return;
    setSavingPay(true);
    try {
      await apiFetch(`/api/v1/outings/${outingId}/settlements`, {
        method: 'POST',
        body: JSON.stringify({
          payer_participant_id: payFrom,
          receiver_participant_id: payTo,
          amount: parseFloat(payAmount),
          payment_date: payDate,
          reference: payRef.trim() || null,
          status: 'completed',
        }),
      });
      setPayOpen(false);
      await loadData();
      showToast('Payment recorded.');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not record payment', 'error');
    } finally {
      setSavingPay(false);
    }
  };

  const handleCreateShareLink = async () => {
    if (!outingId) return;
    setCreatingShare(true);
    try {
      const res = await apiFetch<{ id: string; token: string }>(`/api/v1/outings/${outingId}/share`, {
        method: 'POST',
      });
      const url = `${window.location.origin}/shared/${res.token}`;
      setNewShareUrl(url);
      await loadData();
      showToast('Share link created.');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not create share link', 'error');
    } finally {
      setCreatingShare(false);
    }
  };

  const handleRevokeShare = async (shareId: string) => {
    try {
      await apiFetch(`/api/v1/share/${shareId}`, { method: 'DELETE' });
      setNewShareUrl(null);
      await loadData();
      showToast('Share link revoked.');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not revoke link', 'error');
    }
  };

  const handleCopyInstructions = async () => {
    if (!data) return;
    const text = buildSettlementInstructions(
      data.outing.name,
      data.outing.currency,
      data.summary,
      data.summary.suggested_settlements
    );
    await navigator.clipboard.writeText(text);
    showToast('Settlement instructions copied.');
  };

  const handleWhatsAppShare = () => {
    if (!data) return;
    const text = buildSettlementInstructions(
      data.outing.name,
      data.outing.currency,
      data.summary,
      data.summary.suggested_settlements
    );
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const handleDeleteOuting = async () => {
    if (!outingId) return;
    try {
      await apiFetch(`/api/v1/outings/${outingId}`, { method: 'DELETE' });
      showToast('Outing deleted.');
      navigate('/outings');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not delete outing', 'error');
    }
  };

  if (loading || !data) {
    return <div className="tt-card h-64 animate-pulse bg-cream-light" />;
  }

  const { outing, participants, expenses, payments, summary } = data;
  const currency = outing.currency;

  const filteredExpenses = expenses.filter((e) => {
    if (expCategory !== 'all' && e.category !== expCategory) return false;
    if (expSearch.trim()) {
      const q = expSearch.toLowerCase();
      return e.description.toLowerCase().includes(q) || e.payer_name.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Back link & header */}
      <div>
        <Link to="/outings" className="inline-flex items-center gap-1.5 text-sm font-medium text-brown-muted hover:text-brown mb-3">
          <ArrowLeft className="w-4 h-4" />
          All outings
        </Link>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-medium text-brown">{outing.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-brown-muted">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-4 h-4" />
                {formatDate(outing.date)}
              </span>
              {outing.location && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-4 h-4" />
                  {outing.location}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-4 h-4" />
                {summary.participant_count} friends
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={openAddExpense} className="tt-btn-primary">
              <Plus className="w-4 h-4" />
              Add expense
            </button>
            <button type="button" onClick={() => setShareOpen(true)} className="tt-btn-secondary">
              <Share2 className="w-4 h-4" />
              Share
            </button>
            <button
              type="button"
              onClick={() => downloadFile(`/api/v1/outings/${outing.id}/export/pdf`, 'tabtally.pdf').catch(() => showToast('PDF export failed', 'error'))}
              className="tt-btn-secondary"
              aria-label="Export PDF"
            >
              <Download className="w-4 h-4" />
              PDF
            </button>
            <button
              type="button"
              onClick={() => downloadFile(`/api/v1/outings/${outing.id}/export/csv`, 'tabtally.csv').catch(() => showToast('CSV export failed', 'error'))}
              className="tt-btn-secondary"
              aria-label="Export CSV"
            >
              CSV
            </button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-beige overflow-x-auto">
        <div className="flex gap-1 min-w-max" role="tablist">
          {([
            { id: 'overview', label: 'Overview' },
            { id: 'expenses', label: `Expenses (${expenses.length})` },
            { id: 'participants', label: `Participants (${participants.length})` },
            { id: 'settlements', label: 'Settlements' },
          ] as { id: TabId; label: string }[]).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => changeTab(t.id)}
              className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors min-h-[44px] whitespace-nowrap ${
                tab === t.id
                  ? 'border-burgundy text-brown'
                  : 'border-transparent text-brown-muted hover:text-brown'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="tt-card p-5">
              <p className="text-[13px] font-medium text-brown-muted">Grand total</p>
              <p className="mt-1.5 font-display text-2xl sm:text-[28px] font-medium text-brown tabular-nums">
                {formatMoney(summary.grand_total_minor, currency)}
              </p>
            </div>
            <div className="tt-card p-5">
              <p className="text-[13px] font-medium text-brown-muted">Expenses</p>
              <p className="mt-1.5 font-display text-2xl sm:text-[28px] font-medium text-brown tabular-nums">
                {summary.expense_count}
              </p>
            </div>
            <div className="tt-card p-5">
              <p className="text-[13px] font-medium text-brown-muted">Participants</p>
              <p className="mt-1.5 font-display text-2xl sm:text-[28px] font-medium text-brown tabular-nums">
                {summary.participant_count}
              </p>
            </div>
            <div className="tt-card p-5">
              <p className="text-[13px] font-medium text-brown-muted">Pending settle</p>
              <p className="mt-1.5 font-display text-2xl sm:text-[28px] font-medium text-burgundy tabular-nums">
                {formatMoney(
                  summary.suggested_settlements.reduce((acc, s) => acc + s.amount_minor, 0),
                  currency
                )}
              </p>
            </div>
          </div>

          <section className="tt-card overflow-hidden">
            <div className="px-5 py-4 border-b border-beige bg-cream-light flex items-center justify-between">
              <h2 className="font-display text-xl font-medium text-brown">Per-person breakdown</h2>
              <span className="text-xs text-brown-muted">
                Net sum: {formatMoney(summary.balance_sum_minor, currency)}
              </span>
            </div>
            {summary.participant_balances.length === 0 ? (
              <div className="p-6 text-sm text-brown-muted">
                Add participants to start tracking consumption and payments.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-beige text-left text-xs text-brown-muted">
                      <th className="px-5 py-3 font-medium">Participant</th>
                      <th className="px-4 py-3 font-medium text-right">Consumed</th>
                      <th className="px-4 py-3 font-medium text-right">Paid</th>
                      <th className="px-5 py-3 font-medium text-right">Net balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-beige/70">
                    {summary.participant_balances.map((b) => (
                      <tr key={b.participant_id}>
                        <td className="px-5 py-3 font-medium text-brown">{b.name}</td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatMoney(b.consumed_minor, currency)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatMoney(b.paid_minor, currency)}
                        </td>
                        <td
                          className={`px-5 py-3 text-right font-semibold tabular-nums ${
                            b.net_balance_minor > 0
                              ? 'text-[#166534]'
                              : b.net_balance_minor < 0
                              ? 'text-[#991B1B]'
                              : 'text-brown-muted'
                          }`}
                        >
                          {b.net_balance_minor > 0 ? '+' : ''}
                          {formatMoney(b.net_balance_minor, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setDeleteOutingOpen(true)}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#991B1B] hover:underline"
            >
              <Trash2 className="w-4 h-4" />
              Delete outing
            </button>
          </div>
        </div>
      )}

      {/* TAB: EXPENSES */}
      {tab === 'expenses' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-brown-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                className="tt-input pl-10"
                placeholder="Search item or payer..."
                value={expSearch}
                onChange={(e) => setExpSearch(e.target.value)}
              />
            </div>
            <select
              className="tt-input sm:w-48"
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value as 'all' | ExpenseCategory)}
              aria-label="Filter by category"
            >
              <option value="all">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {filteredExpenses.length === 0 ? (
            <div className="tt-card p-10 text-center">
              <h3 className="font-display text-2xl font-medium text-brown">No expenses recorded</h3>
              <p className="mt-2 text-sm text-brown-muted">
                Add food items, drinks, GST, or shared costs to calculate everyone&apos;s share.
              </p>
              <button type="button" onClick={openAddExpense} className="tt-btn-primary mt-5">
                <Plus className="w-4 h-4" />
                Add first expense
              </button>
            </div>
          ) : (
            <div className="tt-card divide-y divide-beige/70 overflow-hidden">
              {filteredExpenses.map((e) => (
                <div key={e.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-[15px] font-medium text-ink">{e.description}</p>
                      <span className="text-xs px-2 py-0.5 rounded bg-cream border border-beige text-brown-muted">
                        {e.category}
                      </span>
                      {e.is_adjustment && (
                        <span className="text-xs px-2 py-0.5 rounded bg-burgundy-soft text-burgundy">
                          {e.adjustment_type || 'Adjustment'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-brown-muted mt-1">
                      Paid by <strong className="text-brown">{e.payer_name}</strong> ·{' '}
                      Split ({e.split_method}): {e.allocations.map((a) => a.participant_name).join(', ')}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <span className="text-[15px] font-semibold text-brown tabular-nums">
                      {formatMoney(e.total_amount_minor, currency)}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditExpense(e)}
                        className="p-2 rounded-lg text-brown-muted hover:text-brown hover:bg-cream-light min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
                        aria-label={`Edit ${e.description}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteExpenseTarget(e)}
                        className="p-2 rounded-lg text-brown-muted hover:text-[#991B1B] hover:bg-[#FCEEEE] min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
                        aria-label={`Delete ${e.description}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: PARTICIPANTS */}
      {tab === 'participants' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => setPartOpen(true)} className="tt-btn-primary">
              <Plus className="w-4 h-4" />
              Add friend
            </button>
          </div>
          {participants.length === 0 ? (
            <div className="tt-card p-10 text-center">
              <h3 className="font-display text-2xl font-medium text-brown">No participants yet</h3>
              <p className="mt-2 text-sm text-brown-muted">
                Friends do not need a TabTally account to be added to an outing.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {participants.map((p) => {
                const bal = summary.participant_balances.find((b) => b.participant_id === p.id);
                return (
                  <div key={p.id} className="tt-card p-5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-cream border border-beige text-brown text-xs font-semibold flex items-center justify-center shrink-0">
                        {getInitials(p.name)}
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-brown truncate">{p.name}</p>
                        <p className="text-xs text-brown-muted tabular-nums">
                          Consumed {formatMoney(bal?.consumed_minor || 0, currency)} · Paid {formatMoney(bal?.paid_minor || 0, currency)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteParticipant(p.id)}
                      className="p-2 rounded-lg text-brown-muted hover:text-[#991B1B] hover:bg-[#FCEEEE]"
                      aria-label={`Remove ${p.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB: SETTLEMENTS */}
      {tab === 'settlements' && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleCopyInstructions} className="tt-btn-secondary">
              <Copy className="w-4 h-4" />
              Copy summary
            </button>
            <button type="button" onClick={handleWhatsAppShare} className="tt-btn-secondary">
              <MessageCircle className="w-4 h-4" />
              Share via WhatsApp
            </button>
          </div>

          <section className="tt-card overflow-hidden">
            <div className="px-5 py-4 border-b border-beige bg-cream-light">
              <h2 className="font-display text-xl font-medium text-brown">Pending settlements</h2>
            </div>
            {summary.suggested_settlements.length === 0 ? (
              <div className="p-6 flex items-center gap-2 text-[#166534] font-medium text-sm">
                <CheckCircle2 className="w-4 h-4" />
                Every balance in this outing is settled.
              </div>
            ) : (
              <div className="divide-y divide-beige/70">
                {summary.suggested_settlements.map((s, idx) => (
                  <div key={idx} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-[15px]">
                      <strong className="text-brown">{s.from_name}</strong>{' '}
                      <span className="text-brown-muted">owes</span>{' '}
                      <strong className="text-brown">{s.to_name}</strong>{' '}
                      <span className="ml-1 font-semibold text-burgundy tabular-nums">
                        {formatMoney(s.amount_minor, currency)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openRecordPayment(s)}
                      className="tt-btn-primary w-full sm:w-auto"
                    >
                      Record payment
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="tt-card overflow-hidden">
            <div className="px-5 py-4 border-b border-beige bg-cream-light">
              <h2 className="font-display text-xl font-medium text-brown">Payment history ({payments.length})</h2>
            </div>
            {payments.length === 0 ? (
              <div className="p-6 text-sm text-brown-muted">No payments recorded yet.</div>
            ) : (
              <div className="divide-y divide-beige/70">
                {payments.map((pay) => (
                  <div key={pay.id} className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm">
                    <div>
                      <p className="text-ink">
                        <strong className="text-brown">{pay.payer_name}</strong> paid{' '}
                        <strong className="text-brown">{pay.receiver_name}</strong>
                      </p>
                      <p className="text-xs text-brown-muted mt-0.5">
                        {formatDate(pay.payment_date)}
                        {pay.reference ? ` · Ref: ${pay.reference}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-semibold text-[#166534] tabular-nums">
                        {formatMoney(pay.amount_minor, currency)}
                      </p>
                      <span className="text-xs capitalize text-brown-muted">{pay.status}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* MODAL: Add Participant */}
      <Modal open={partOpen} onClose={() => setPartOpen(false)} title="Add friend to outing">
        <form onSubmit={handleSaveParticipant} className="space-y-4">
          <div>
            <label htmlFor="part-name" className="tt-label">Name</label>
            <input
              id="part-name"
              type="text"
              required
              className="tt-input"
              placeholder="Ranjan"
              value={partName}
              onChange={(e) => setPartName(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="part-email" className="tt-label">Email (optional)</label>
            <input
              id="part-email"
              type="email"
              className="tt-input"
              placeholder="ranjan@example.com"
              value={partEmail}
              onChange={(e) => setPartEmail(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="part-phone" className="tt-label">Phone (optional)</label>
            <input
              id="part-phone"
              type="text"
              className="tt-input"
              value={partPhone}
              onChange={(e) => setPartPhone(e.target.value)}
            />
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-2">
            <button type="button" onClick={() => setPartOpen(false)} className="tt-btn-secondary">Cancel</button>
            <button type="submit" disabled={savingPart} className="tt-btn-primary">
              {savingPart ? 'Adding...' : 'Add friend'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Add/Edit Expense */}
      <Modal
        open={expOpen}
        onClose={() => setExpOpen(false)}
        title={editingExpense ? 'Edit expense' : 'Add itemized expense'}
        description="Separate who consumed this item from who paid for it."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSaveExpense} className="space-y-4">
          <div>
            <label htmlFor="exp-desc" className="tt-label">Item / description</label>
            <input
              id="exp-desc"
              type="text"
              required
              className="tt-input"
              placeholder="Chicken soup, Reshmi kebab, GST..."
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="exp-amt" className="tt-label">Amount ({currency})</label>
              <input
                id="exp-amt"
                type="number"
                step="0.01"
                required
                className="tt-input tabular-nums"
                placeholder="185.00"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="exp-qty" className="tt-label">Quantity</label>
              <input
                id="exp-qty"
                type="number"
                step="0.5"
                min="0.1"
                required
                className="tt-input tabular-nums"
                value={expQty}
                onChange={(e) => setExpQty(e.target.value)}
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="exp-cat" className="tt-label">Category</label>
              <select
                id="exp-cat"
                className="tt-input"
                value={expCat}
                onChange={(e) => setExpCat(e.target.value as ExpenseCategory)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="exp-payer" className="tt-label">Who paid?</label>
              <select
                id="exp-payer"
                required
                className="tt-input"
                value={expPayer}
                onChange={(e) => setExpPayer(e.target.value)}
              >
                {participants.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="exp-split" className="tt-label">Split method</label>
              <select
                id="exp-split"
                className="tt-input"
                value={expSplit}
                onChange={(e) => setExpSplit(e.target.value as SplitMethod)}
              >
                {SPLIT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[13px] font-medium text-brown">Who consumed / shares this?</span>
              <button
                type="button"
                className="text-xs font-medium text-burgundy hover:underline"
                onClick={() =>
                  setExpSelectedIds(
                    expSelectedIds.length === participants.length ? [] : participants.map((p) => p.id)
                  )
                }
              >
                {expSelectedIds.length === participants.length ? 'Clear all' : 'Select all'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {participants.map((p) => {
                const checked = expSelectedIds.includes(p.id);
                const needsValue =
                  checked &&
                  (expSplit === 'unequal' ||
                    expSplit === 'percentage' ||
                    expSplit === 'quantity' ||
                    (expSplit === 'individual' && expSelectedIds.length > 1));
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border transition-colors ${
                      checked ? 'bg-cream-light border-beige-dark' : 'bg-white border-beige'
                    }`}
                  >
                    <label className="flex items-center gap-2.5 text-sm font-medium text-brown cursor-pointer flex-1 min-h-[28px]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBeneficiary(p.id)}
                        className="accent-[#810B38] w-4 h-4"
                      />
                      <span className="truncate">{p.name}</span>
                    </label>
                    {needsValue && (
                      <input
                        type="number"
                        step="0.01"
                        className="w-20 h-8 px-2 text-right text-sm border border-beige-dark rounded bg-white tabular-nums"
                        placeholder={expSplit === 'percentage' ? '%' : expSplit === 'quantity' ? 'qty' : 'amt'}
                        value={expCustomValues[p.id] || ''}
                        onChange={(e) =>
                          setExpCustomValues((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex items-center gap-2 text-sm text-brown cursor-pointer">
              <input
                type="checkbox"
                checked={expIsAdjustment}
                onChange={(e) => setExpIsAdjustment(e.target.checked)}
                className="accent-[#810B38] w-4 h-4"
              />
              Tax, tip, or discount adjustment
            </label>
            {expIsAdjustment && (
              <select
                className="tt-input"
                value={expAdjType}
                onChange={(e) => setExpAdjType(e.target.value as typeof expAdjType)}
              >
                <option value="gst">GST</option>
                <option value="service_charge">Service charge</option>
                <option value="tip">Tip</option>
                <option value="discount">Discount (use negative amount)</option>
                <option value="misc">Miscellaneous</option>
              </select>
            )}
          </div>

          {!editingExpense && (
            <label className="flex items-center gap-2 text-xs text-brown-muted cursor-pointer">
              <input
                type="checkbox"
                checked={keepAdding}
                onChange={(e) => setKeepAdding(e.target.checked)}
                className="accent-[#810B38] w-4 h-4"
              />
              Keep dialog open to quickly add another item
            </label>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-2">
            <button type="button" onClick={() => setExpOpen(false)} className="tt-btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={savingExp} className="tt-btn-primary">
              {savingExp ? 'Saving...' : editingExpense ? 'Save changes' : 'Add expense'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Record Payment */}
      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Record settlement payment"
        description="Partial payments are supported and automatically recalculate remaining balances."
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <div>
            <label htmlFor="pay-amount" className="tt-label">Amount ({currency})</label>
            <input
              id="pay-amount"
              type="number"
              step="0.01"
              min="0.01"
              required
              className="tt-input tabular-nums"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="pay-date" className="tt-label">Payment date</label>
            <input
              id="pay-date"
              type="date"
              required
              className="tt-input"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="pay-ref" className="tt-label">Reference / UPI ID (optional)</label>
            <input
              id="pay-ref"
              type="text"
              className="tt-input"
              placeholder="UPI-123456"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
            />
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-2">
            <button type="button" onClick={() => setPayOpen(false)} className="tt-btn-secondary">Cancel</button>
            <button type="submit" disabled={savingPay} className="tt-btn-primary">
              {savingPay ? 'Recording...' : 'Confirm payment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Share Link */}
      <Modal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title="Share read-only summary"
        description="Anyone with this link can view the outing summary without signing in. You can revoke it anytime."
      >
        <div className="space-y-4">
          <button
            type="button"
            onClick={handleCreateShareLink}
            disabled={creatingShare}
            className="tt-btn-primary w-full"
          >
            <Share2 className="w-4 h-4" />
            {creatingShare ? 'Creating link...' : 'Generate new share link'}
          </button>

          {newShareUrl && (
            <div className="p-3.5 rounded-lg bg-cream-light border border-beige space-y-2">
              <p className="text-xs font-medium text-brown">New share link (copy now):</p>
              <div className="flex gap-2">
                <input type="text" readOnly value={newShareUrl} className="tt-input text-xs" />
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(newShareUrl);
                    showToast('Share link copied.');
                  }}
                  className="tt-btn-secondary shrink-0 px-3"
                >
                  <Copy className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {data.share_links && data.share_links.length > 0 && (
            <div className="pt-2 border-t border-beige/70 space-y-2">
              <p className="text-xs font-medium text-brown-muted">Active links ({data.share_links.length})</p>
              {data.share_links.map((link) => (
                <div key={link.id} className="flex items-center justify-between text-xs py-2 px-3 rounded bg-cream-light">
                  <span className="text-brown">Created {formatDate(link.created_at)}</span>
                  <button
                    type="button"
                    onClick={() => handleRevokeShare(link.id)}
                    className="inline-flex items-center gap-1 text-[#991B1B] font-medium hover:underline"
                  >
                    <Link2Off className="w-3.5 h-3.5" />
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteOutingOpen}
        onClose={() => setDeleteOutingOpen(false)}
        onConfirm={handleDeleteOuting}
        title="Delete outing"
        message={`Delete "${outing.name}" and all of its expenses and settlement records?`}
        confirmLabel="Delete outing"
      />

      <ConfirmDialog
        open={Boolean(deleteExpenseTarget)}
        onClose={() => setDeleteExpenseTarget(null)}
        onConfirm={handleDeleteExpense}
        title="Delete expense"
        message={`Delete "${deleteExpenseTarget?.description}" and recalculate balances?`}
        confirmLabel="Delete expense"
      />
    </div>
  );
};

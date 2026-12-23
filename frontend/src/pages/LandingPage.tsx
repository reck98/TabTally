import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  FileDown,
  Lock,
  Share2,
  SlidersHorizontal,
  Calculator,
  Github,
  Menu,
  X,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';

interface DemoItem {
  id: string;
  name: string;
  amountMinor: number;
  initialShared: string[];
  initialPayer: string;
}

const DEMO_FRIENDS = ['Aashish', 'Ranjan', 'Vikram'];

const INITIAL_ITEMS: DemoItem[] = [
  {
    id: 'soup',
    name: 'Chicken soup',
    amountMinor: 18500,
    initialShared: ['Aashish', 'Ranjan'],
    initialPayer: 'Aashish',
  },
  {
    id: 'kebab',
    name: 'Reshmi chicken kebab',
    amountMinor: 38000,
    initialShared: ['Aashish', 'Ranjan', 'Vikram'],
    initialPayer: 'Aashish',
  },
  {
    id: 'mutton',
    name: 'Mutton curry',
    amountMinor: 26500,
    initialShared: ['Aashish', 'Vikram'],
    initialPayer: 'Vikram',
  },
  {
    id: 'roti',
    name: 'Missi roti (×2)',
    amountMinor: 8000,
    initialShared: ['Ranjan'],
    initialPayer: 'Ranjan',
  },
];

function fmtInr(minor: number): string {
  const abs = Math.abs(minor) / 100;
  return `${minor < 0 ? '-' : ''}₹${abs.toFixed(2)}`;
}

function computeDemoSettlements(
  items: DemoItem[],
  sharedMap: Record<string, string[]>,
  payerMap: Record<string, string>
) {
  const consumed: Record<string, number> = {};
  const paid: Record<string, number> = {};
  for (const f of DEMO_FRIENDS) {
    consumed[f] = 0;
    paid[f] = 0;
  }

  let total = 0;
  for (const item of items) {
    const consumers = sharedMap[item.id] || [];
    if (consumers.length === 0) continue;
    total += item.amountMinor;
    const payer = payerMap[item.id] || item.initialPayer;
    paid[payer] = (paid[payer] || 0) + item.amountMinor;

    const base = Math.floor(item.amountMinor / consumers.length);
    const rem = item.amountMinor - base * consumers.length;
    const sorted = [...consumers].sort();
    sorted.forEach((person, idx) => {
      consumed[person] += base + (idx < rem ? 1 : 0);
    });
  }

  const net = DEMO_FRIENDS.map((f) => ({
    name: f,
    consumed: consumed[f],
    paid: paid[f],
    balance: paid[f] - consumed[f],
  }));

  const creditors = net.filter((n) => n.balance > 0).map((n) => ({ ...n })).sort((a, b) => b.balance - a.balance);
  const debtors = net.filter((n) => n.balance < 0).map((n) => ({ name: n.name, owe: -n.balance })).sort((a, b) => b.owe - a.owe);

  const transfers: { from: string; to: string; amount: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amt = Math.min(debtors[i].owe, creditors[j].balance);
    if (amt > 0) {
      transfers.push({ from: debtors[i].name, to: creditors[j].name, amount: amt });
    }
    debtors[i].owe -= amt;
    creditors[j].balance -= amt;
    if (debtors[i].owe === 0) i++;
    if (creditors[j].balance === 0) j++;
  }

  return { total, net, transfers };
}

export const LandingPage: React.FC = () => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sharedMap, setSharedMap] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(INITIAL_ITEMS.map((item) => [item.id, item.initialShared]))
  );
  const [payerMap, setPayerMap] = useState<Record<string, string>>(() =>
    Object.fromEntries(INITIAL_ITEMS.map((item) => [item.id, item.initialPayer]))
  );
  const [pulseKey, setPulseKey] = useState(0);

  const calc = useMemo(
    () => computeDemoSettlements(INITIAL_ITEMS, sharedMap, payerMap),
    [sharedMap, payerMap]
  );

  const toggleConsumer = (itemId: string, person: string) => {
    setSharedMap((prev) => {
      const current = prev[itemId] || [];
      if (current.includes(person)) {
        if (current.length === 1) return prev; // Keep at least one consumer
        return { ...prev, [itemId]: current.filter((p) => p !== person) };
      }
      return { ...prev, [itemId]: [...current, person] };
    });
    setPulseKey((k) => k + 1);
  };

  const cyclePayer = (itemId: string) => {
    setPayerMap((prev) => {
      const cur = prev[itemId] || DEMO_FRIENDS[0];
      const next = DEMO_FRIENDS[(DEMO_FRIENDS.indexOf(cur) + 1) % DEMO_FRIENDS.length];
      return { ...prev, [itemId]: next };
    });
    setPulseKey((k) => k + 1);
  };

  return (
    <div className="min-h-screen bg-cream text-ink flex flex-col">
      {/* Fixed clean navigation */}
      <header className="sticky top-0 z-40 bg-cream border-b border-beige">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 h-[72px] flex items-center justify-between gap-6">
          <Link to="/" aria-label="TabTally home">
            <BrandMark />
          </Link>

          <nav className="hidden md:flex items-center gap-8 text-[15px] font-medium text-brown-muted" aria-label="Primary">
            <a href="#how-it-works" className="hover:text-brown transition-colors tt-underline">
              How it works
            </a>
            <a href="#features" className="hover:text-brown transition-colors tt-underline">
              Features
            </a>
            <a href="#security" className="hover:text-brown transition-colors tt-underline">
              Security
            </a>
          </nav>

          <div className="hidden md:flex items-center gap-4">
            <Link to="/login" className="text-[15px] font-medium text-brown hover:text-burgundy transition-colors px-2 py-2">
              Sign in
            </Link>
            <Link to="/register" className="tt-btn-primary">
              Create account
            </Link>
          </div>

          <div className="flex md:hidden items-center gap-2">
            <Link to="/register" className="tt-btn-primary min-h-[40px] px-4 text-sm">
              Start
            </Link>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="w-10 h-10 inline-flex items-center justify-center rounded-lg border border-beige-dark bg-white text-brown"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            >
              {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile menu sheet */}
        {menuOpen && (
          <div className="md:hidden border-t border-beige bg-white px-5 py-4 space-y-1">
            <a
              href="#how-it-works"
              onClick={() => setMenuOpen(false)}
              className="block py-3 text-[16px] font-medium text-brown border-b border-beige/60"
            >
              How it works
            </a>
            <a
              href="#features"
              onClick={() => setMenuOpen(false)}
              className="block py-3 text-[16px] font-medium text-brown border-b border-beige/60"
            >
              Features
            </a>
            <a
              href="#security"
              onClick={() => setMenuOpen(false)}
              className="block py-3 text-[16px] font-medium text-brown border-b border-beige/60"
            >
              Security
            </a>
            <Link
              to="/login"
              onClick={() => setMenuOpen(false)}
              className="block py-3 text-[16px] font-medium text-burgundy"
            >
              Sign in
            </Link>
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* HERO: Interactive real bill splitter right on the first screen */}
        <section className="max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 py-14 sm:py-20 lg:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
            <div className="lg:col-span-5">
              <p className="tt-enter text-[13px] font-medium text-burgundy mb-4">
                Group expense splitter · INR & multi-currency
              </p>
              <h1 className="tt-enter-1 font-display text-[40px] sm:text-[52px] leading-[1.08] font-medium text-brown">
                Split every outing bill down to the rupee.
              </h1>
              <p className="tt-enter-2 mt-5 text-[16px] sm:text-[17px] leading-[1.6] text-brown-muted max-w-md">
                Enter what everyone consumed, record who actually paid, and let TabTally calculate exact shares and the fewest settlements.
              </p>

              <div className="tt-enter-3 mt-8 flex flex-col sm:flex-row gap-3">
                <Link to="/register" className="tt-btn-primary w-full sm:w-auto px-6">
                  Create account
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link to="/login" className="tt-btn-secondary w-full sm:w-auto px-6">
                  Sign in
                </Link>
              </div>

              <p className="tt-enter-3 mt-6 text-[13px] text-brown-muted">
                No app install for friends. Share a read-only link or export PDF and CSV.
              </p>
            </div>

            {/* Interactive Live Bill Frame */}
            <div id="live-example" className="lg:col-span-7 tt-enter-2">
              <div className="tt-card overflow-hidden">
                <div className="px-5 py-4 border-b border-beige bg-cream-light flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[15px] font-semibold text-brown">Dinner at Restaurant XYZ</p>
                    <p className="text-xs text-brown-muted mt-0.5">
                      Tap names to toggle who shared each dish, or tap payer to switch
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[11px] font-medium text-brown-muted">Total</p>
                    <p className="text-[16px] font-semibold text-brown tabular-nums">{fmtInr(calc.total)}</p>
                  </div>
                </div>

                <div className="divide-y divide-beige/70">
                  {INITIAL_ITEMS.map((item) => {
                    const consumers = sharedMap[item.id] || [];
                    const payer = payerMap[item.id] || item.initialPayer;
                    return (
                      <div
                        key={item.id}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-cream-light/50 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between sm:justify-start gap-3">
                            <span className="text-[15px] font-medium text-ink">{item.name}</span>
                            <span className="text-sm font-semibold text-brown tabular-nums sm:hidden">
                              {fmtInr(item.amountMinor)}
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {DEMO_FRIENDS.map((person) => {
                              const active = consumers.includes(person);
                              return (
                                <button
                                  key={person}
                                  type="button"
                                  onClick={() => toggleConsumer(item.id, person)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                                    active
                                      ? 'bg-brown text-white border-brown'
                                      : 'bg-white text-brown-muted border-beige hover:border-brown/40'
                                  }`}
                                >
                                  {active && <Check className="w-3 h-3" />}
                                  {person}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:flex-col sm:items-end gap-1.5 shrink-0">
                          <span className="hidden sm:inline text-[15px] font-semibold text-brown tabular-nums">
                            {fmtInr(item.amountMinor)}
                          </span>
                          <button
                            type="button"
                            onClick={() => cyclePayer(item.id)}
                            className="text-xs font-medium px-2.5 py-1 rounded bg-cream-light border border-beige text-brown hover:border-burgundy/60 transition-colors"
                          >
                            Paid by {payer}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Live balance strip */}
                <div className="px-5 py-3 border-t border-beige bg-white grid grid-cols-3 gap-2 text-center">
                  {calc.net.map((row) => (
                    <div key={row.name}>
                      <p className="text-xs text-brown-muted">{row.name}</p>
                      <p
                        className={`text-sm font-semibold tabular-nums transition-colors ${
                          row.balance > 0
                            ? 'text-[#166534]'
                            : row.balance < 0
                            ? 'text-[#991B1B]'
                            : 'text-brown-muted'
                        }`}
                      >
                        {row.balance > 0 ? '+' : ''}
                        {fmtInr(row.balance)}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Live settlement result */}
                <div
                  key={pulseKey}
                  className="px-5 py-3.5 border-t border-beige bg-[#EBF5EE] tt-settle-flash"
                >
                  {calc.transfers.length === 0 ? (
                    <p className="text-sm font-medium text-[#166534]">Everyone is settled.</p>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="text-[#166534] font-medium">Minimum transfers</span>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#166534] font-semibold tabular-nums">
                        {calc.transfers.map((t, i) => (
                          <span key={i}>
                            {t.from} → {t.to} {fmtInr(t.amount)}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section id="how-it-works" className="bg-cream-light border-y border-beige">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 py-16 sm:py-24">
            <div className="max-w-xl mb-12">
              <h2 className="font-display text-[32px] sm:text-[40px] leading-[1.14] font-medium text-brown">
                Three steps from receipt to settled.
              </h2>
              <p className="mt-3 text-[16px] text-brown-muted">
                Built around the exact way friends share restaurant bills and group trips.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 md:gap-10">
              {[
                {
                  num: '01',
                  title: 'Add friends to an outing',
                  body: 'List everyone joining dinner or a trip. Friends never need to sign up just to be part of a split.',
                },
                {
                  num: '02',
                  title: 'Record items and payers',
                  body: 'Add dishes, drinks, GST, or discounts one by one. Assign who consumed each item separately from who paid the bill.',
                },
                {
                  num: '03',
                  title: 'Review and settle once',
                  body: 'TabTally computes net balances in integer paise, minimizes transfers, and tracks partial or full payments.',
                },
              ].map((step) => (
                <div key={step.num} className="pt-6 border-t border-beige-dark">
                  <p className="text-[13px] font-semibold text-burgundy tabular-nums">{step.num}</p>
                  <h3 className="mt-3 font-display text-2xl font-medium text-brown">{step.title}</h3>
                  <p className="mt-2.5 text-[15px] leading-[1.6] text-brown-muted">{step.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FEATURES */}
        <section id="features" className="max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 py-16 sm:py-24">
          <div className="max-w-xl mb-12">
            <h2 className="font-display text-[32px] sm:text-[40px] leading-[1.14] font-medium text-brown">
              Exact math, flexible rules.
            </h2>
            <p className="mt-3 text-[16px] text-brown-muted">
              Every outing can mix equal splits, individual orders, custom amounts, and taxes without breaking reconciliation.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {[
              {
                icon: Calculator,
                title: 'Integer minor-unit ledger',
                body: 'All calculations run in integer paise with deterministic largest-remainder rounding so net balances always sum to zero.',
              },
              {
                icon: SlidersHorizontal,
                title: 'Six split methods per item',
                body: 'Switch between equal, individual, shared among selected, custom amounts, percentages, or quantity ratios on any dish.',
              },
              {
                icon: Share2,
                title: 'Read-only share links',
                body: 'Send an unguessable summary link or WhatsApp breakdown to your group without exposing private account details.',
              },
              {
                icon: FileDown,
                title: 'PDF and CSV reports',
                body: 'Download itemized expense logs, participant totals, and settlement schedules for trips and recurring group tabs.',
              },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <div key={feat.title} className="tt-card tt-card-link p-6 sm:p-7">
                  <div className="w-10 h-10 rounded-lg bg-cream-light border border-beige flex items-center justify-center text-burgundy">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="mt-5 font-display text-2xl font-medium text-brown">{feat.title}</h3>
                  <p className="mt-2 text-[15px] leading-[1.6] text-brown-muted">{feat.body}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* SECURITY & CLOSING BAND */}
        <section id="security" className="bg-brown text-cream">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 py-16 sm:py-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-7">
                <div className="inline-flex items-center gap-2 text-[13px] font-medium text-beige mb-4">
                  <Lock className="w-4 h-4" />
                  Private by default
                </div>
                <h2 className="font-display text-[32px] sm:text-[42px] leading-[1.12] font-medium text-cream">
                  Your outings stay strictly yours.
                </h2>
                <p className="mt-4 text-[16px] leading-[1.65] text-beige max-w-xl">
                  Passwords are hashed with Argon2id, verification and sign-in OTPs are stored hashed with strict attempt limits, sessions use rotating HttpOnly cookies with server-side revocation, and every API request verifies ownership.
                </p>
              </div>
              <div className="lg:col-span-5 lg:flex lg:justify-end">
                <div className="flex flex-col sm:flex-row lg:flex-col gap-3 w-full sm:w-auto">
                  <Link
                    to="/register"
                    className="inline-flex items-center justify-center gap-2 min-h-[48px] px-7 rounded-lg bg-cream text-brown font-semibold text-[15px] hover:bg-white transition-colors"
                  >
                    Create account
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link
                    to="/login"
                    className="inline-flex items-center justify-center min-h-[48px] px-7 rounded-lg border border-beige/50 text-cream font-medium text-[15px] hover:border-cream transition-colors"
                  >
                    Sign in with password or OTP
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-cream border-t border-beige">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-4">
            <BrandMark compact />
            <span className="hidden sm:inline text-beige-dark" aria-hidden="true">·</span>
            <p className="text-sm text-brown-muted">
              Made with ❤️ by{' '}
              <a
                href="https://github.com/reck98"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-brown hover:text-burgundy underline underline-offset-4 transition-colors"
              >
                reck98
              </a>
            </p>
          </div>

          <a
            href="https://github.com/reck98/TabTally"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-beige-dark text-sm font-medium text-brown hover:border-burgundy hover:text-burgundy transition-colors"
          >
            <Github className="w-4 h-4" />
            Open source
          </a>
        </div>
      </footer>
    </div>
  );
};

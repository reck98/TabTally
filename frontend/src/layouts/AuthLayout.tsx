import React from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

const sampleItems = [
  { name: 'Chicken soup', shared: 'Aashish, Ranjan', payer: 'Aashish', amount: '₹185.00' },
  { name: 'Reshmi chicken kebab', shared: 'Aashish, Ranjan', payer: 'Aashish', amount: '₹380.00' },
  { name: 'Mutton curry', shared: 'Aashish', payer: 'Aashish', amount: '₹265.00' },
  { name: 'Missi roti (×2)', shared: 'Ranjan', payer: 'Ranjan', amount: '₹80.00' },
];

export const AuthLayout: React.FC<AuthLayoutProps> = ({ title, subtitle, children }) => {
  return (
    <div className="min-h-screen bg-cream flex flex-col">
      <header className="w-full border-b border-beige bg-cream">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 h-16 flex items-center justify-between">
          <Link to="/" aria-label="TabTally home">
            <BrandMark />
          </Link>
          <span className="text-sm text-brown-muted hidden sm:inline">
            Every outing. Every expense. Fairly split.
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left: Product preview (desktop) */}
          <section className="hidden lg:block lg:col-span-6 space-y-6" aria-label="TabTally product overview">
            <div>
              <h1 className="font-display text-[40px] leading-[1.12] font-medium text-brown">
                Group expense splitting without spreadsheets.
              </h1>
              <p className="mt-4 text-[16px] leading-relaxed text-brown-muted max-w-lg">
                Enter what everyone consumed, record who paid for each item, and let TabTally calculate exact shares and the fewest settlements.
              </p>
            </div>

            {/* Live HTML UI preview of a real itemized outing */}
            <div className="tt-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-beige bg-cream-light flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-brown">Dinner at Restaurant XYZ</p>
                  <p className="text-xs text-brown-muted">2 participants · 4 items · INR</p>
                </div>
                <span className="text-xs font-medium px-2.5 py-1 rounded bg-white border border-beige text-brown tabular-nums">
                  Total ₹910.00
                </span>
              </div>

              <div className="divide-y divide-beige/70">
                {sampleItems.map((item) => (
                  <div key={item.name} className="px-5 py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">{item.name}</p>
                      <p className="text-xs text-brown-muted truncate">
                        Shared by {item.shared} · Paid by {item.payer}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-brown tabular-nums shrink-0">
                      {item.amount}
                    </span>
                  </div>
                ))}
              </div>

              <div className="px-5 py-3.5 border-t border-beige bg-[#EBF5EE] flex items-center justify-between">
                <span className="text-sm text-[#166534] font-medium">Suggested settlement</span>
                <span className="text-sm font-semibold text-[#166534] tabular-nums">
                  Ranjan pays Aashish ₹282.50
                </span>
              </div>
            </div>
          </section>

          {/* Right: Auth card */}
          <section className="lg:col-span-6 w-full max-w-md mx-auto lg:mr-0">
            <div className="tt-card p-6 sm:p-8">
              <div className="mb-6">
                <h2 className="font-display text-[28px] font-medium text-brown leading-tight">
                  {title}
                </h2>
                <p className="mt-1.5 text-[15px] text-brown-muted">{subtitle}</p>
              </div>
              {children}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};

import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ReceiptText,
  ArrowLeftRight,
  Settings,
  LogOut,
  Plus,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../contexts/AuthContext';
import { getInitials } from '../utils/format';

const navItems = [
  { to: '/dashboard', label: 'Dashboard', mobileLabel: 'Home', icon: LayoutDashboard },
  { to: '/outings', label: 'My outings', mobileLabel: 'Outings', icon: ReceiptText },
  { to: '/settlements', label: 'Settlements', mobileLabel: 'Settle', icon: ArrowLeftRight },
  { to: '/settings', label: 'Settings', mobileLabel: 'Profile', icon: Settings },
];

export const AppLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-cream flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-beige px-5 py-6 justify-between">
        <div>
          <div className="px-2 pb-6 border-b border-beige/70">
            <NavLink to="/dashboard" aria-label="TabTally dashboard">
              <BrandMark />
            </NavLink>
            <p className="mt-2 text-xs text-brown-muted">Every outing. Fairly split.</p>
          </div>

          <div className="mt-6">
            <button
              type="button"
              onClick={() => navigate('/outings?new=1')}
              className="tt-btn-primary w-full justify-center"
            >
              <Plus className="w-4 h-4" />
              New outing
            </button>
          </div>

          <nav className="mt-6 space-y-1" aria-label="Primary navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2.5 rounded-lg text-[15px] font-medium transition-colors min-h-[44px] ${
                      isActive
                        ? 'bg-cream text-brown border border-beige'
                        : 'text-brown-muted hover:text-brown hover:bg-cream-light border border-transparent'
                    }`
                  }
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-beige/70">
          <div className="flex items-center gap-3 px-2 mb-3">
            <div className="w-9 h-9 rounded-full bg-burgundy text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {getInitials(user?.username || 'U')}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-brown truncate">{user?.username}</p>
              <p className="text-xs text-brown-muted truncate">{user?.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-brown-muted hover:text-[#991B1B] hover:bg-[#FCEEEE] transition-colors min-h-[44px]"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-white border-b border-beige px-4 h-14 flex items-center justify-between">
        <NavLink to="/dashboard" aria-label="TabTally home">
          <BrandMark compact />
        </NavLink>
        <button
          type="button"
          onClick={() => navigate('/outings?new=1')}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-burgundy text-white text-sm font-medium"
        >
          <Plus className="w-4 h-4" />
          New
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 lg:pl-64 pb-24 lg:pb-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 py-6 lg:py-9">
          <Outlet />
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-beige pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 h-16">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 text-xs font-medium min-h-[44px] transition-colors ${
                    isActive ? 'text-burgundy' : 'text-brown-muted'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={`px-3 py-1 rounded-full ${
                        isActive ? 'bg-burgundy-soft' : 'bg-transparent'
                      }`}
                    >
                      <Icon className="w-[18px] h-[18px]" />
                    </span>
                    <span>{item.mobileLabel}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
};

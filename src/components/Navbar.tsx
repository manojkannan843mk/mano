import { useState } from 'react';
import { Menu, X, LogOut } from 'lucide-react';
import type { NavSection, UserProfile } from '../types/cricket';

interface NavbarProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  user: UserProfile | null;
  onLogout: () => void;
}

const BASE_NAV_ITEMS: Array<{ id: NavSection; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'match', label: 'Match Centre' },
  { id: 'predictions', label: 'Predictions' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'ai', label: 'AI Studio' },
];

export function Navbar({ activeSection, onNavigate, user, onLogout }: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAdmin = user?.role === 'admin' && Boolean(user.emailVerified);
  const navItems: Array<{ id: NavSection; label: string }> = isAdmin
    ? [...BASE_NAV_ITEMS, { id: 'admin', label: 'Admin' }]
    : BASE_NAV_ITEMS;

  const handleNavClick = (section: NavSection) => {
    onNavigate(section);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#223654] bg-[#08111F]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Brand wordmark only */}
        <button
          type="button"
          onClick={() => handleNavClick('dashboard')}
          className="font-display text-2xl font-bold tracking-wide text-slate-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-sm"
        >
          Krikbuzz <span className="text-emerald-400">Live</span>
        </button>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`relative py-1.5 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-sm ${
                  isActive
                    ? 'text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-emerald-400 rounded-full"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onLogout}
              title={`Signed in as ${user.name} (${user.role}, ${user.points} pts). Click to sign out.`}
              className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-[#223654] bg-[#0F1C30] px-4 py-2 text-xs font-medium text-slate-100 hover:border-slate-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
            >
              <span className="max-w-[120px] truncate">{user.name}</span>
              <span className="text-emerald-400">{user.points.toLocaleString()} pts</span>
              <LogOut className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleNavClick('auth')}
              className="hidden sm:inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              Sign In
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            className="inline-flex md:hidden items-center justify-center rounded-lg border border-[#223654] bg-[#0F1C30] p-2 text-slate-200 hover:bg-[#15253D] cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile collapsible navigation drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-[#223654] bg-[#08111F] px-4 py-3 space-y-1">
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#15253D] text-emerald-400'
                    : 'text-slate-300 hover:bg-[#0F1C30] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <div className="pt-2 border-t border-[#223654] mt-2">
            {user ? (
              <div className="flex items-center justify-between px-3 py-2">
                <div className="text-sm">
                  <div className="font-medium text-white">{user.name}</div>
                  <div className="text-xs text-emerald-400 tabular-nums">
                    {user.points.toLocaleString()} pts
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onLogout();
                    setMobileMenuOpen(false);
                  }}
                  className="rounded-lg border border-[#223654] px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => handleNavClick('auth')}
                className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 cursor-pointer"
              >
                Sign In / Sign Up
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

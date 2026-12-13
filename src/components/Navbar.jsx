import React, { useState } from 'react';
import { NavLink, Link, useNavigate } from 'react-router-dom';
import {
  Sun,
  Moon,
  Menu,
  X,
  LogOut,
  User,
  Crown,
  ChevronDown,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { useI18n } from '../context/I18nContext';
import { LanguageSwitcher, Button } from './ui/Primitives';

export default function Navbar() {
  const { user, logout, currentPlanId, currentPlan, isPaidPlan } = useAuth();
  const { isDarkMode, toggleTheme, mlHealth, savedItems, scanHistory } = useStore();
  const { t } = useI18n();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const navLinks = [
    { to: '/guardian', label: t.nav.guardian },
    { to: '/scan', label: t.nav.scanner },
    { to: '/demo', label: t.nav.demo },
    { to: '/compare', label: t.nav.compare },
    { to: '/saved', label: t.nav.saved, count: savedItems.length },
    { to: '/history', label: t.nav.history, count: scanHistory.length },
    { to: '/pricing', label: t.nav.pricing },
    { to: '/about', label: t.nav.about },
  ];

  const linkClass = ({ isActive }) =>
    `px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition flex items-center gap-1.5 ${
      isActive
        ? 'bg-limebolt-400/15 text-limebolt-600 dark:text-limebolt-400 font-semibold border border-limebolt-400/30'
        : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-900/5 dark:hover:bg-white/5 border border-transparent'
    }`;

  return (
    <header className="sticky top-0 z-40 w-full border-b border-zinc-900/10 dark:border-zinc-800/80 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        {/* Left: Brand Logo */}
        <Link to="/" className="flex items-center gap-2.5 shrink-0 group">
          <div className="w-8 h-8 rounded-lg bg-zinc-950 dark:bg-zinc-900 border border-emerald-500/30 overflow-hidden flex items-center justify-center p-1 group-hover:scale-105 transition-transform">
            <img src="/logo.png" alt="GymScan" className="w-full h-full object-contain" />
          </div>
          <span className="font-display font-black tracking-tight text-xl leading-none text-zinc-950 dark:text-white">
            GYM<span className="text-emerald-500 dark:text-emerald-400">SCAN</span>
          </span>
        </Link>

        {/* Center: Desktop Links */}
        <nav className="hidden xl:flex items-center gap-1">
          {navLinks.map((lnk) => (
            <NavLink key={lnk.to} to={lnk.to} className={linkClass}>
              <span>{lnk.label}</span>
              {typeof lnk.count === 'number' && lnk.count > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-zinc-900/10 dark:bg-white/10">
                  {lnk.count}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Right: Controls */}
        <div className="flex items-center gap-2">
          <span
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35 select-none"
            title="Vision OCR & Deterministic Purity Engine Active"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span>{mlHealth?.online ? t.nav.mlOnline : t.nav.aiLive}</span>
          </span>

          <div className="hidden md:block">
            <LanguageSwitcher />
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="w-9 h-9 rounded-xl gs-glass flex items-center justify-center text-zinc-700 dark:text-zinc-200 hover:border-limebolt-400/50 transition cursor-pointer"
          >
            {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-zinc-800" />}
          </button>

          {/* Desktop Auth / Avatar Menu */}
          {user ? (
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setUserMenuOpen((v) => !v)}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl gs-glass hover:border-limebolt-400/50 cursor-pointer"
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || user.name}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-lg object-cover border border-limebolt-400/40"
                  />
                ) : (
                  <div className="w-6 h-6 rounded-lg bg-limebolt-400 text-zinc-950 font-mono font-bold text-xs flex items-center justify-center">
                    {(user.displayName || user.name || user.email || 'U')[0].toUpperCase()}
                  </div>
                )}
                <span className="text-xs font-medium max-w-[90px] truncate text-zinc-900 dark:text-zinc-100">
                  {user.displayName || user.name || user.email?.split('@')[0]}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                    isPaidPlan
                      ? 'bg-limebolt-400 text-zinc-950'
                      : 'bg-zinc-500/20 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {currentPlanId === 'premium_yearly'
                    ? 'ELITE'
                    : currentPlanId === 'pro_monthly'
                    ? 'PRO'
                    : 'FREE'}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-2xl gs-glass p-2 shadow-2xl border border-zinc-900/10 dark:border-white/15 space-y-1 z-50">
                  <div className="px-3 py-2 border-b border-zinc-900/10 dark:border-white/10">
                    <p className="text-xs font-semibold truncate text-zinc-950 dark:text-white">
                      {user.displayName || user.name}
                    </p>
                    <p className="text-[11px] truncate text-zinc-500 dark:text-zinc-400">{user.email}</p>
                    <p className="text-[10px] font-mono uppercase text-limebolt-600 dark:text-limebolt-400 mt-0.5">
                      {currentPlan.name} {user.emailVerified ? '• Verified' : '• Unverified'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      navigate('/saved');
                    }}
                    className="w-full px-3 py-2 rounded-xl text-left text-xs hover:bg-zinc-500/10 flex items-center gap-2 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-limebolt-400" />
                    <span>{t.nav.saved}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      navigate('/pricing');
                    }}
                    className="w-full px-3 py-2 rounded-xl text-left text-xs hover:bg-zinc-500/10 flex items-center gap-2 cursor-pointer"
                  >
                    <Crown className="w-3.5 h-3.5 text-amber-400" />
                    <span>{t.nav.pricing}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      logout();
                    }}
                    className="w-full px-3 py-2 rounded-xl text-left text-xs text-red-500 hover:bg-red-500/10 flex items-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{t.nav.signOut}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              className="hidden sm:inline-flex items-center whitespace-nowrap gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-xs sm:text-sm font-semibold text-zinc-950 hover:bg-emerald-400 transition duration-200 shadow-md cursor-pointer"
              onClick={() => navigate('/auth')}
            >
              <User className="w-3.5 h-3.5" />
              <span>{t.nav.signIn}</span>
            </button>
          )}

          {/* Mobile Hamburger Toggle */}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="xl:hidden w-9 h-9 rounded-xl gs-glass flex items-center justify-center text-zinc-800 dark:text-white cursor-pointer"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="xl:hidden border-t border-zinc-900/10 dark:border-white/10 px-4 py-4 space-y-2 gs-glass">
          <div className="grid grid-cols-1 gap-1">
            {navLinks.map((lnk) => (
              <NavLink
                key={lnk.to}
                to={lnk.to}
                onClick={() => setMobileOpen(false)}
                className={linkClass}
              >
                <span>{lnk.label}</span>
                {typeof lnk.count === 'number' && lnk.count > 0 && (
                  <span className="ml-auto px-2 py-0.5 rounded-full text-[10px] font-mono bg-zinc-900/10 dark:bg-white/10">
                    {lnk.count}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
          <div className="pt-3 border-t border-zinc-900/10 dark:border-white/10 flex items-center justify-between gap-3">
            <LanguageSwitcher />
            {user ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  logout();
                  setMobileOpen(false);
                }}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t.nav.signOut}</span>
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => {
                  navigate('/auth');
                  setMobileOpen(false);
                }}
              >
                <User className="w-3.5 h-3.5" />
                <span>{t.nav.signIn}</span>
              </Button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

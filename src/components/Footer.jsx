import React from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../context/I18nContext';
import { LanguageSwitcher } from './ui/Primitives';

export default function Footer() {
  const { t } = useI18n();

  return (
    <footer className="border-t border-zinc-900/10 dark:border-white/10 bg-zinc-50/80 dark:bg-zinc-950/80 mt-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8">
          <div className="lg:col-span-2 space-y-4">
            <Link to="/" className="inline-flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-zinc-950 border border-limebolt-400/40 overflow-hidden p-1">
                <img src="/logo.png" alt="GymScan" className="w-full h-full object-contain" />
              </div>
              <span className="font-display font-bold text-lg text-zinc-950 dark:text-white">
                Gym<span className="text-limebolt-600 dark:text-limebolt-400">Scan</span>
              </span>
            </Link>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 max-w-sm leading-relaxed">
              {t.footer.blurb}
            </p>
            <LanguageSwitcher />
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-mono font-semibold uppercase tracking-wider text-zinc-950 dark:text-white">
              {t.footer.productCol}
            </h4>
            <ul className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400">
              <li><Link to="/scan" className="hover:text-limebolt-600 dark:hover:text-limebolt-400">{t.nav.scanner}</Link></li>
              <li><Link to="/guardian" className="hover:text-limebolt-600 dark:hover:text-limebolt-400">{t.nav.guardian}</Link></li>
              <li><Link to="/compare" className="hover:text-limebolt-600 dark:hover:text-limebolt-400">{t.nav.compare}</Link></li>
              <li><Link to="/pricing" className="hover:text-limebolt-600 dark:hover:text-limebolt-400">{t.nav.pricing}</Link></li>
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-mono font-semibold uppercase tracking-wider text-zinc-950 dark:text-white">
              {t.footer.companyCol}
            </h4>
            <ul className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400">
              <li><Link to="/saved" className="hover:text-limebolt-600 dark:hover:text-limebolt-400">{t.nav.saved}</Link></li>
              <li><Link to="/history" className="hover:text-limebolt-600 dark:hover:text-limebolt-400">{t.nav.history}</Link></li>
              <li><Link to="/about" className="hover:text-limebolt-600 dark:hover:text-limebolt-400">{t.nav.about}</Link></li>
              <li><Link to="/auth" className="hover:text-limebolt-600 dark:hover:text-limebolt-400">{t.nav.signIn}</Link></li>
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-mono font-semibold uppercase tracking-wider text-zinc-950 dark:text-white">
              {t.footer.legalCol}
            </h4>
            <ul className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400">
              <li><Link to="/terms" className="hover:text-limebolt-600 dark:hover:text-limebolt-400">Terms of Service</Link></li>
              <li><Link to="/privacy" className="hover:text-limebolt-600 dark:hover:text-limebolt-400">Privacy Policy</Link></li>
              <li><Link to="/about" className="hover:text-limebolt-600 dark:hover:text-limebolt-400">WADA Compliance Notice</Link></li>
            </ul>
          </div>
        </div>

        <div className="pt-6 border-t border-zinc-900/10 dark:border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-[11px] text-zinc-500 dark:text-zinc-400">
          <p className="max-w-2xl">{t.footer.disclaimer}</p>
          <p className="font-mono shrink-0">{t.footer.copyright}</p>
        </div>
      </div>
    </footer>
  );
}

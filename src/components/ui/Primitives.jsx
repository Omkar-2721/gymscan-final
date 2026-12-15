import React, { useState, useEffect } from 'react';
import { ChevronDown, Globe, Inbox, X } from 'lucide-react';
import { useI18n } from '../../context/I18nContext';

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}) {
  const sizes = {
    sm: 'px-3.5 py-2 text-xs rounded-xl',
    md: 'px-5 py-2.5 text-sm rounded-xl',
    lg: 'px-6 py-3.5 text-sm sm:text-base rounded-2xl',
  };

  const variants = {
    primary:
      'bg-limebolt-400 hover:bg-limebolt-300 text-zinc-950 font-semibold shadow-sm shadow-limebolt-400/20 disabled:opacity-45',
    secondary:
      'gs-glass hover:bg-zinc-900/10 dark:hover:bg-white/10 text-zinc-900 dark:text-zinc-100 font-semibold disabled:opacity-45',
    ghost:
      'bg-transparent hover:bg-zinc-900/5 dark:hover:bg-white/5 text-zinc-700 dark:text-zinc-300 font-medium disabled:opacity-45',
  };

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.98] ${sizes[size] || sizes.md} ${variants[variant] || variants.primary} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

const PILL_STYLES = {
  SAFE: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
  CAUTION: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
  AVOID: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/40',
  BANNED: 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/50',
  UNRECOGNIZED: 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300 border-zinc-500/30',
  ACCENT: 'bg-limebolt-400/15 text-limebolt-600 dark:text-limebolt-300 border-limebolt-400/35',
  NEUTRAL: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-300 border-zinc-500/20',
};

export function StatusPill({ status = 'NEUTRAL', children, className = '' }) {
  const key = String(status || 'NEUTRAL').toUpperCase();
  const style = PILL_STYLES[key] || PILL_STYLES.NEUTRAL;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold uppercase tracking-wide border ${style} ${className}`}
    >
      {children || key}
    </span>
  );
}

export const Badge = StatusPill;

export function GlassCard({ children, className = '', hover = false, ...props }) {
  return (
    <div
      className={`${hover ? 'gs-glass-card' : 'gs-glass'} rounded-2xl ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

export function SectionHeader({ eyebrow, title, subtitle, align = 'left', className = '' }) {
  const alignCls = align === 'center' ? 'text-center mx-auto max-w-2xl' : 'max-w-3xl';
  return (
    <div className={`space-y-3 ${alignCls} ${className}`}>
      {eyebrow && (
        <span className="inline-block text-[11px] font-mono font-semibold uppercase tracking-[0.18em] text-limebolt-600 dark:text-limebolt-400">
          {eyebrow}
        </span>
      )}
      <h2 className="text-2xl sm:text-4xl font-display font-bold text-zinc-950 dark:text-white leading-tight">
        {title}
      </h2>
      {subtitle && (
        <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
          {subtitle}
        </p>
      )}
    </div>
  );
}

export function StepCard({ num, icon: Icon, title, desc, children, className = '' }) {
  return (
    <GlassCard hover className={`p-5 sm:p-6 flex flex-col justify-between gap-4 ${className}`}>
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-lg bg-limebolt-400/15 text-limebolt-600 dark:text-limebolt-400 border border-limebolt-400/25">
            {num}
          </span>
          {Icon && (
            <div className="w-9 h-9 rounded-xl bg-zinc-900/5 dark:bg-white/5 flex items-center justify-center text-zinc-700 dark:text-zinc-200 border border-zinc-900/10 dark:border-white/10">
              <Icon className="w-4 h-4" />
            </div>
          )}
        </div>
        <h3 className="text-base sm:text-lg font-display font-bold text-zinc-950 dark:text-white">
          {title}
        </h3>
        <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
          {desc}
        </p>
      </div>
      {children && <div className="pt-1">{children}</div>}
    </GlassCard>
  );
}

export function FeatureCard({ eyebrow, title, desc, bullets = [], tagline, icon: Icon, className = '' }) {
  return (
    <GlassCard hover className={`p-6 sm:p-7 flex flex-col justify-between gap-5 ${className}`}>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.16em] text-limebolt-600 dark:text-limebolt-400">
            {eyebrow}
          </span>
          {Icon && (
            <div className="w-9 h-9 rounded-xl bg-limebolt-400/15 text-limebolt-600 dark:text-limebolt-400 flex items-center justify-center border border-limebolt-400/25 shrink-0">
              <Icon className="w-4 h-4" />
            </div>
          )}
        </div>
        <div className="space-y-2">
          <h3 className="text-xl font-display font-bold text-zinc-950 dark:text-white leading-snug">
            {title}
          </h3>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">{desc}</p>
        </div>
        {bullets.length > 0 && (
          <ul className="space-y-2.5 text-xs sm:text-sm text-zinc-700 dark:text-zinc-300">
            {bullets.map((b, i) => (
              <li key={i} className="flex items-start gap-2.5">
                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-limebolt-400 shrink-0" />
                <span>
                  <strong className="font-semibold text-zinc-950 dark:text-white">{b.lead}</strong>{' '}
                  {b.text}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {tagline && (
        <div className="pt-3 border-t border-zinc-900/10 dark:border-white/10 text-xs font-mono text-zinc-500 dark:text-zinc-400">
          {tagline}
        </div>
      )}
    </GlassCard>
  );
}

export function ScoreGauge({ score = null, blocked = false, size = 104, label = 'PURITY' }) {
  const numScore = typeof score === 'number' ? Math.max(0, Math.min(100, score)) : 0;
  const strokeWidth = size >= 96 ? 8 : 6;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const progressOffset = blocked || score == null
    ? circumference
    : circumference - (numScore / 100) * circumference;

  const strokeColor =
    blocked || score == null
      ? '#f59e0b'
      : numScore >= 75
      ? '#10b981'
      : numScore >= 50
      ? '#f59e0b'
      : '#ef4444';

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-zinc-200 dark:text-white/10"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={progressOffset}
          strokeLinecap="round"
          className="transition-all duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono font-bold text-zinc-950 dark:text-white leading-none" style={{ fontSize: size * 0.25 }}>
          {blocked || score == null ? 'N/A' : numScore}
        </span>
        <span className="font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mt-0.5" style={{ fontSize: Math.max(9, size * 0.1) }}>
          {blocked || score == null ? 'UNKNOWN' : label}
        </span>
      </div>
    </div>
  );
}

export function IngredientRow({ name, status = 'SAFE', reason, unrecognized = false, index, defaultExpanded = false }) {
  const [expanded, setExpanded] = useState(Boolean(defaultExpanded));
  const badgeKey = unrecognized ? 'UNRECOGNIZED' : String(status || 'SAFE').toUpperCase();

  useEffect(() => {
    setExpanded(Boolean(defaultExpanded));
  }, [defaultExpanded]);

  return (
    <div className="border-b last:border-b-0 border-zinc-900/10 dark:border-white/10 py-2.5 px-3">
      <button
        type="button"
        onClick={() => reason && setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {typeof index === 'number' && (
            <span className="font-mono text-[11px] text-zinc-500 w-5 shrink-0">
              {String(index + 1).padStart(2, '0')}
            </span>
          )}
          <span className="text-xs sm:text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
            {name || 'Unknown Ingredient'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <StatusPill status={badgeKey} />
          {reason && (
            <ChevronDown
              className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${expanded ? 'rotate-180' : ''}`}
            />
          )}
        </div>
      </button>
      {expanded && reason && (
        <p className="mt-1.5 pl-7 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
          {reason}
        </p>
      )}
    </div>
  );
}

export function PresetChip({ children, onClick, active = false, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-3.5 py-2 rounded-full text-xs font-medium border transition cursor-pointer ${
        active
          ? 'bg-limebolt-400 text-zinc-950 border-limebolt-400 font-semibold'
          : 'gs-glass text-zinc-700 dark:text-zinc-200 hover:border-limebolt-400/50'
      } ${className}`}
    >
      {children}
    </button>
  );
}

export function LanguageSwitcher({ className = '' }) {
  const { lang, setLang, languages } = useI18n();
  return (
    <div className={`relative inline-flex items-center ${className}`}>
      <Globe className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 absolute left-2.5 pointer-events-none" />
      <select
        aria-label="Select interface language"
        value={lang}
        onChange={(e) => setLang(e.target.value)}
        className="pl-7 pr-6 py-1.5 rounded-xl text-xs font-medium gs-glass text-zinc-800 dark:text-zinc-100 cursor-pointer outline-none"
      >
        {languages.map((l) => (
          <option key={l.code} value={l.code} className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white">
            {l.nativeName}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Modal({ isOpen, onClose, title, children, maxWidth = 'max-w-2xl' }) {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <GlassCard className={`w-full ${maxWidth} p-6 relative max-h-[90vh] overflow-y-auto`}>
        <div className="flex items-center justify-between mb-4">
          {title && <h3 className="text-lg font-display font-bold">{title}</h3>}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-zinc-500/15 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </GlassCard>
    </div>
  );
}

export function SkeletonCard({ rows = 3, className = '' }) {
  return (
    <GlassCard className={`p-5 space-y-3 animate-pulse ${className}`}>
      <div className="h-4 w-1/3 rounded bg-zinc-300 dark:bg-white/10" />
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-3 w-full rounded bg-zinc-200 dark:bg-white/5" />
      ))}
    </GlassCard>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, description, action }) {
  return (
    <GlassCard className="p-10 text-center max-w-md mx-auto space-y-4">
      <div className="w-12 h-12 mx-auto rounded-2xl bg-limebolt-400/15 text-limebolt-600 dark:text-limebolt-400 flex items-center justify-center border border-limebolt-400/25">
        <Icon className="w-6 h-6" />
      </div>
      <div className="space-y-1.5">
        <h3 className="text-lg font-display font-bold text-zinc-950 dark:text-white">{title}</h3>
        {description && <p className="text-sm text-zinc-600 dark:text-zinc-400">{description}</p>}
      </div>
      {action && <div className="pt-1">{action}</div>}
    </GlassCard>
  );
}

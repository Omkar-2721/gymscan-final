import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Camera,
  ShieldAlert,
  Sparkles,
  ArrowRight,
  Microscope,
  ShoppingBag,
  UserCheck,
  Check,
  Lock,
  Search,
  ChevronRight,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import WheyHeroStage from '../components/WheyHeroStage';
import {
  Button,
  GlassCard,
  StatusPill,
} from '../components/ui/Primitives';

const BENTO_THEMES = [
  {
    icon: Microscope,
    cardCls:
      'border-rose-500/30 bg-gradient-to-br from-rose-500/10 dark:from-rose-950/25 via-white/90 dark:via-zinc-900/60 to-white dark:to-black hover:border-rose-500/55',
    iconCls: 'bg-rose-500/15 text-rose-500 dark:text-rose-400 border-rose-500/30',
    eyebrowCls: 'text-rose-600 dark:text-rose-400',
    dotCls: 'bg-rose-500',
    badgeCls: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/25',
  },
  {
    icon: ShieldAlert,
    cardCls:
      'border-amber-500/30 bg-gradient-to-br from-amber-500/10 dark:from-amber-950/25 via-white/90 dark:via-zinc-900/60 to-white dark:to-black hover:border-amber-500/55',
    iconCls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
    eyebrowCls: 'text-amber-600 dark:text-amber-400',
    dotCls: 'bg-amber-500',
    badgeCls: 'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/25',
  },
  {
    icon: ShoppingBag,
    cardCls:
      'border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 dark:from-emerald-950/25 via-white/90 dark:via-zinc-900/60 to-white dark:to-black hover:border-emerald-500/55',
    iconCls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    eyebrowCls: 'text-emerald-600 dark:text-emerald-400',
    dotCls: 'bg-emerald-500',
    badgeCls: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/25',
  },
  {
    icon: UserCheck,
    cardCls:
      'border-sky-500/30 bg-gradient-to-br from-sky-500/10 dark:from-sky-950/25 via-white/90 dark:via-zinc-900/60 to-white dark:to-black hover:border-sky-500/55',
    iconCls: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
    eyebrowCls: 'text-sky-600 dark:text-sky-400',
    dotCls: 'bg-sky-500',
    badgeCls: 'text-sky-700 dark:text-sky-300 bg-sky-500/10 border-sky-500/25',
  },
];

export default function LandingPage() {
  const { t } = useI18n();
  const navigate = useNavigate();

  const handleShareDemo = () => {
    navigator.clipboard?.writeText(window.location.href).catch(() => {});
  };

  return (
    <div className="relative overflow-hidden">
      {/* 1. CENTERED HERO + WHEY PROTEIN JAR AR PHONE STAGE */}
      <section className="relative pt-14 pb-20 md:pt-24 md:pb-28 px-4 sm:px-6">
        {/* Atmospheric Radial Glows */}
        <div className="pointer-events-none absolute inset-0 -z-10 flex items-center justify-center">
          <div className="absolute top-12 h-[480px] w-[480px] rounded-full bg-emerald-600/20 blur-[150px]" />
          <div className="absolute top-28 left-1/4 h-[380px] w-[380px] rounded-full bg-indigo-600/15 blur-[140px]" />
        </div>

        <div className="max-w-7xl mx-auto text-center flex flex-col items-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 dark:bg-emerald-950/45 backdrop-blur-md px-4 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 mb-6 shadow-lg">
            <Sparkles className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
            <span>{t.hero.eyebrow}</span>
          </div>

          <h1 className="max-w-5xl text-4xl sm:text-6xl md:text-7xl lg:text-8xl font-display font-black tracking-tight leading-[1.06] text-zinc-950 dark:text-white">
            <span className="block">{t.hero.line1}</span>
            <span className="block bg-gradient-to-r from-emerald-400 via-teal-300 to-lime-400 bg-clip-text text-transparent">
              {t.hero.line2}
            </span>
            <span className="block">{t.hero.line3}</span>
          </h1>

          <p className="mt-6 max-w-2xl text-base md:text-lg text-zinc-600 dark:text-zinc-300 leading-relaxed">
            {t.hero.subtitle}
          </p>

          {/* 4 Trust Badges Row */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-2.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            {[
              { icon: Check, text: t.hero.trust1 },
              { icon: Microscope, text: t.hero.trust2 },
              { icon: Lock, text: t.hero.trust3 },
              { icon: ShoppingBag, text: t.hero.trust4 },
            ].map((tb, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-3.5 py-1.5"
              >
                <tb.icon className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400 shrink-0" />
                <span>{tb.text}</span>
              </span>
            ))}
          </div>

          {/* Primary + Secondary CTAs */}
          <div className="mt-10 flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => navigate('/scan')}
              className="group w-full sm:w-auto inline-flex items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 text-zinc-950 px-8 py-4 font-black text-base sm:text-lg hover:scale-[1.03] transition-all duration-300 shadow-[0_0_40px_rgba(16,185,129,0.35)] cursor-pointer"
            >
              <Camera className="w-5 h-5 text-zinc-950 transition-transform group-hover:rotate-6" />
              <span>{t.hero.ctaPrimary}</span>
              <ArrowRight className="w-5 h-5 text-zinc-950 transition-transform group-hover:translate-x-1" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/guardian')}
              className="group w-full sm:w-auto inline-flex items-center justify-center gap-3 rounded-2xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 px-7 py-4 font-bold text-base sm:text-lg hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-all duration-300 shadow-lg cursor-pointer"
            >
              <Sparkles className="w-5 h-5" />
              <span>{t.hero.ctaSecondary}</span>
            </button>
          </div>

          {/* Studio Whey Protein Jar AR Phone Showcase + 4 Synced Steps */}
          <div className="mt-16 w-full">
            <WheyHeroStage onShareClick={handleShareDemo} />
          </div>
        </div>
      </section>

      {/* 2. WHY GYMSCAN (4 Color-Tinted Bento Cards) */}
      <section className="py-20 sm:py-24 border-t border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-gradient-to-b dark:from-zinc-950 dark:via-black dark:to-zinc-950 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-3xl mx-auto mb-14">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-bold text-emerald-600 dark:text-emerald-400 mb-4 uppercase tracking-widest">
              {t.whyGymScan.eyebrow}
            </div>
            <h2 className="text-3xl md:text-5xl font-display font-black tracking-tight text-zinc-950 dark:text-white mb-4">
              {t.whyGymScan.title}
            </h2>
            <p className="text-zinc-600 dark:text-zinc-400 text-base md:text-lg">
              {t.whyGymScan.subtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {t.whyGymScan.cards.map((card, idx) => {
              const theme = BENTO_THEMES[idx % BENTO_THEMES.length];
              const IconComp = theme.icon;
              return (
                <div
                  key={idx}
                  className={`rounded-3xl border p-7 sm:p-8 relative overflow-hidden transition-all shadow-xl flex flex-col justify-between gap-6 ${theme.cardCls}`}
                >
                  <div className="space-y-4">
                    <div className="flex items-center gap-3.5">
                      <span
                        className={`flex h-12 w-12 items-center justify-center rounded-2xl border shrink-0 ${theme.iconCls}`}
                      >
                        <IconComp className="w-6 h-6" />
                      </span>
                      <div>
                        <span className={`text-[10px] font-black uppercase tracking-widest ${theme.eyebrowCls}`}>
                          {card.eyebrow}
                        </span>
                        <h3 className="text-xl font-display font-black text-zinc-950 dark:text-white leading-snug">
                          {card.title}
                        </h3>
                      </div>
                    </div>

                    <p className="text-zinc-700 dark:text-zinc-300 text-sm leading-relaxed">
                      {card.desc}
                    </p>

                    <ul className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400 font-mono">
                      {card.bullets.map((b, bi) => (
                        <li key={bi} className="flex items-start gap-2">
                          <span className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${theme.dotCls}`} />
                          <span>
                            <strong className="text-zinc-950 dark:text-zinc-100">{b.lead}</strong> {b.text}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <div
                      className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl border ${theme.badgeCls}`}
                    >
                      <span>{card.tagline}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. GYMGUARD ASSISTANT SECTION */}
      <section className="py-20 sm:py-24 px-4 sm:px-6 border-t border-zinc-200 dark:border-white/10">
        <div className="max-w-7xl mx-auto">
          <div className="rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white/85 dark:bg-zinc-950/75 p-6 sm:p-10 space-y-8 shadow-2xl">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="space-y-2.5 max-w-2xl">
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t.guardianSection.eyebrow}</span>
                </div>
                <h2 className="text-2xl sm:text-4xl font-display font-black text-zinc-950 dark:text-white">
                  {t.guardianSection.title}
                </h2>
                <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400">
                  {t.guardianSection.subtitle}
                </p>
              </div>

              <button
                type="button"
                onClick={() => navigate('/guardian')}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 text-zinc-950 px-6 py-3.5 font-black text-sm hover:opacity-95 transition shrink-0 cursor-pointer shadow-lg"
              >
                <Sparkles className="w-4 h-4" />
                <span>{t.hero.ctaSecondary}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {t.guardianSection.stages.map((st, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-5 space-y-2"
                >
                  <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-bold uppercase tracking-wider">
                    Stage {st.num}
                  </span>
                  <h4 className="font-display font-bold text-zinc-950 dark:text-white text-sm">
                    {st.title}
                  </h4>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">{st.desc}</p>
                </div>
              ))}
            </div>

            <div className="border-t border-zinc-200 dark:border-zinc-800/80 pt-6 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                {t.guardianSection.presetsLabel}
              </p>
              <div className="flex flex-wrap gap-2.5">
                {t.guardianSection.presets.map((goal, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => navigate(`/guardian?goal=${encodeURIComponent(goal)}`)}
                    className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900/70 hover:bg-zinc-200 dark:hover:bg-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white transition cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span>&quot;{goal}&quot;</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. TRANSPARENT LABEL INTELLIGENCE */}
      <section className="py-16 sm:py-20 px-4 sm:px-6 border-t border-zinc-200 dark:border-white/10">
        <div className="max-w-7xl mx-auto space-y-8">
          <div className="text-center max-w-3xl mx-auto space-y-3">
            <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
              {t.transparency.eyebrow}
            </span>
            <h2 className="text-3xl md:text-4xl font-display font-black text-zinc-950 dark:text-white">
              {t.transparency.title}
            </h2>
            <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400">
              {t.transparency.subtitle}
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              {t.transparency.tags.map((tag, idx) => (
                <StatusPill key={idx} status="ACCENT">
                  {tag}
                </StatusPill>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {t.transparency.steps.map((st, idx) => (
              <GlassCard key={idx} className="p-6 flex flex-col justify-between gap-5">
                <div className="space-y-3">
                  <span className="font-mono text-xs font-bold text-emerald-500">
                    {st.num}
                  </span>
                  <h3 className="text-lg font-display font-bold text-zinc-950 dark:text-white">
                    {st.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {st.desc}
                  </p>
                </div>
                <p className="pt-3 border-t border-zinc-900/10 dark:border-white/10 text-[11px] text-zinc-500 dark:text-zinc-400">
                  {st.disclaimer}
                </p>
              </GlassCard>
            ))}
          </div>
        </div>
      </section>

      {/* 5. FINAL CTA BAND */}
      <section className="py-16 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto">
          <GlassCard className="p-8 sm:p-12 text-center space-y-6 border border-emerald-500/30">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.18em] text-emerald-600 dark:text-emerald-400">
              {t.finalCta.eyebrow}
            </span>
            <h2 className="text-2xl sm:text-4xl font-display font-black text-zinc-950 dark:text-white max-w-2xl mx-auto">
              {t.finalCta.title}
            </h2>
            <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 max-w-xl mx-auto">
              {t.finalCta.subtitle}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Button size="lg" onClick={() => navigate('/scan')}>
                <Camera className="w-4 h-4" />
                <span>{t.finalCta.primaryBtn}</span>
              </Button>
              <Button size="lg" variant="secondary" onClick={() => navigate('/compare')}>
                <span>{t.finalCta.secondaryBtn}</span>
              </Button>
            </div>
          </GlassCard>
        </div>
      </section>
    </div>
  );
}

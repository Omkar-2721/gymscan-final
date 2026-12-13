import React, { useState, useEffect } from 'react';
import { Check, Share2 } from 'lucide-react';
import { useI18n } from '../context/I18nContext';

const DETECTED_INGREDIENTS = [
  { text: 'Whey Protein Concentrate,', highlight: 'g' },
  { text: 'Natural Cocoa Powder,', highlight: 'g' },
  { text: 'L-Glycine, Taurine,', highlight: 'r' },
  { text: 'Maltodextrin,', highlight: 'r' },
  { text: 'Acesulfame Potassium,', highlight: 'y' },
  { text: 'Soy Lecithin (E322).', highlight: 'y' },
];

const AR_BOXES = [
  { name: 'Whey Concentrate', badge: 'SAFE', tone: 'g' },
  { name: 'L-Glycine (Amino Spike)', badge: 'AVOID', tone: 'r' },
  { name: 'Maltodextrin Filler', badge: 'AVOID', tone: 'r' },
  { name: 'Acesulfame Potassium', badge: 'CAUTION', tone: 'y' },
  { name: 'Soy Lecithin (E322)', badge: 'CAUTION', tone: 'y' },
];

const STATUS_LABELS = [
  '● SCANNING SUPPLEMENT LABEL...',
  '● ANALYZING INGREDIENTS & SPIKES...',
  '● PURITY SCORE COMPUTED',
  '● ANALYSIS COMPLETE',
];

export default function WheyHeroStage({ onShareClick }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState(0); // 0..3 corresponding to Steps 01..04
  const [autoCycle, setAutoCycle] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!autoCycle) return;
    const timer = setInterval(() => {
      setPhase((p) => (p + 1) % 4);
    }, 3200);
    return () => clearInterval(timer);
  }, [autoCycle]);

  const selectStep = (idx) => {
    setAutoCycle(false);
    setPhase(idx);
  };

  const handleShare = () => {
    setCopied(true);
    onShareClick?.();
    setTimeout(() => setCopied(false), 2000);
  };

  const showRawIng = phase === 0;
  const showArBoxes = phase >= 1;
  const showScoreCard = phase >= 2;
  const showShareBtn = phase >= 2;

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col lg:flex-row items-center justify-center gap-10 lg:gap-14 text-left">
      {/* Left: Obsidian Smartphone Framing Studio Whey Protein Jar */}
      <div className="relative shrink-0 flex items-center justify-center">
        {/* Ambient Studio Glow behind Phone */}
        <div
          className="absolute w-80 h-[500px] rounded-full blur-[54px] pointer-events-none"
          style={{
            background:
              'radial-gradient(circle, rgba(16, 185, 129, 0.28) 0%, rgba(6, 182, 212, 0.12) 48%, transparent 72%)',
          }}
        />

        <div className="gs-phone-shell z-10">
          {/* Dynamic Island */}
          <div className="absolute top-3.5 left-1/2 -translate-x-1/2 w-24 h-6 rounded-full bg-black border border-white/15 z-30 flex items-center justify-between px-2.5">
            <div className="w-2.5 h-2.5 rounded-full bg-slate-900 border border-slate-700 relative">
              <span className="absolute inset-0.5 rounded-full bg-sky-500/70" />
            </div>
            <span className="gs-phone-sensor" />
          </div>

          {/* Camera Feed: Moody Dark Studio Whey Jar Background */}
          <div className="absolute inset-0 bg-[#04070a] flex items-center justify-center overflow-hidden">
            <div
              className="absolute inset-0 bg-center bg-cover opacity-90 transition-transform duration-700"
              style={{
                backgroundImage: "url('/hero-whey-jar.jpg')",
                filter: 'contrast(1.12) brightness(0.92)',
                transform: phase === 0 ? 'scale(1.03)' : 'scale(1)',
              }}
            />
            {/* Subtle dark vignette for crisp AR legibility */}
            <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/15 to-black/85 pointer-events-none" />

            {/* Step 1: Frosted Raw Ingredients Detected Overlay */}
            <div
              className={`relative z-10 w-[224px] -mt-10 rounded-2xl border border-emerald-500/30 bg-[#060c08]/75 backdrop-blur-md px-3.5 py-3 flex flex-col items-center gap-1 transition-all duration-500 ${
                showRawIng ? 'opacity-100 scale-100' : 'opacity-0 scale-95 pointer-events-none'
              }`}
            >
              <span className="text-[8px] font-mono font-extrabold tracking-[0.22em] text-emerald-400 mb-0.5">
                {t.hero?.demoDetectedTitle || 'DETECTED INGREDIENTS'}
              </span>
              {DETECTED_INGREDIENTS.map((row, idx) => (
                <span
                  key={idx}
                  className={`text-[10px] font-mono font-semibold text-center leading-snug ${
                    row.highlight === 'r'
                      ? 'text-red-400 font-bold'
                      : row.highlight === 'y'
                      ? 'text-amber-300 font-bold'
                      : 'text-emerald-300 font-bold'
                  }`}
                >
                  {row.text}
                </span>
              ))}
            </div>
          </div>

          {/* HUD Overlay Layer */}
          <div className="absolute inset-0 pointer-events-none z-20">
            {/* Scanning Laser Line */}
            <div
              className={`absolute left-4 right-4 h-[2.5px] bg-emerald-400 shadow-[0_0_16px_#10B981,0_0_30px_rgba(16,185,129,0.75)] transition-opacity duration-300 ${
                phase === 0 ? 'animate-laser-sweep opacity-100' : 'opacity-20 top-[48%]'
              }`}
            />

            {/* Reticle Top Status Bar */}
            <div className="absolute top-12 left-5 right-5 flex items-center justify-between">
              <span className="font-mono font-black text-lg text-emerald-400 leading-none">┌</span>
              <span className="font-mono text-[9.5px] font-extrabold tracking-[0.16em] text-emerald-400 drop-shadow-[0_0_10px_rgba(16,185,129,0.65)]">
                {STATUS_LABELS[phase]}
              </span>
              <span className="font-mono font-black text-lg text-emerald-400 leading-none">┐</span>
            </div>

            {/* Steps 2-4: Staggered AR Ingredient Classification Pills */}
            <div className="absolute top-[106px] left-4 right-4 space-y-2">
              {AR_BOXES.map((box, idx) => {
                const palette =
                  box.tone === 'r'
                    ? 'bg-[#370e0e]/75 border-red-500/85 text-red-300'
                    : box.tone === 'y'
                    ? 'bg-[#322008]/75 border-amber-500/85 text-amber-300'
                    : 'bg-[#082618]/75 border-teal-400/85 text-teal-300';
                const badgeCls =
                  box.tone === 'r'
                    ? 'bg-red-500 text-white'
                    : box.tone === 'y'
                    ? 'bg-amber-400 text-black'
                    : 'bg-teal-400 text-black';

                return (
                  <div
                    key={box.name}
                    style={{ transitionDelay: showArBoxes ? `${idx * 75}ms` : '0ms' }}
                    className={`px-3 py-2 rounded-[9px] border backdrop-blur-md shadow-[0_4px_18px_rgba(0,0,0,0.6)] flex items-center justify-between transition-all duration-300 ${palette} ${
                      showArBoxes ? 'opacity-100 translate-x-0 scale-100' : 'opacity-0 -translate-x-3 scale-95'
                    }`}
                  >
                    <span className="font-mono text-[10.5px] font-bold truncate">{box.name}</span>
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[9px] font-black tracking-wider shrink-0 ${badgeCls}`}
                    >
                      {box.badge}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Purity Score Bar Card */}
            <div
              className={`absolute bottom-[62px] left-4 right-4 rounded-2xl bg-[#060a08]/95 border border-teal-400/30 p-3.5 backdrop-blur-lg shadow-2xl transition-all duration-500 ${
                showScoreCard ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="font-mono text-[9.5px] font-extrabold tracking-[0.2em] text-teal-300">
                  {t.hero?.demoPurityLabel || 'PURITY SCORE'}
                </span>
                <span className="font-mono text-2xl font-black text-red-500 leading-none">38</span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-red-500 shadow-[0_0_12px_rgba(239,68,68,0.85)] transition-all duration-1000"
                  style={{ width: showScoreCard ? '38%' : '0%' }}
                />
              </div>
            </div>

            {/* Bottom Share Pill Button */}
            <button
              type="button"
              onClick={handleShare}
              className={`pointer-events-auto absolute bottom-3.5 left-4 right-4 rounded-xl bg-[#061810]/95 border border-teal-400/45 py-2.5 px-3 font-mono text-[11px] font-extrabold tracking-wide text-teal-300 hover:bg-teal-400/20 hover:text-white flex items-center justify-center gap-2 transition-all duration-400 cursor-pointer ${
                showShareBtn ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
              }`}
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <span className="inline-flex items-end gap-0.5 h-3.5" aria-hidden="true">
                  <span className="w-1 h-2 bg-blue-500 rounded-sm" />
                  <span className="w-1 h-3 bg-emerald-500 rounded-sm" />
                  <span className="w-1 h-3.5 bg-red-500 rounded-sm" />
                </span>
              )}
              <span>{copied ? 'Breakdown Link Copied' : t.hero?.demoShare || 'Share Purity Breakdown'}</span>
              <Share2 className="w-3 h-3 opacity-80" />
            </button>
          </div>
        </div>
      </div>

      {/* Right: 4 Numbered Choreographed Steps (Click any step to preview) */}
      <div className="flex-1 min-w-[270px] max-w-lg space-y-4">
        {(t.howItWorks?.steps || []).map((st, idx) => {
          const active = phase === idx;
          return (
            <button
              key={st.num || idx}
              type="button"
              onClick={() => selectStep(idx)}
              className={`w-full text-left flex items-start gap-4 p-4 rounded-2xl border transition-all duration-300 cursor-pointer ${
                active
                  ? 'opacity-100 bg-emerald-500/[0.07] border-emerald-500/40 shadow-[0_10px_30px_-10px_rgba(16,185,129,0.22)] scale-[1.01]'
                  : 'opacity-75 hover:opacity-100 bg-transparent border-zinc-200/70 dark:border-white/5 hover:border-emerald-500/25'
              }`}
            >
              <span
                className={`w-8 h-8 rounded-full border-[1.5px] flex items-center justify-center font-mono text-xs font-extrabold shrink-0 mt-0.5 transition-all ${
                  active
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-400 shadow-[0_0_14px_rgba(16,185,129,0.55)]'
                    : 'border-emerald-500/60 text-emerald-500'
                }`}
              >
                {st.num}
              </span>
              <div className="space-y-1.5 flex-1">
                <h3 className="text-base font-display font-bold text-zinc-950 dark:text-white leading-snug">
                  {st.title}
                </h3>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {st.desc}
                </p>
                {idx === 1 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <span className="px-2 py-0.5 rounded border border-red-500/60 bg-red-500/15 text-red-500 font-mono text-[10px] font-black">
                      AVOID
                    </span>
                    <span className="px-2 py-0.5 rounded border border-amber-500/60 bg-amber-500/15 text-amber-500 font-mono text-[10px] font-black">
                      CAUTION
                    </span>
                    <span className="px-2 py-0.5 rounded border border-emerald-500/60 bg-emerald-500/15 text-emerald-500 font-mono text-[10px] font-black">
                      SAFE
                    </span>
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

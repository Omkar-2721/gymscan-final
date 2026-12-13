import React, { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Camera } from 'lucide-react';
import metricsData from '../../ml-service/artifacts/metrics.json';
import { Button, GlassCard, StatusPill } from '../components/ui/Primitives';

const SLIDES = [
  {
    num: '01 / 10',
    eyebrow: 'FINAL YEAR PROJECT SHOWCASE',
    title: 'GymScan — Evidence-First Supplement Label Intelligence',
    body: 'An end-to-end multi-modal auditing platform helping athletes and gym-goers detect amino spiking, WADA-prohibited stimulants, hidden proprietary blends, and misleading nutrition marketing.',
    highlights: [
      'Multi-angle label capture (up to 4 photos), live camera voting & barcode lookup',
      'Gemini Vision primary extraction with offline multi-variant Tesseract.js OCR fallback',
      'Deterministic safety engine + calibrated scikit-learn ML models',
    ],
  },
  {
    num: '02 / 10',
    eyebrow: 'PROBLEM STATEMENT',
    title: 'Why printed supplement labels fail ordinary consumers',
    body: 'Sports supplements suffer from complex technical jargon, hidden nitrogen fillers, proprietary blend obscuring, and contaminated pre-workouts.',
    highlights: [
      'Amino Spiking: Adding cheap glycine/taurine to inflate crude Kjeldahl protein numbers',
      'Prohibited Adulterants: DMAA, DMHA, and SARMs masked under synonym names or typos',
      'Claim Mismatches: Front claims ("Sugar Free", "100% Isolate") contradicting back-panel ingredients',
    ],
  },
  {
    num: '03 / 10',
    eyebrow: 'SOLUTION OVERVIEW',
    title: 'Separating visual reading from deterministic safety decisions',
    body: 'Vision models and OCR are strictly constrained to reading text accurately; zero safety judgments or score overrides are delegated to generative text.',
    highlights: [
      'Every missing value outputs "Unknown" rather than fabricated estimates',
      'Normalized against 300+ supplement ingredients, E-numbers, and WADA synonyms',
      'Conservative hard rules enforce <=20 score caps on prohibited compounds',
    ],
  },
  {
    num: '04 / 10',
    eyebrow: 'PIPELINE ARCHITECTURE',
    title: '6-Stage Label Audit Workflow',
    body: 'Capturing -> Reading (Gemini Vision + Zod Schema / Tesseract Fallback) -> Dictionary Normalization -> Deterministic Rules & ML Scoring -> Result + Smart Swaps -> Cache & Telemetry.',
    diagram:
      'Capture (1–4 Photos / Cam / Barcode) -> Extract (Gemini JSON / Tesseract) -> Normalize (300+ Dict) -> Analyze (WADA + Combos + ML) -> Score (0–100 + Swaps)',
  },
  {
    num: '05 / 10',
    eyebrow: 'AI & ML MODELS (OBSERVED ARTIFACTS)',
    title: 'Trained scikit-learn models in /ml-service',
    body: 'Metrics read directly from ml-service/artifacts/metrics.json produced by ml-service/train.py:',
    metrics: [
      {
        name: `Ingredient Classifier (${metricsData.ingredient_classifier.selected_model})`,
        detail: `${metricsData.ingredient_classifier.dataset_rows} labeled rows • Holdout Accuracy ${(metricsData.ingredient_classifier.holdout_metrics.accuracy * 100).toFixed(2)}% • Macro F1 ${metricsData.ingredient_classifier.holdout_metrics.f1_macro}`,
      },
      {
        name: `Amino-Spiking Detector (${metricsData.spiking_detector.model})`,
        detail: `${metricsData.spiking_detector.dataset_rows} rows • Accuracy ${(metricsData.spiking_detector.accuracy * 100).toFixed(1)}% • ROC-AUC ${metricsData.spiking_detector.roc_auc}`,
      },
      {
        name: `Purity Score Regressor (${metricsData.purity_scorer.selected_model})`,
        detail: `${metricsData.purity_scorer.dataset_rows} rows • Test MAE ${metricsData.purity_scorer.comparison.RandomForestRegressor.test_mae} • RMSE ${metricsData.purity_scorer.comparison.RandomForestRegressor.test_rmse} • R² ${metricsData.purity_scorer.comparison.RandomForestRegressor.test_r2}`,
      },
    ],
  },
  {
    num: '06 / 10',
    eyebrow: 'PLATFORM FEATURES',
    title: 'Full suite adapted for fitness nutrition safety',
    body: 'Built cleanly across dedicated workspace routes with responsive light/dark themes and multi-language i18n.',
    highlights: [
      'Side-by-side 2–3 product Compare mode with cost per gram of protein',
      'GymGuard goal-first vetting assistant with 4 deterministic verification stages',
      'Razorpay Test Mode billing with HMAC-SHA256 Express verification & PDF audit reports',
    ],
  },
  {
    num: '07 / 10',
    eyebrow: 'TECHNOLOGY STACK',
    title: 'Modern full-stack architecture',
    body: 'Modular frontend, Node API gateway, and Python ML microservice.',
    highlights: [
      'Frontend: React 18 (JSX), Vite, Tailwind CSS 3, React Router, Tesseract.js v7, @zxing/browser',
      'Backend API: Node.js, Express, @google/genai + Zod schema validation, Razorpay Crypto HMAC',
      'ML Microservice: Python FastAPI, Uvicorn, scikit-learn, pandas, RapidFuzz',
    ],
  },
  {
    num: '08 / 10',
    eyebrow: 'RESULTS & TEST EVIDENCE',
    title: 'Automated test suites verify calibration and gating',
    body: 'Executed via npm run test:scan (10 PNG + JSON image tests) and npm run test:scoring (8 calibration profiles).',
    highlights: [
      'test:scan numeric score range: 8..90 across isolates, blends, gainers, spiked & banned labels (82-pt spread)',
      'Blurry unreadable label & non-label scenery images cleanly blocked as N/A without false numbers',
      'test:scoring verified DMAA & SARM (0starine / LGD-4033) caps <=20 offline and online',
    ],
  },
  {
    num: '09 / 10',
    eyebrow: 'FACTUAL COMPARISON',
    title: 'How GymScan differs from generic barcode food scanners',
    body: 'Factual capability differences observed in label-scanning tools:',
    highlights: [
      'Handles uncatalogued gym tubs directly via cropped OCR & multi-photo extraction',
      'Includes supplement-specific checks for glycine/taurine spiking and WADA stimulants',
      'Separates front marketing claims from printed ingredient evidence cleanly',
    ],
  },
  {
    num: '10 / 10',
    eyebrow: 'TEAM & FUTURE SCOPE',
    title: 'Project Team & Planned Extensions',
    body: 'Replace the placeholders below with your team and institution details prior to your final presentation:',
    highlights: [
      'Team Members: [Member 1 Name — Roll No] • [Member 2 Name — Roll No] • [Member 3 Name — Roll No]',
      'Project Guide & Institution: [Prof. Guide Name] — [Department & College Name]',
      'Future Scope: Batch lab Certificate-of-Analysis (COA) QR verification & mobile native camera SDK',
    ],
  },
];

export default function AboutShowcasePage() {
  const [currentIdx, setCurrentIdx] = useState(0);
  const containerRef = useRef(null);
  const navigate = useNavigate();

  const jumpTo = (idx) => {
    const clamped = Math.max(0, Math.min(SLIDES.length - 1, idx));
    setCurrentIdx(clamped);
    const child = containerRef.current?.children?.[clamped];
    child?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-4">
      <div className="flex items-center justify-between">
        <StatusPill status="ACCENT">{SLIDES[currentIdx].num}</StatusPill>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" disabled={currentIdx === 0} onClick={() => jumpTo(currentIdx - 1)}>
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <Button size="sm" variant="secondary" disabled={currentIdx === SLIDES.length - 1} onClick={() => jumpTo(currentIdx + 1)}>
            <ChevronRight className="w-4 h-4" />
          </Button>
          <Button size="sm" onClick={() => navigate('/scan')}>
            <Camera className="w-3.5 h-3.5" />
            <span>Live Demo</span>
          </Button>
        </div>
      </div>

      <div
        ref={containerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const idx = Math.round(el.scrollTop / Math.max(1, el.clientHeight));
          if (idx !== currentIdx && idx >= 0 && idx < SLIDES.length) setCurrentIdx(idx);
        }}
        className="h-[76vh] overflow-y-auto snap-y snap-mandatory space-y-6 pr-1"
      >
        {SLIDES.map((s) => (
          <GlassCard
            key={s.num}
            className="snap-start min-h-[72vh] p-6 sm:p-10 flex flex-col justify-between gap-6 border border-limebolt-400/20"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs uppercase tracking-[0.18em] text-limebolt-600 dark:text-limebolt-400 font-semibold">
                  {s.eyebrow}
                </span>
                <span className="font-mono text-xs text-zinc-500">{s.num}</span>
              </div>
              <h2 className="text-2xl sm:text-4xl font-display font-bold text-zinc-950 dark:text-white leading-tight">
                {s.title}
              </h2>
              <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-3xl">
                {s.body}
              </p>

              {s.diagram && (
                <div className="p-4 rounded-xl bg-zinc-900/5 dark:bg-black/50 border border-limebolt-400/30 font-mono text-xs text-limebolt-600 dark:text-limebolt-300">
                  {s.diagram}
                </div>
              )}

              {s.metrics && (
                <div className="grid grid-cols-1 gap-3 pt-2">
                  {s.metrics.map((m, i) => (
                    <div key={i} className="p-4 rounded-xl bg-zinc-900/5 dark:bg-white/5 border border-white/10">
                      <p className="text-sm font-display font-bold text-zinc-950 dark:text-white">{m.name}</p>
                      <p className="text-xs font-mono text-limebolt-600 dark:text-limebolt-400 mt-1">{m.detail}</p>
                    </div>
                  ))}
                </div>
              )}

              {s.highlights && (
                <ul className="space-y-3 pt-2 text-sm text-zinc-700 dark:text-zinc-200">
                  {s.highlights.map((h, i) => (
                    <li key={i} className="flex items-start gap-3">
                      <span className="mt-2 w-2 h-2 rounded-full bg-limebolt-400 shrink-0" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="pt-4 border-t border-zinc-900/10 dark:border-white/10 text-[11px] font-mono text-zinc-500">
              GymScan Final Year Project • Scroll or use arrow controls to advance slides
            </div>
          </GlassCard>
        ))}
      </div>
    </div>
  );
}

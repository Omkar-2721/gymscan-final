import React from 'react';
import { Check, Loader2, ShieldCheck, X } from 'lucide-react';
import { Button } from '../../components/ui/Primitives';

const FULLSCREEN_STAGES = [
  { id: 'Reading', label: 'Reading your label...', pct: 30 },
  { id: 'Matching', label: 'Checking ingredients...', pct: 68 },
  { id: 'Scoring', label: 'Calculating score...', pct: 95 },
];

function resolveStageIdx(pipelineStage) {
  switch (pipelineStage) {
    case 'Capturing':
    case 'Reading':
      return 0;
    case 'Matching':
    case 'Analyzing':
      return 1;
    case 'Scoring':
      return 2;
    default:
      return 0;
  }
}

export default function ScanProgressOverlay({
  open = false,
  pipelineStage = 'Reading',
  statusMessage = 'Reading your label...',
  onCancel,
}) {
  if (!open) return null;

  const activeIdx = resolveStageIdx(pipelineStage);
  const progressPct = FULLSCREEN_STAGES[activeIdx]?.pct ?? 30;
  const activeHeadline = FULLSCREEN_STAGES[activeIdx]?.label || 'Reading your label...';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Analyzing supplement label"
      className="fixed inset-0 z-50 bg-zinc-950/92 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-3xl border border-emerald-500/35 bg-zinc-900/95 p-6 sm:p-8 shadow-2xl space-y-6 text-white">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center">
              <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" />
            </div>
            <div>
              <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-emerald-400">
                GYMSCAN
              </span>
              <h2 className="text-lg font-display font-bold text-white leading-tight">
                {activeHeadline}
              </h2>
            </div>
          </div>

          <span className="font-mono text-sm font-bold text-emerald-400">{progressPct}%</span>
        </div>

        {/* Animated Progress Track */}
        <div className="h-2.5 rounded-full bg-zinc-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-teal-400 to-lime-400 transition-all duration-500 ease-out shadow-[0_0_14px_rgba(16,185,129,0.75)]"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Friendly 3-Step List */}
        <div className="space-y-2.5">
          {FULLSCREEN_STAGES.map((st, idx) => {
            const isDone = idx < activeIdx;
            const isActive = idx === activeIdx;
            return (
              <div
                key={st.id}
                className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                  isActive
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-white font-semibold'
                    : isDone
                    ? 'border-emerald-500/20 bg-emerald-500/5 text-emerald-300'
                    : 'border-white/5 bg-black/20 text-zinc-500'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {isDone ? (
                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : isActive ? (
                    <Loader2 className="w-4 h-4 text-emerald-400 animate-spin shrink-0" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-zinc-600 shrink-0" />
                  )}
                  <span>{st.label}</span>
                </div>
                <span className="font-mono text-[10px] uppercase">
                  {isDone ? 'Done' : isActive ? 'Running' : 'Pending'}
                </span>
              </div>
            );
          })}
        </div>

        <p aria-live="polite" className="text-xs text-zinc-400 text-center">
          {statusMessage || activeHeadline}
        </p>

        <Button
          type="button"
          variant="secondary"
          onClick={onCancel}
          className="w-full"
        >
          <X className="w-4 h-4" />
          <span>Cancel</span>
        </Button>
      </div>
    </div>
  );
}

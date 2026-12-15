import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, ShieldCheck, X, Clock } from 'lucide-react';
import { Button } from '../../components/ui/Primitives';

const FULLSCREEN_STAGES = [
  { id: 'Capturing', label: 'Uploading', pct: 18 },
  { id: 'Reading', label: 'Reading label', pct: 44 },
  { id: 'Matching', label: 'Matching ingredients', pct: 68 },
  { id: 'Analyzing', label: 'Checking safety rules', pct: 84 },
  { id: 'Scoring', label: 'Calculating score', pct: 96 },
];

const SLOW_STAGE_THRESHOLD_MS = 4500;

function resolveStageIdx(pipelineStage) {
  switch (pipelineStage) {
    case 'Capturing':
    case 'Uploading':
      return 0;
    case 'Reading':
      return 1;
    case 'Matching':
      return 2;
    case 'Analyzing':
      return 3;
    case 'Scoring':
      return 4;
    default:
      return 1;
  }
}

export default function ScanProgressOverlay({
  open = false,
  pipelineStage = 'Reading',
  statusMessage = 'Reading label...',
  onCancel,
}) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [stageElapsedMs, setStageElapsedMs] = useState(0);
  const startRef = useRef(0);
  const stageStartRef = useRef(0);

  const activeIdx = resolveStageIdx(pipelineStage);
  const activeStage = FULLSCREEN_STAGES[activeIdx] || FULLSCREEN_STAGES[1];
  const progressPct = activeStage.pct;
  const activeHeadline = activeStage.label;

  useEffect(() => {
    if (!open) {
      setElapsedMs(0);
      setStageElapsedMs(0);
      return;
    }
    const now = Date.now();
    startRef.current = now;
    stageStartRef.current = now;
    setElapsedMs(0);
    setStageElapsedMs(0);

    const timer = setInterval(() => {
      const t = Date.now();
      setElapsedMs(t - startRef.current);
      setStageElapsedMs(t - stageStartRef.current);
    }, 100);
    return () => clearInterval(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    stageStartRef.current = Date.now();
    setStageElapsedMs(0);
  }, [open, activeIdx]);

  if (!open) return null;

  const elapsedSec = (elapsedMs / 1000).toFixed(1);
  const slowStage = stageElapsedMs > SLOW_STAGE_THRESHOLD_MS;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Analyzing supplement label"
      className="fixed inset-0 z-50 bg-zinc-950/92 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-3xl border border-emerald-500/35 bg-zinc-900/95 p-6 sm:p-8 shadow-2xl space-y-5 text-white">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center">
              <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" />
            </div>
            <div>
              <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-emerald-400">
                GYMSCAN LIVE ENGINE
              </span>
              <h2 className="text-lg font-display font-bold text-white leading-tight">
                {activeHeadline}
              </h2>
            </div>
          </div>

          <div className="text-right">
            <span className="block font-mono text-sm font-bold text-emerald-400">{progressPct}%</span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400">
              <Clock className="w-3 h-3" />
              {elapsedSec}s
            </span>
          </div>
        </div>

        {/* Animated Progress Track */}
        <div className="h-2.5 rounded-full bg-zinc-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-teal-400 to-lime-400 transition-all duration-500 ease-out shadow-[0_0_14px_rgba(16,185,129,0.75)]"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* 5 Real-Time Stages */}
        <div className="space-y-2">
          {FULLSCREEN_STAGES.map((st, idx) => {
            const isDone = idx < activeIdx;
            const isActive = idx === activeIdx;
            return (
              <div
                key={st.id}
                className={`px-3.5 py-2 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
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

        <div aria-live="polite" className="text-center space-y-1">
          <p className="text-xs text-zinc-300">{statusMessage || activeHeadline}</p>
          {slowStage && (
            <p className="text-[11px] font-mono text-amber-300">
              {activeHeadline} is taking longer than usual — waiting for response...
            </p>
          )}
        </div>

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

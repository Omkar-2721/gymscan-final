import React from 'react';
import { Loader2, Check } from 'lucide-react';

export default function ProgressStepper({
  stages = [],
  activeStage = 'Capturing',
  isScanning = false,
  scanStageText = '',
  hasExtraction = false,
}) {
  const activeIdx = Math.max(0, stages.findIndex((p) => p.id === activeStage));

  return (
    <div
      className="gs-glass-card rounded-2xl p-4"
      role="region"
      aria-label="Scan pipeline progress"
    >
      <div className="grid grid-cols-5 gap-2">
        {stages.map((st, idx) => {
          const isActive = isScanning && idx === activeIdx;
          const isDone =
            (isScanning && idx < activeIdx) ||
            (Boolean(hasExtraction) && !isScanning && idx <= 2);

          return (
            <div key={st.id} className="space-y-1.5">
              <div
                className={`h-1.5 rounded-full transition-all ${
                  isDone
                    ? 'bg-emerald-500'
                    : isActive
                    ? 'bg-limebolt-400 animate-pulse'
                    : 'bg-zinc-200 dark:bg-white/10'
                }`}
              />
              <span
                className={`flex items-center justify-center gap-1 text-[10px] font-mono uppercase tracking-wider text-center ${
                  isDone
                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                    : isActive
                    ? 'text-limebolt-600 dark:text-limebolt-400 font-bold'
                    : 'text-zinc-500'
                }`}
              >
                {isDone && <Check className="w-3 h-3 shrink-0" />}
                {isActive && <Loader2 className="w-3 h-3 shrink-0 animate-spin" />}
                <span>{st.label}</span>
              </span>
            </div>
          );
        })}
      </div>

      {isScanning && (
        <p
          aria-live="polite"
          className="mt-3 text-center text-xs font-mono text-zinc-600 dark:text-zinc-300 flex items-center justify-center gap-2"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin text-limebolt-400" />
          <span>
            {activeStage}: {scanStageText}
          </span>
        </p>
      )}
    </div>
  );
}

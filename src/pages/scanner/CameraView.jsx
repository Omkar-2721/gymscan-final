import React from 'react';
import { Camera, Flashlight, SwitchCamera, Lock, RefreshCw, Focus, Sparkles, Layers } from 'lucide-react';
import { Button } from '../../components/ui/Primitives';

export default function CameraView({
  videoRef,
  cameraError = '',
  torchSupported = false,
  facingMode = 'environment',
  focusModeHint = 'Hold camera 15-20 cm steady for autofocus',
  autoCaptureEnabled = true,
  sharpStreak = 0,
  twoStepMode = true,
  captureStep = 'front', // 'front' | 'back'
  capturedFrontUrl = null,
  liveFrameCount = 0,
  liveConfidence = 0,
  liveHint = 'Align Ingredients box inside frame',
  liveStabilized = [],
  onToggleTorch,
  onSwitchCamera,
  onToggleAutoCapture,
  onToggleTwoStepMode,
  onAnalyzeFrontOnly,
  onResetCaptureStep,
  onLockLiveResult,
  onSnapPhoto,
  onRetryCamera,
}) {
  const stepPrompt = twoStepMode
    ? captureStep === 'front'
      ? 'Step 1 of 2: Point at FRONT of pack (product name & brand)'
      : 'Step 2 of 2: Now flip to INGREDIENTS & NUTRITION panel'
    : 'Center label or ingredients box inside frame';

  return (
    <div className="space-y-4">
      {cameraError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{cameraError}</span>
          <Button size="sm" variant="secondary" onClick={onRetryCamera}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Camera</span>
          </Button>
        </div>
      )}

      {/* Camera Workflow Controls */}
      <div className="max-w-md mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={onToggleTwoStepMode}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-mono text-[11px] border transition-colors cursor-pointer ${
            twoStepMode
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-semibold'
              : 'gs-glass text-zinc-600 dark:text-zinc-300'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>{twoStepMode ? '2-Step Capture (Front + Back)' : '1-Shot Quick Snap'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleAutoCapture}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-mono text-[11px] border transition-colors cursor-pointer ${
            autoCaptureEnabled
              ? 'bg-limebolt-400/15 border-limebolt-400/50 text-limebolt-600 dark:text-limebolt-300 font-semibold'
              : 'gs-glass text-zinc-500'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Auto-snap when sharp: {autoCaptureEnabled ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      {/* Step 2 Banner after Front Photo Captured */}
      {twoStepMode && captureStep === 'back' && capturedFrontUrl && (
        <div className="max-w-md mx-auto p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/35 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={capturedFrontUrl}
              alt="Front pack captured"
              className="w-10 h-10 rounded-lg object-cover border border-white/20 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                Front captured — now scan Ingredients panel
              </div>
              <div className="text-[11px] text-zinc-500 truncate">
                Both photos will merge automatically for complete scoring
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button size="sm" variant="secondary" onClick={onAnalyzeFrontOnly}>
              <span>Skip</span>
            </Button>
            <Button size="sm" variant="ghost" onClick={onResetCaptureStep}>
              <span>Redo</span>
            </Button>
          </div>
        </div>
      )}

      <div className="relative max-w-md mx-auto aspect-[3/4] rounded-2xl overflow-hidden bg-black border border-white/15 flex flex-col justify-between p-4">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover"
        />

        <div className="relative z-10 flex items-start justify-between gap-2">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono bg-black/80 text-limebolt-300 border border-limebolt-400/40">
              Live Scan • {liveFrameCount}/5 frames {liveConfidence > 0 ? `(${liveConfidence}%)` : ''}
            </span>
            <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-black/75 text-zinc-200 w-fit">
              <Focus className="w-3 h-3 text-emerald-400" />
              <span>{focusModeHint}</span>
            </div>
          </div>
          <div className="flex gap-1.5">
            {torchSupported && (
              <button
                type="button"
                aria-label="Toggle camera flash"
                onClick={onToggleTorch}
                className="w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
              >
                <Flashlight className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              aria-label="Switch camera"
              onClick={() => onSwitchCamera(facingMode === 'environment' ? 'user' : 'environment')}
              className="w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
            >
              <SwitchCamera className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Guide Frame */}
        <div
          style={{ left: '8%', top: '18%', width: '84%', height: '54%' }}
          className={`absolute border-2 rounded-2xl pointer-events-none flex flex-col items-center justify-between p-2 transition-colors ${
            sharpStreak >= 2 && autoCaptureEnabled
              ? 'border-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.45)]'
              : 'border-limebolt-400/80'
          }`}
        >
          <span className="px-3 py-1 rounded-full text-[10px] font-mono bg-black/85 text-limebolt-300 text-center">
            {stepPrompt}
          </span>
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-black/80 text-white text-center">
            {autoCaptureEnabled && sharpStreak > 0
              ? `Sharp focus locked (${Math.min(sharpStreak, 2)}/2) — capturing...`
              : liveHint}
          </span>
          {liveStabilized.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1 max-w-full">
              {liveStabilized.slice(0, 4).map((ing, i) => (
                <span
                  key={i}
                  className="px-2 py-0.5 rounded bg-emerald-500/85 text-zinc-950 font-mono text-[9px] font-bold"
                >
                  {ing.displayName || ing.matchedName}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="relative z-10 flex gap-2 mt-auto">
          {liveStabilized.length > 0 && (
            <Button size="sm" className="flex-1" onClick={onLockLiveResult}>
              <Lock className="w-3.5 h-3.5" />
              <span>View Results ({liveStabilized.length})</span>
            </Button>
          )}
          <Button
            size="sm"
            variant={liveStabilized.length > 0 ? 'secondary' : 'primary'}
            className="flex-1"
            onClick={onSnapPhoto}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>
              {twoStepMode
                ? captureStep === 'front'
                  ? 'Capture Front (1/2)'
                  : 'Capture Ingredients (2/2)'
                : 'Scan Photo'}
            </span>
          </Button>
        </div>
      </div>
    </div>
  );
}

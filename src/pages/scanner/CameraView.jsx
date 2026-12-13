import React from 'react';
import { Camera, Flashlight, SwitchCamera, Lock, RefreshCw } from 'lucide-react';
import { Button } from '../../components/ui/Primitives';

export default function CameraView({
  videoRef,
  cameraError = '',
  torchSupported = false,
  facingMode = 'environment',
  liveFrameCount = 0,
  liveConfidence = 0,
  liveHint = 'Align Ingredients box inside frame',
  liveStabilized = [],
  onToggleTorch,
  onSwitchCamera,
  onLockLiveResult,
  onSnapPhoto,
  onRetryCamera,
}) {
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

      <div className="relative max-w-md mx-auto aspect-[3/4] rounded-2xl overflow-hidden bg-black border border-white/15 flex flex-col justify-between p-4">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover"
        />

        <div className="relative z-10 flex items-center justify-between">
          <span className="px-2.5 py-1 rounded-full text-[10px] font-mono bg-black/75 text-limebolt-300 border border-limebolt-400/40">
            Live Scan • {liveFrameCount}/5 frames {liveConfidence > 0 ? `(${liveConfidence}%)` : ''}
          </span>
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
          style={{ left: '8%', top: '16%', width: '84%', height: '56%' }}
          className="absolute border-2 border-limebolt-400/80 rounded-2xl pointer-events-none flex flex-col items-center justify-between p-2"
        >
          <span className="px-3 py-1 rounded-full text-[10px] font-mono bg-black/80 text-limebolt-300 text-center">
            {liveHint}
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
          <Button size="sm" variant={liveStabilized.length > 0 ? 'secondary' : 'primary'} className="flex-1" onClick={onSnapPhoto}>
            <Camera className="w-3.5 h-3.5" />
            <span>Scan Photo</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

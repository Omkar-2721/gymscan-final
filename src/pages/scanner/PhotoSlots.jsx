import React, { useRef } from 'react';
import { Upload, X, Crop, CheckCircle2, Plus, MousePointerClick } from 'lucide-react';
import { useImageDropzone } from '../../utils/dragDrop';

export const PHOTO_SLOT_DEFS = [
  { id: 'front', label: 'Product Photo', hint: '1 clear front jar, label, or pouch photo' },
  {
    id: 'ingredients',
    label: 'Extra Panel (Optional)',
    hint: 'Optional ingredients or nutrition panel photo',
  },
  { id: 'nutrition', label: 'Extra Nutrition (Optional)', hint: 'Optional zoomed macro table' },
  { id: 'warnings', label: 'Warnings (Optional)', hint: 'Optional allergens & cautions' },
];

export default function PhotoSlots({
  slots = [null, null, null, null],
  isScanning = false,
  onDropMultiple,
  onSlotFilePicked,
  onRemoveSlot,
  onCropSlot,
}) {
  const bulkInputRef = useRef(null);
  const extraInputRef = useRef(null);

  const { isDragOver, dropProps } = useImageDropzone({
    disabled: isScanning,
    onFiles: (files) => onDropMultiple?.(files),
  });

  const loadedItems = slots
    .map((item, idx) => (item ? { ...item, idx } : null))
    .filter(Boolean);
  const filledCount = loadedItems.length;

  return (
    <div className="space-y-4">
      <input
        ref={bulkInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          onDropMultiple?.(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={extraInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const emptyIdx = slots.findIndex((s) => !s);
          if (file && emptyIdx !== -1) onSlotFilePicked?.(emptyIdx, file);
          e.target.value = '';
        }}
      />

      {filledCount === 0 ? (
        <div
          role="button"
          tabIndex={0}
          aria-label="Drag and drop a supplement label photo here or click to browse"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              bulkInputRef.current?.click();
            }
          }}
          {...dropProps}
          onClick={() => bulkInputRef.current?.click()}
          className={`border-2 border-dashed rounded-2xl p-8 sm:p-10 text-center cursor-pointer transition-all space-y-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400 ${
            isDragOver
              ? 'border-limebolt-400 bg-limebolt-400/15 scale-[1.01] shadow-lg'
              : 'border-zinc-300 dark:border-white/20 hover:border-limebolt-400/70 hover:bg-black/[0.015] dark:hover:bg-white/[0.02]'
          }`}
        >
          <div className="w-14 h-14 mx-auto rounded-2xl bg-limebolt-400/15 text-limebolt-600 dark:text-limebolt-400 flex items-center justify-center">
            <Upload className={`w-7 h-7 ${isDragOver ? 'animate-bounce' : ''}`} aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <p className="text-base sm:text-lg font-display font-bold text-zinc-950 dark:text-white">
              {isDragOver
                ? 'Drop photo to start scanning!'
                : 'Drag & drop product photo here, or click to browse'}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
              Upload, drag &amp; drop, or paste (Ctrl+V) 1 clear gym product, oats, drink, or tablet photo — no separate ingredients photo required.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-limebolt-400/15 text-limebolt-700 dark:text-limebolt-300 text-[11px] font-mono font-semibold">
              <MousePointerClick className="w-3.5 h-3.5" />
              <span>Choose File (JPG, PNG, WEBP)</span>
            </span>
            <span className="px-2.5 py-1 rounded-full gs-glass text-[11px] font-mono text-zinc-500">
              Drag &amp; Drop Supported
            </span>
          </div>
        </div>
      ) : (
        <div
          {...dropProps}
          className={`rounded-2xl border-2 p-4 sm:p-5 space-y-4 transition ${
            isDragOver
              ? 'border-dashed border-limebolt-400 bg-limebolt-400/10'
              : 'border-emerald-500/35 bg-black/[0.02] dark:bg-white/[0.02]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              <span>{isDragOver ? 'Drop to add or replace photo' : 'Ready for Analysis (Drop more anytime)'}</span>
            </span>
            <button
              type="button"
              onClick={() => bulkInputRef.current?.click()}
              className="text-xs font-mono text-zinc-500 hover:text-limebolt-500 transition cursor-pointer"
            >
              Replace / add photos
            </button>
          </div>

          <div
            className={`grid gap-3 ${
              filledCount === 1
                ? 'grid-cols-1 max-w-xs mx-auto'
                : 'grid-cols-2 sm:grid-cols-4'
            }`}
          >
            {loadedItems.map((item) => (
              <div
                key={item.idx}
                className="relative aspect-square rounded-2xl overflow-hidden border border-zinc-200 dark:border-white/15 bg-white dark:bg-black/40"
              >
                <img
                  src={item.dataUrl}
                  alt={`Uploaded supplement label ${item.idx + 1}`}
                  className="w-full h-full object-contain"
                />
                <button
                  type="button"
                  onClick={() => onRemoveSlot?.(item.idx)}
                  aria-label="Remove photo"
                  className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/75 text-white hover:text-red-400 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 to-transparent flex justify-end">
                  <button
                    type="button"
                    onClick={() => onCropSlot?.(item.idx, item)}
                    className="px-2.5 py-1 rounded-lg bg-black/75 text-white text-[10px] font-mono flex items-center gap-1 hover:bg-limebolt-400 hover:text-zinc-950 transition cursor-pointer"
                  >
                    <Crop className="w-3 h-3" />
                    <span>Crop</span>
                  </button>
                </div>
              </div>
            ))}

            {filledCount > 1 && filledCount < 4 && (
              <button
                type="button"
                onClick={() => extraInputRef.current?.click()}
                className="aspect-square rounded-2xl border border-dashed border-zinc-300 dark:border-white/15 p-3 flex flex-col items-center justify-center text-center gap-1 text-zinc-500 hover:text-limebolt-500 hover:border-limebolt-400/50 transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span className="text-[11px] font-semibold">Drop or click to add</span>
              </button>
            )}
          </div>

          {filledCount === 1 && (
            <div className="text-center">
              <button
                type="button"
                onClick={() => extraInputRef.current?.click()}
                className="text-xs font-mono text-zinc-500 hover:text-limebolt-500 transition cursor-pointer"
              >
                + Optional: drag &amp; drop or click to add back label photo
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

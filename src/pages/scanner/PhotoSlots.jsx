import React, { useRef, useState } from 'react';
import { Upload, X, Crop, CheckCircle2, Plus } from 'lucide-react';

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
  onDropMultiple,
  onSlotFilePicked,
  onRemoveSlot,
  onCropSlot,
}) {
  const bulkInputRef = useRef(null);
  const extraInputRef = useRef(null);
  const [isDragOver, setIsDragOver] = useState(false);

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
          aria-label="Drop a supplement label photo here or click to upload"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              bulkInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            onDropMultiple?.(e.dataTransfer.files);
          }}
          onClick={() => bulkInputRef.current?.click()}
          className={`border-2 border-dashed rounded-2xl p-8 sm:p-10 text-center cursor-pointer transition space-y-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400 ${
            isDragOver
              ? 'border-limebolt-400 bg-limebolt-400/10'
              : 'border-zinc-300 dark:border-white/15 hover:border-limebolt-400/60'
          }`}
        >
          <div className="w-12 h-12 mx-auto rounded-2xl bg-limebolt-400/15 text-limebolt-600 dark:text-limebolt-400 flex items-center justify-center">
            <Upload className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <p className="text-base sm:text-lg font-display font-bold text-zinc-950 dark:text-white">
              Upload 1 Gym Product Photo
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
              Upload or snap 1 clear gym product photo — no separate ingredients photo required. Extra angles stay optional.
            </p>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            onDropMultiple?.(e.dataTransfer.files);
          }}
          className={`rounded-2xl border p-4 sm:p-5 space-y-4 transition ${
            isDragOver
              ? 'border-limebolt-400 bg-limebolt-400/10'
              : 'border-emerald-500/35 bg-black/[0.02] dark:bg-white/[0.02]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              <span>Ready for Analysis</span>
            </span>
            <button
              type="button"
              onClick={() => bulkInputRef.current?.click()}
              className="text-xs font-mono text-zinc-500 hover:text-limebolt-500 transition cursor-pointer"
            >
              Replace photo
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
                <span className="text-[11px] font-semibold">Add angle</span>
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
                + Optional: add back label photo
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

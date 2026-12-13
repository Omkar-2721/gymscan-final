import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crop,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { normalizeExtractedIngredients } from '../../scan/normalizer';
import { Button, GlassCard, StatusPill } from '../../components/ui/Primitives';

export default function ReviewPanel({
  pendingExtraction,
  hasUploadedPhoto = false,
  canAddMorePhotos = false,
  isScanning = false,
  onChangeExtraction,
  onCropFirst,
  onAddMorePhotos,
  onRetake,
  onConfirmAndScore,
}) {
  const [editingChipIdx, setEditingChipIdx] = useState(null);
  const [chipDraft, setChipDraft] = useState('');
  const [newIngText, setNewIngText] = useState('');
  const [submitWarning, setSubmitWarning] = useState('');

  const normalizedPreview = useMemo(
    () =>
      normalizeExtractedIngredients(
        pendingExtraction?.ingredients || [],
        pendingExtraction?.proprietaryBlends || []
      ),
    [pendingExtraction?.ingredients, pendingExtraction?.proprietaryBlends]
  );

  if (!pendingExtraction) return null;

  const overallConf = pendingExtraction.fieldConfidence?.overall ?? 0;
  const hasName = Boolean((pendingExtraction.productName || '').trim());
  const hasIngredients = (pendingExtraction.ingredients || []).some((i) => String(i || '').trim());
  const canSubmit = hasIngredients && !isScanning;

  const updateIngredientAt = (idx, nextVal) => {
    const cleaned = String(nextVal || '').trim();
    onChangeExtraction((p) => {
      const list = [...(p.ingredients || [])];
      if (!cleaned) list.splice(idx, 1);
      else list[idx] = cleaned;
      return { ...p, ingredients: list };
    });
    setEditingChipIdx(null);
    setChipDraft('');
  };

  const addIngredientChip = () => {
    const cleaned = newIngText.trim();
    if (!cleaned) return;
    onChangeExtraction((p) => ({
      ...p,
      ingredients: [...(p.ingredients || []), cleaned],
    }));
    setNewIngText('');
    setSubmitWarning('');
  };

  const handleAnalyzeClick = () => {
    if (!hasIngredients) {
      setSubmitWarning('Ingredients list is empty. Add ingredients or crop/retake a clearer label photo.');
      return;
    }
    setSubmitWarning('');
    onConfirmAndScore();
  };

  return (
    <GlassCard className="p-5 sm:p-6 space-y-5 border border-limebolt-400/35">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-wider text-limebolt-600 dark:text-limebolt-400 font-semibold">
            EXTRACTION READY — VERIFY OR EDIT FIELDS
          </span>
          <h3 className="text-xl font-display font-bold text-zinc-950 dark:text-white">
            Review Extracted Label Text
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canAddMorePhotos && (
            <Button size="sm" variant="secondary" onClick={onAddMorePhotos}>
              <Plus className="w-3.5 h-3.5" />
              <span>Add Photo</span>
            </Button>
          )}
          {hasUploadedPhoto && (
            <Button size="sm" variant="secondary" onClick={onCropFirst}>
              <Crop className="w-3.5 h-3.5" />
              <span>Crop Photo</span>
            </Button>
          )}
          <StatusPill status="ACCENT">{pendingExtraction.engineUsed || 'tesseract.js'}</StatusPill>
          <StatusPill status={overallConf >= 60 ? 'SAFE' : 'CAUTION'}>
            Conf: {overallConf}%
          </StatusPill>
        </div>
      </div>

      {/* Low Confidence Retake Guidance */}
      {overallConf < 60 && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs space-y-1 text-amber-800 dark:text-amber-200"
        >
          <p className="font-semibold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <span>Low extraction confidence ({overallConf}%) — verify fields below or retake</span>
          </p>
          <p className="opacity-90">
            Tips: use bright, even lighting with zero glare, keep the jar flat, hold camera parallel to the Ingredients box, or use Crop Photo.
          </p>
        </div>
      )}

      {/* Catalog Notice */}
      {pendingExtraction.catalogMatchUsed && (
        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs flex items-center gap-2 text-amber-800 dark:text-amber-200 font-medium">
          <Info className="w-4 h-4 shrink-0" />
          <span>{pendingExtraction.catalogBanner || 'Matched from catalog, not read from your label'}</span>
        </div>
      )}

      {/* Explicit Fallback Reason */}
      {pendingExtraction.fallbackReason && (
        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs flex items-start gap-2.5 text-amber-800 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              <span>Vision AI Fallback Active</span>
              {pendingExtraction.fallbackErrorCode && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 font-mono text-[10px]">
                  code: {pendingExtraction.fallbackErrorCode}
                </span>
              )}
            </div>
            <p>{pendingExtraction.fallbackReason}</p>
          </div>
        </div>
      )}

      {/* Non-label Warning */}
      {pendingExtraction.isProductLabel === false && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-700 dark:text-red-200 font-semibold"
        >
          This does not look like a supplement or product label. Upload a clear Ingredients / Supplement Facts image or retake below.
        </div>
      )}

      {/* Metadata & Nutrition Fields */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label htmlFor="review-product-name" className="font-mono text-[10px] uppercase text-zinc-500">
              Product Name *
            </label>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase ${
                pendingExtraction.nameSource === 'Typed'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : pendingExtraction.nameSource === 'Read from label' || pendingExtraction.nameSource === 'Barcode'
                  ? 'bg-limebolt-500/15 text-limebolt-700 dark:text-limebolt-300'
                  : 'bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold'
              }`}
            >
              {pendingExtraction.nameSource || 'Unknown'}
            </span>
          </div>
          <input
            id="review-product-name"
            type="text"
            placeholder="Unknown product - tap to name it"
            value={pendingExtraction.productName || ''}
            onChange={(e) => {
              const val = e.target.value;
              setSubmitWarning('');
              onChangeExtraction((p) => ({
                ...p,
                productName: val || null,
                nameSource: val.trim() ? 'Typed' : 'Unknown',
              }));
            }}
            className={`w-full px-3 py-2 rounded-xl gs-glass text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400 ${
              !hasName
                ? 'border-2 border-amber-400 bg-amber-500/5 ring-2 ring-amber-400/25 placeholder:text-amber-600 dark:placeholder:text-amber-300'
                : ''
            }`}
          />
        </div>

        <div>
          <label htmlFor="review-brand" className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">
            Brand
          </label>
          <input
            id="review-brand"
            type="text"
            placeholder="Unknown"
            value={pendingExtraction.brand || ''}
            onChange={(e) => onChangeExtraction((p) => ({ ...p, brand: e.target.value || null }))}
            className="w-full px-3 py-2 rounded-xl gs-glass text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
          />
        </div>

        <div>
          <label htmlFor="review-category" className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">
            Category
          </label>
          <input
            id="review-category"
            type="text"
            placeholder="Unknown"
            value={pendingExtraction.category || ''}
            onChange={(e) => onChangeExtraction((p) => ({ ...p, category: e.target.value || null }))}
            className="w-full px-3 py-2 rounded-xl gs-glass text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
          />
        </div>

        <div>
          <label htmlFor="review-serving" className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">
            Serving Size
          </label>
          <input
            id="review-serving"
            type="text"
            placeholder="Unknown"
            value={pendingExtraction.servingSize || ''}
            onChange={(e) => onChangeExtraction((p) => ({ ...p, servingSize: e.target.value || null }))}
            className="w-full px-3 py-2 rounded-xl gs-glass text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
          />
        </div>

        <div>
          <label htmlFor="review-protein" className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">
            Protein (g)
          </label>
          <input
            id="review-protein"
            type="number"
            step="0.1"
            placeholder="Unknown"
            value={pendingExtraction.protein_g ?? ''}
            onChange={(e) =>
              onChangeExtraction((p) => ({
                ...p,
                protein_g: e.target.value === '' ? null : parseFloat(e.target.value),
              }))
            }
            className="w-full px-3 py-2 rounded-xl gs-glass text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="review-sugar" className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">
              Sugar (g)
            </label>
            <input
              id="review-sugar"
              type="number"
              step="0.1"
              placeholder="Unknown"
              value={pendingExtraction.sugar_g ?? ''}
              onChange={(e) =>
                onChangeExtraction((p) => ({
                  ...p,
                  sugar_g: e.target.value === '' ? null : parseFloat(e.target.value),
                }))
              }
              className="w-full px-3 py-2 rounded-xl gs-glass text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
            />
          </div>
          <div>
            <label htmlFor="review-caffeine" className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">
              Caffeine (mg)
            </label>
            <input
              id="review-caffeine"
              type="number"
              placeholder="Unknown"
              value={pendingExtraction.caffeine_mg ?? ''}
              onChange={(e) =>
                onChangeExtraction((p) => ({
                  ...p,
                  caffeine_mg: e.target.value === '' ? null : parseFloat(e.target.value),
                }))
              }
              className="w-full px-3 py-2 rounded-xl gs-glass text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
            />
          </div>
        </div>
      </div>

      {/* Interactive Ingredient Chips (highlighting Unrecognized entries) */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase text-zinc-500">
            Detected Ingredients ({normalizedPreview.items.length}) — Match Rate {normalizedPreview.matchRatePct}%
          </span>
          {normalizedPreview.unrecognizedCount > 0 && (
            <span className="text-[11px] text-amber-600 dark:text-amber-300 font-medium">
              {normalizedPreview.unrecognizedCount} Unrecognized — tap amber chips to fix OCR typos
            </span>
          )}
        </div>

        {normalizedPreview.items.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {normalizedPreview.items.map((item, idx) => {
              const isEditing = editingChipIdx === idx;
              if (isEditing) {
                return (
                  <form
                    key={idx}
                    onSubmit={(e) => {
                      e.preventDefault();
                      updateIngredientAt(idx, chipDraft);
                    }}
                    className="inline-flex items-center gap-1"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={chipDraft}
                      onChange={(e) => setChipDraft(e.target.value)}
                      onBlur={() => updateIngredientAt(idx, chipDraft)}
                      className="px-2.5 py-1 rounded-lg gs-glass border border-limebolt-400 text-xs font-mono outline-none"
                    />
                  </form>
                );
              }
              return (
                <span
                  key={idx}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                    item.unrecognized
                      ? 'bg-amber-500/15 border-amber-400/60 text-amber-700 dark:text-amber-200'
                      : 'gs-glass border-white/15 text-zinc-800 dark:text-zinc-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setEditingChipIdx(idx);
                      setChipDraft(pendingExtraction.ingredients?.[idx] || item.raw || '');
                    }}
                    title="Click to edit ingredient"
                    className="cursor-pointer hover:underline text-left"
                  >
                    {item.displayName || item.raw}
                    {item.unrecognized ? ' • Unrecognized' : ''}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${item.raw}`}
                    onClick={() => updateIngredientAt(idx, '')}
                    className="opacity-70 hover:opacity-100 hover:text-red-500 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-amber-600 dark:text-amber-300 font-medium">
            No ingredients extracted yet. Add ingredients below or retake/crop the Ingredients box.
          </p>
        )}

        <div className="flex gap-2">
          <input
            type="text"
            value={newIngText}
            onChange={(e) => setNewIngText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addIngredientChip();
              }
            }}
            placeholder="Add missing ingredient (press Enter)..."
            className="flex-1 px-3 py-1.5 rounded-xl gs-glass text-xs outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
          />
          <Button size="sm" variant="secondary" type="button" onClick={addIngredientChip}>
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </Button>
        </div>

        <div>
          <label htmlFor="review-ingredients-raw" className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">
            Raw Ingredients List (Comma-separated) *
          </label>
          <textarea
            id="review-ingredients-raw"
            rows={3}
            value={(pendingExtraction.ingredients || []).join(', ')}
            onChange={(e) => {
              setSubmitWarning('');
              onChangeExtraction((p) => ({
                ...p,
                ingredients: e.target.value
                  .split(/[,;\n]/)
                  .map((s) => s.trim())
                  .filter(Boolean),
              }));
            }}
            placeholder="Whey Protein Isolate, Cocoa Powder, Sunflower Lecithin..."
            className={`w-full p-3 rounded-xl gs-glass font-mono text-xs text-zinc-950 dark:text-emerald-200 outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400 ${
              !hasIngredients ? 'border-2 border-amber-400/70' : ''
            }`}
          />
        </div>
      </div>

      {/* Blocking Validation Feedback */}
      {(submitWarning || !hasIngredients) && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
          <span>
            {submitWarning || 'Add at least one Ingredient above to run safety analysis.'}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <Button type="button" variant="secondary" onClick={onRetake}>
          <RefreshCw className="w-4 h-4" />
          <span>Retake / Start Over</span>
        </Button>
        <Button
          type="button"
          disabled={isScanning}
          aria-disabled={!canSubmit}
          onClick={handleAnalyzeClick}
          className={!canSubmit && !isScanning ? 'opacity-70' : ''}
        >
          {isScanning ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <CheckCircle2 className="w-4 h-4" />
          )}
          <span>{isScanning ? 'Scoring...' : 'Confirm & Run Safety Analysis'}</span>
        </Button>
      </div>
    </GlassCard>
  );
}

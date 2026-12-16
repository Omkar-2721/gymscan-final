import React, { useState, useRef, useEffect, Suspense, lazy } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import {
  ShieldAlert,
  AlertTriangle,
  Star,
  GitCompare,
  Share2,
  Image as ImageIcon,
  FileDown,
  Printer,
  ChevronDown,
  ChevronUp,
  Cpu,
  ShieldCheck,
  RefreshCw,
  ExternalLink,
  BarChart3,
  Pencil,
  Check,
  X,
  Info,
  Loader2,
  Edit3,
  Camera,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { buildShareableReportUrl } from '../utils/shareReport';
import { STANDARD_DISCLAIMER, findScoredCatalogProductById } from '../scan/analyzer';
import { evaluateWadaCompliance } from '../data/bannedSubstances';
import { normalizeResult } from '../scan/resultSchema';
import { scoreReviewedExtraction } from '../scan/pipeline';
import { extractProductData, mergeFrontAndBackExtraction } from '../scan/extractor';
import { suggestSmartSwaps } from '../scan/swaps';
import { useImageDropzone } from '../utils/dragDrop';

const ClinicalAuditReport = lazy(() => import('../components/ClinicalAuditReport'));
import {
  Button,
  GlassCard,
  ScoreGauge,
  StatusPill,
  IngredientRow,
  EmptyState,
  SkeletonCard,
} from '../components/ui/Primitives';

function numOrNull(val) {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  const str = String(val ?? '').trim();
  if (!str || /^unknown$/i.test(str) || /^n\/?a$/i.test(str)) return null;
  const m = str.match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : null;
}

export default function ResultPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, consumeScan } = useAuth();
  const {
    findScanById,
    savedItems,
    toggleSavedItem,
    saveScanToHistory,
    historyHydrated,
    apiHealth,
    mlHealth,
    refreshMlHealth,
  } = useStore();
  const { addToast } = useToast();
  const backPhotoInputRef = useRef(null);

  const [basis, setBasis] = useState('per_serving');
  const [filter, setFilter] = useState('all');
  const [expandAllReasons, setExpandAllReasons] = useState(true);
  const [debugOpen, setDebugOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [localName, setLocalName] = useState(null);
  const [localNameSource, setLocalNameSource] = useState(null);
  const [reanalyzedScan, setReanalyzedScan] = useState(null);
  const [editDetailsOpen, setEditDetailsOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editBrand, setEditBrand] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editIngredients, setEditIngredients] = useState('');
  const [reanalyzing, setReanalyzing] = useState(false);
  const [addingBackPhoto, setAddingBackPhoto] = useState(false);
  const [pdfDownloading, setPdfDownloading] = useState(false);
  const [actionError, setActionError] = useState('');

  const backPhotoDropzone = useImageDropzone({
    disabled: addingBackPhoto,
    onFiles: (files) => handleAddBackPhoto(files),
  });

  useEffect(() => {
    setLocalName(null);
    setLocalNameSource(null);
    setReanalyzedScan(null);
    setEditDetailsOpen(false);
    setEditingName(false);
    setActionError('');
    refreshMlHealth?.();
  }, [id, refreshMlHealth]);

  const storedScan =
    id === 'shared'
      ? location.state?.scanResult || findScanById(id)
      : findScanById(id) ||
        findScoredCatalogProductById(id) ||
        location.state?.scanResult;

  const activeRawScan = reanalyzedScan && reanalyzedScan.id === id ? reanalyzedScan : storedScan;
  const scan = activeRawScan ? normalizeResult(activeRawScan) : null;

  if (!scan && !historyHydrated && id !== 'shared') {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-5">
        <p className="text-xs font-mono uppercase tracking-wider text-zinc-500">
          Loading audit report...
        </p>
        <SkeletonCard rows={4} />
        <SkeletonCard rows={5} />
      </div>
    );
  }

  if (!scan) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20">
        <EmptyState
          title="Scan report not found"
          description="This report may have been cleared from local browser history or the link is incomplete."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Button onClick={() => navigate('/scan')}>
                <span>Run New Scan</span>
              </Button>
              <Button variant="secondary" onClick={() => navigate('/history')}>
                <span>Open Scan History</span>
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  const isBanned = (scan.bannedSubstancesDetected?.length || 0) > 0 || Boolean(scan.flags?.bannedSubstances);
  const isBlocked = Boolean(scan.scoreBlocked || scan.purityScore == null);
  const ingredientsAnalyzed = (scan.ingredientsList?.length || 0) > 0;
  const hasWhyBreakdown = (scan.whyThisScore?.length || 0) > 0 || ingredientsAnalyzed;
  const showNutritionBlock = Boolean(
    scan.hasAnyNutrition || ingredientsAnalyzed || (scan.nutritionRows?.length || 0) > 0
  );
  const allIngItems = scan.ingredientsList || [];
  const ingCounts = allIngItems.reduce(
    (acc, ing) => {
      const b = String(ing.badge || (ing.unrecognized ? 'UNRECOGNIZED' : 'SAFE')).toUpperCase();
      if (b === 'BANNED') acc.banned += 1;
      else if (b === 'CAUTION' || b === 'AVOID' || b === 'UNRECOGNIZED') acc.flagged += 1;
      else acc.safe += 1;
      return acc;
    },
    { safe: 0, flagged: 0, banned: 0 }
  );
  const proteinNumForDensity = numOrNull(scan.claimedProtein);
  const servingNumForDensity = numOrNull(scan.servingSize);
  const proteinDensityPct =
    proteinNumForDensity != null && servingNumForDensity != null && servingNumForDensity > 0
      ? Math.min(100, Math.round((proteinNumForDensity / servingNumForDensity) * 100))
      : null;
  const effectiveName = localName !== null ? localName : scan.name;
  const effectiveNameSource = localNameSource !== null ? localNameSource : (scan.nameSource || 'Unknown');
  const isUnknownName =
    !effectiveName ||
    effectiveName === 'Unknown product' ||
    effectiveName === 'Scanned Supplement';
  const wadaInfo =
    scan.wadaStatus ||
    evaluateWadaCompliance({
      ingredients: allIngItems,
      proprietaryBlends: scan.scanDetails?.proprietaryBlends || [],
      bannedDetected: scan.bannedSubstancesDetected || [],
      contaminationDetected: scan.contaminationRisksDetected || [],
      missingBackPanel: Boolean(scan.missingBackPanel),
      catalogMatchUsed: Boolean(scan.catalogMatchUsed),
      rawText: scan.rawText || '',
    });
  const currentScan = { ...scan, name: effectiveName, nameSource: effectiveNameSource };
  const isSaved = savedItems.some((s) => (s.id || s.name) === (scan.id || scan.name));

  const startEditingName = () => {
    setNameDraft(isUnknownName ? '' : effectiveName);
    setEditingName(true);
  };

  const handleSaveName = (e) => {
    e.preventDefault();
    const cleaned = nameDraft.trim();
    if (!cleaned) return;
    setLocalName(cleaned);
    setLocalNameSource('Typed');
    setEditingName(false);
    saveScanToHistory({
      ...currentScan,
      name: cleaned,
      nameSource: 'Typed',
    });
    addToast('Product name updated and saved to history.', 'success');
  };

  const openEditDetails = () => {
    setActionError('');
    setEditName(isUnknownName ? '' : effectiveName);
    setEditBrand(
      currentScan.brand && currentScan.brand !== 'Unknown Brand' ? currentScan.brand : ''
    );
    setEditCategory(
      currentScan.category && currentScan.category !== 'Unknown' ? currentScan.category : ''
    );
    setEditIngredients(
      (currentScan.ingredientsList || []).map((i) => i.raw || i.name).filter(Boolean).join(', ')
    );
    setEditDetailsOpen((v) => !v);
  };

  const handleReanalyze = async (e) => {
    e.preventDefault();
    const ingArray = editIngredients
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (ingArray.length === 0) {
      setActionError('Please enter at least one ingredient before re-analyzing.');
      return;
    }

    setReanalyzing(true);
    setActionError('');
    try {
      const cleanName = editName.trim() || null;
      const cleanBrand = editBrand.trim() || null;
      const cleanCat = editCategory.trim() || currentScan.category || 'Supplement';

      const prevExtracted = currentScan.debugInfo?.rawExtractionJson || {};
      const updatedExtracted = {
        ...prevExtracted,
        isProductLabel: true,
        productName: cleanName,
        nameSource: cleanName ? 'Typed' : 'Unknown',
        brand: cleanBrand,
        category: cleanCat,
        ingredients: ingArray,
        rawText: `Ingredients: ${ingArray.join(', ')}`,
        servingSize: prevExtracted.servingSize || (currentScan.servingSize !== 'Unknown' ? currentScan.servingSize : null),
        protein_g: prevExtracted.protein_g ?? numOrNull(currentScan.claimedProtein),
        sugar_g: prevExtracted.sugar_g ?? numOrNull(currentScan.sugar),
        caffeine_mg: prevExtracted.caffeine_mg ?? numOrNull(currentScan.caffeine),
        fieldConfidence: {
          ...(prevExtracted.fieldConfidence || {}),
          overall: Math.max(88, Number(currentScan.ocrMeta?.confidence || 88)),
        },
        engineUsed: currentScan.ocrEngineUsed || 'manual-edit',
      };

      const fresh = await scoreReviewedExtraction({
        extracted: updatedExtracted,
        useMLService: true,
      });

      const merged = {
        ...fresh,
        id: currentScan.id,
        scannedAt: currentScan.scannedAt || new Date().toISOString(),
        thumbnailUrl: currentScan.thumbnailUrl || null,
        name: cleanName || 'Unknown product',
        nameSource: cleanName ? 'Typed' : 'Unknown',
      };

      const saved = saveScanToHistory(merged);
      setReanalyzedScan(saved);
      setLocalName(saved.name);
      setLocalNameSource(saved.nameSource);
      setEditDetailsOpen(false);
      setReanalyzing(false);
      addToast('Updated ingredients & re-analyzed purity score.', 'success');
    } catch (err) {
      setReanalyzing(false);
      setActionError(err?.message || 'Re-analysis failed. Please verify the ingredient list.');
    }
  };

  const handleAddBackPhoto = async (fileList) => {
    const picked = Array.from(fileList || [])
      .filter(
        (f) =>
          f.type?.startsWith('image/') ||
          /\.(jpe?g|png|webp|gif|bmp|heic|avif)$/i.test(f.name || '')
      )
      .slice(0, 3);
    if (!picked.length || addingBackPhoto) return;
    setAddingBackPhoto(true);
    setActionError('');
    try {
      const dataUrls = await Promise.all(
        picked.map(
          (f) =>
            new Promise((resolve, reject) => {
              const r = new FileReader();
              r.onload = (ev) => resolve(ev.target.result);
              r.onerror = () => reject(new Error(`Could not read ${f.name}`));
              r.readAsDataURL(f);
            })
        )
      );
      const backExtracted = await extractProductData({ files: dataUrls, skipCache: true });
      const mergedExtracted = mergeFrontAndBackExtraction(currentScan, backExtracted);
      const fresh = await scoreReviewedExtraction({
        extracted: mergedExtracted,
        useMLService: true,
      });

      const mergedScan = {
        ...fresh,
        id: currentScan.id,
        scannedAt: currentScan.scannedAt || new Date().toISOString(),
        thumbnailUrl: currentScan.thumbnailUrl || null,
      };
      if (!mergedScan.scoreBlocked && currentScan.scoreBlocked) {
        consumeScan();
      }
      const saved = saveScanToHistory(mergedScan);
      setReanalyzedScan(saved);
      setLocalName(saved.name);
      setLocalNameSource(saved.nameSource);
      setAddingBackPhoto(false);
      addToast(
        saved.scoreBlocked
          ? 'Updated scan — please add a clearer photo of Ingredients and Nutrition.'
          : 'Back panel merged and safety score calculated!',
        saved.scoreBlocked ? 'info' : 'success'
      );
    } catch (err) {
      setAddingBackPhoto(false);
      setActionError(
        err?.code === 'PAYLOAD_TOO_LARGE'
          ? err.message || 'Photos are too large, please retake or upload smaller photos'
          : 'Could not read the added panel clearly. Try brighter lighting closer to the Ingredients box.'
      );
    }
  };

  const handleDownloadPdf = async () => {
    if (pdfDownloading) return;
    setPdfDownloading(true);
    setActionError('');
    try {
      const { downloadScanReportPDF } = await import('../utils/pdfReport');
      const res = await downloadScanReportPDF(currentScan);
      addToast(`Downloaded ${res?.filename || 'PDF report'}.`, 'success');
    } catch (err) {
      setActionError(err?.message || 'Could not generate PDF report.');
      addToast('Failed to generate PDF report.', 'error');
    } finally {
      setPdfDownloading(false);
    }
  };
  const swaps =
    isBanned || (!isBlocked && typeof currentScan.purityScore === 'number' && currentScan.purityScore < 60)
      ? scan.smartSwaps?.items?.length
        ? scan.smartSwaps
        : suggestSmartSwaps({
            category: currentScan.category,
            purityScore: currentScan.purityScore,
            hasBanned: isBanned,
            hasSpiking: Boolean(currentScan.flags?.aminoSpiking),
            excludeName: currentScan.name,
          })
      : { triggered: false, items: [] };

  const servG = numOrNull(scan.servingSize);
  const canScaleTo100g = servG != null && servG > 0;
  const factor = basis === 'per_100g' && canScaleTo100g ? 100 / servG : 1;
  const fmtMacro = (rawVal, unit = 'g') => {
    const n = numOrNull(rawVal);
    if (n == null) return 'Unknown';
    if (basis === 'per_100g' && !canScaleTo100g) return 'Unknown';
    const scaled = n * factor;
    return `${scaled >= 10 ? Math.round(scaled) : Math.round(scaled * 10) / 10}${unit}`;
  };

  const filteredIngredients = (scan.ingredientsList || []).filter((ing) => {
    const b = String(ing.badge || (ing.unrecognized ? 'UNRECOGNIZED' : 'SAFE')).toUpperCase();
    if (filter === 'safe') return b === 'SAFE';
    if (filter === 'flagged') return b === 'CAUTION' || b === 'AVOID' || b === 'UNRECOGNIZED';
    if (filter === 'banned') return b === 'BANNED';
    return true;
  });

  const handleShareLink = () => {
    const url = buildShareableReportUrl(currentScan);
    navigator.clipboard?.writeText(url).catch(() => {});
    addToast('Shareable breakdown link copied to clipboard.', 'success');
  };

  const handleShareImage = async () => {
    try {
      const c = document.createElement('canvas');
      c.width = 960;
      c.height = 540;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#09090b';
      ctx.fillRect(0, 0, c.width, c.height);

      ctx.strokeStyle = 'rgba(163, 230, 53, 0.35)';
      ctx.lineWidth = 3;
      ctx.strokeRect(24, 24, c.width - 48, c.height - 48);

      ctx.fillStyle = '#a3e635';
      ctx.font = 'bold 20px monospace';
      ctx.fillText('GYMSCAN SUPPLEMENT SAFETY AUDIT', 56, 74);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 36px sans-serif';
      ctx.fillText(String(effectiveName || 'Unknown product').slice(0, 38), 56, 134);

      ctx.fillStyle = '#a1a1aa';
      ctx.font = '20px sans-serif';
      ctx.fillText(
        `${currentScan.brand || 'Unknown Brand'} • ${currentScan.category || 'Supplement'} • Name: ${effectiveNameSource}`,
        56,
        172
      );

      const scoreStr = isBlocked || currentScan.purityScore == null ? 'N/A' : `${currentScan.purityScore}/100`;
      ctx.fillStyle =
        isBanned || (currentScan.purityScore != null && currentScan.purityScore < 50)
          ? '#ef4444'
          : currentScan.purityScore >= 75
          ? '#10b981'
          : '#f59e0b';
      ctx.font = 'bold 84px monospace';
      ctx.fillText(scoreStr, 56, 285);

      ctx.fillStyle = '#e4e4e7';
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText(String(currentScan.verdict || '').slice(0, 52), 56, 338);

      ctx.fillStyle = '#a1a1aa';
      ctx.font = '18px monospace';
      ctx.fillText(
        `Protein: ${currentScan.claimedProtein || 'Unknown'} | Sugar: ${currentScan.sugar || 'Unknown'} | Engine: ${currentScan.ocrEngineUsed || 'tesseract.js'}`,
        56,
        396
      );

      ctx.fillStyle = '#71717a';
      ctx.font = '15px sans-serif';
      ctx.fillText('Informational only, not medical advice. Verify with official WADA list.', 56, 480);

      const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
      const slug = String(effectiveName || 'gymscan-audit')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 36);
      const fileName = `${slug}-gymscan.png`;

      if (blob && navigator.canShare) {
        const file = new File([blob], fileName, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ title: `GymScan: ${effectiveName}`, files: [file] });
          addToast('Share card opened!', 'success');
          return;
        }
      }

      const url = c.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      addToast('Audit card PNG downloaded for sharing!', 'success');
    } catch {
      handleShareLink();
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <input
        ref={backPhotoInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handleAddBackPhoto(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Red Full-Width Banned Banner */}
      {isBanned && (
        <GlassCard className="p-5 border-2 border-red-500 bg-red-500/15 space-y-3">
          <div className="flex items-center gap-2.5 text-red-600 dark:text-red-400">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <h2 className="font-display font-bold text-base uppercase tracking-wide">
              BANNED / PROHIBITED SUBSTANCE DETECTED — ATHLETE WARNING (CAPPED AT &lt;= 20)
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(scan.bannedSubstancesDetected || []).map((b, i) => (
              <div key={i} className="p-3 rounded-xl bg-red-950/35 border border-red-500/40 text-xs text-red-100">
                <StatusPill status="BANNED">{b.name || b.substance}</StatusPill>
                <p className="mt-1.5 opacity-90">{b.whyProblem || b.category}</p>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* Catalog Match Notice */}
      {scan.catalogMatchUsed && (
        <GlassCard className="p-3.5 border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2.5 text-xs text-amber-800 dark:text-amber-200 font-medium">
          <div className="flex items-center gap-2.5">
            <Info className="w-4 h-4 shrink-0" />
            <span>
              {scan.catalogBanner || 'Identified from catalog - add the ingredients photo to verify'}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            {scan.catalogReference?.name && (
              <span className="font-mono text-[11px] opacity-85 hidden sm:inline">
                Ref: {scan.catalogReference.name}
              </span>
            )}
            {!isBlocked && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={addingBackPhoto}
                onClick={() => backPhotoInputRef.current?.click()}
              >
                {addingBackPhoto ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5" />
                )}
                <span>{addingBackPhoto ? 'Merging...' : 'Verify back label'}</span>
              </Button>
            )}
          </div>
        </GlassCard>
      )}

      {/* Partial Result / Missing Back Panel Action Card */}
      {isBlocked && (
        <GlassCard
          {...backPhotoDropzone.dropProps}
          className={`p-5 border-2 border-amber-500/45 bg-amber-500/10 space-y-4 transition ${
            backPhotoDropzone.isDragOver ? 'border-dashed border-limebolt-400 bg-limebolt-400/15' : ''
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-[10px] font-mono uppercase tracking-wider text-amber-600 dark:text-amber-300 font-bold">
                {scan.isPartialResult ? 'Partial Result • Score Blocked' : 'Not enough data'}
              </span>
              <h2 className="text-base sm:text-lg font-display font-bold text-zinc-950 dark:text-white">
                {backPhotoDropzone.isDragOver
                  ? 'Drop back panel photo here to analyze'
                  : scan.isPartialResult
                  ? 'Showing everything read from your label — drag & drop or add the missing panel'
                  : 'Drag & drop or add a photo of the ingredients panel to unlock a score'}
              </h2>
            </div>
            <Button
              type="button"
              disabled={addingBackPhoto}
              onClick={() => backPhotoInputRef.current?.click()}
              className="shrink-0"
            >
              {addingBackPhoto ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Camera className="w-4 h-4" />
              )}
              <span>{addingBackPhoto ? 'Merging photo...' : 'Add photo'}</span>
            </Button>
          </div>

          {scan.partialSummary?.whatWasRead?.length > 0 && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-1.5 text-xs">
              <p className="font-mono font-semibold uppercase tracking-wider text-[10px] text-emerald-700 dark:text-emerald-300">
                What Was Read From Label
              </p>
              <div className="flex flex-wrap gap-1.5">
                {scan.partialSummary.whatWasRead.map((item, idx) => (
                  <span
                    key={idx}
                    className="px-2.5 py-1 rounded-lg bg-white/60 dark:bg-black/35 text-zinc-800 dark:text-zinc-200 font-medium"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(scan.missingDataReasons) && scan.missingDataReasons.length > 0 && (
            <div className="p-3.5 rounded-xl bg-black/5 dark:bg-black/35 border border-amber-500/20 space-y-2 text-xs">
              <p className="font-mono font-semibold uppercase tracking-wider text-[10px] text-amber-700 dark:text-amber-300">
                What Is Missing &amp; How to Fix It
              </p>
              <ul className="space-y-1.5 text-zinc-700 dark:text-zinc-200">
                {scan.missingDataReasons.map((m, idx) => (
                  <li key={idx}>
                    <strong>{m.missing}</strong> — {m.fix}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </GlassCard>
      )}

      {/* Main Score Header Card */}
      <GlassCard className="p-6 sm:p-7 space-y-5 relative overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            {isBlocked ? (
              <div className="px-4 py-3.5 rounded-2xl border-2 border-amber-500/45 bg-amber-500/10 flex flex-col items-center justify-center text-center shrink-0 min-w-[116px]">
                <AlertTriangle className="w-6 h-6 text-amber-500 mb-1" />
                <span className="text-[11px] font-mono font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300 leading-tight">
                  Not enough
                  <br />
                  data
                </span>
              </div>
            ) : (
              <ScoreGauge score={scan.purityScore} blocked={false} size={108} />
            )}
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-limebolt-600 dark:text-limebolt-400 font-semibold">
                  {scan.brand && !/^unknown/i.test(scan.brand) ? `${scan.brand} • ` : ''}
                  {scan.category && !/^unknown$/i.test(scan.category) ? scan.category : 'Supplement'}
                </span>
                {(currentScan.isDemoSample || currentScan.source === 'demo') && (
                  <StatusPill status="NEUTRAL">Demo sample</StatusPill>
                )}
              </div>

              {editingName ? (
                <form onSubmit={handleSaveName} className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    autoFocus
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="Enter actual product name..."
                    className="px-3 py-1.5 rounded-xl gs-glass border border-limebolt-400/50 text-base font-display font-bold text-zinc-950 dark:text-white outline-none min-w-[220px]"
                  />
                  <button
                    type="submit"
                    className="p-2 rounded-xl bg-limebolt-400 text-zinc-950 cursor-pointer"
                    aria-label="Save product name"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    className="p-2 rounded-xl gs-glass text-zinc-500 cursor-pointer"
                    aria-label="Cancel rename"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </form>
              ) : isUnknownName ? (
                <button
                  type="button"
                  onClick={startEditingName}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border-2 border-amber-400/70 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-display font-bold text-lg sm:text-xl cursor-pointer hover:bg-amber-500/20 transition"
                >
                  <span>Unknown product - tap to name it</span>
                  <Pencil className="w-4 h-4 shrink-0" />
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl sm:text-3xl font-display font-bold text-zinc-950 dark:text-white leading-tight">
                    {isUnknownName ? 'Unknown product' : effectiveName}
                  </h1>
                  <button
                    type="button"
                    onClick={startEditingName}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer transition"
                    title="Edit product name"
                    aria-label="Edit product name"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    {isUnknownName && <span className="font-medium">Edit name</span>}
                  </button>
                </div>
              )}

              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">{scan.verdict}</p>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0 self-start sm:self-center">
            {Boolean(scan.flags?.aminoSpiking || currentScan?.flags?.aminoSpiking) && (
              <div
                data-testid="high-amino-spike-stamp"
                aria-label="High Amino Spike Detected"
                className="select-none pointer-events-none px-3.5 py-2 rounded-lg border-[3px] border-red-600/90 dark:border-red-500/90 bg-red-600/10 dark:bg-red-500/15 shadow-sm transform -rotate-6 flex flex-col items-center justify-center text-center ring-1 ring-inset ring-red-600/40"
              >
                <span className="text-[11px] sm:text-xs font-mono font-black tracking-[0.14em] uppercase text-red-700 dark:text-red-400 leading-tight">
                  HIGH AMINO SPIKE
                </span>
                <span className="text-[8.5px] font-mono font-bold tracking-widest uppercase text-red-600/90 dark:text-red-300/90 mt-0.5 border-t border-red-500/40 pt-0.5">
                  NITROGEN FILLER ALERT
                </span>
              </div>
            )}
            {scan.thumbnailUrl && (
              <img
                src={scan.thumbnailUrl}
                alt={scan.name}
                className="w-20 h-24 rounded-xl object-cover border border-white/15 shrink-0 hidden sm:block"
              />
            )}
          </div>
        </div>

        {/* Action Bar */}
        <div className="pt-4 border-t border-zinc-900/10 dark:border-white/10 flex flex-wrap items-center gap-2">
          {!isBlocked && (
            <Button size="sm" variant="primary" disabled={pdfDownloading} onClick={handleDownloadPdf}>
              {pdfDownloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              <span>{pdfDownloading ? 'Generating PDF...' : 'Download PDF'}</span>
            </Button>
          )}
          <Button
            size="sm"
            variant={isSaved ? 'primary' : 'secondary'}
            onClick={() => {
              const added = toggleSavedItem(currentScan);
              addToast(added ? 'Saved to your shortlist.' : 'Removed from Saved.', 'success');
            }}
          >
            <Star className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
            <span>{isSaved ? 'Saved' : 'Save'}</span>
          </Button>
          <Button size="sm" variant="secondary" onClick={() => navigate(`/compare?left=${encodeURIComponent(scan.id)}`)}>
            <GitCompare className="w-3.5 h-3.5" />
            <span>Compare</span>
          </Button>
          <Button size="sm" variant={editDetailsOpen ? 'primary' : 'secondary'} onClick={openEditDetails}>
            <Edit3 className="w-3.5 h-3.5" />
            <span>Edit Details</span>
          </Button>
          <Button size="sm" variant="secondary" onClick={handleShareImage}>
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Share Card</span>
          </Button>
          <Button size="sm" variant="secondary" onClick={handleShareLink}>
            <Share2 className="w-3.5 h-3.5" />
            <span>Copy Link</span>
          </Button>
          {isBlocked && (
            <Button size="sm" variant="secondary" disabled={pdfDownloading} onClick={handleDownloadPdf}>
              {pdfDownloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              <span>{pdfDownloading ? 'Generating PDF...' : 'Download PDF'}</span>
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => setPrintOpen(true)}>
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </Button>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => navigate('/scan')}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Scan Another</span>
          </Button>
        </div>

        {/* Inline Error Notice */}
        {actionError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-700 dark:text-red-200 flex items-center justify-between gap-2"
          >
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError('')} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Inline Edit Details & Re-analyze Drawer */}
        {editDetailsOpen && (
          <form
            onSubmit={handleReanalyze}
            className="p-4 sm:p-5 rounded-2xl bg-black/5 dark:bg-white/[0.03] border border-emerald-500/30 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Edit Product Details &amp; Re-Analyze
              </span>
              <button
                type="button"
                onClick={() => setEditDetailsOpen(false)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                aria-label="Close edit drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">Product Name</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Enter product name"
                  className="w-full px-3 py-2 rounded-xl gs-glass text-zinc-950 dark:text-white outline-none"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">Brand</label>
                <input
                  type="text"
                  value={editBrand}
                  onChange={(e) => setEditBrand(e.target.value)}
                  placeholder="Enter brand"
                  className="w-full px-3 py-2 rounded-xl gs-glass text-zinc-950 dark:text-white outline-none"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">Category</label>
                <input
                  type="text"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  placeholder="Supplement"
                  className="w-full px-3 py-2 rounded-xl gs-glass text-zinc-950 dark:text-white outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">
                Ingredients List (Comma-separated)
              </label>
              <textarea
                rows={3}
                value={editIngredients}
                onChange={(e) => setEditIngredients(e.target.value)}
                className="w-full p-3 rounded-xl gs-glass font-mono text-xs text-zinc-950 dark:text-emerald-200 outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditDetailsOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={reanalyzing}>
                {reanalyzing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{reanalyzing ? 'Re-analyzing...' : 'Re-analyze'}</span>
              </Button>
            </div>
          </form>
        )}
      </GlassCard>

      {/* Main USP Highlight: WADA 2026 Compliance Screen */}
      <GlassCard
        data-testid="wada-usp-card"
        className={`p-5 sm:p-6 border-2 space-y-4 ${
          wadaInfo.status === 'WADA_PROHIBITED'
            ? 'border-red-500/60 bg-red-500/10'
            : wadaInfo.status === 'POTENTIALLY_PROHIBITED_RISK'
            ? 'border-amber-500/50 bg-amber-500/10'
            : wadaInfo.status === 'INGREDIENTS_UNAVAILABLE'
            ? 'border-zinc-400/50 dark:border-white/20 bg-zinc-500/5'
            : 'border-emerald-500/45 bg-emerald-500/10'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                <ShieldCheck className="w-4 h-4 text-limebolt-500" />
                <span>WADA 2026 Anti-Doping Screen</span>
              </span>
              <StatusPill
                status={
                  wadaInfo.status === 'WADA_PROHIBITED'
                    ? 'BANNED'
                    : wadaInfo.status === 'POTENTIALLY_PROHIBITED_RISK'
                    ? 'CAUTION'
                    : wadaInfo.status === 'INGREDIENTS_UNAVAILABLE'
                    ? 'UNRECOGNIZED'
                    : 'SAFE'
                }
              >
                {wadaInfo.badgeLabel}
              </StatusPill>
            </div>
            <h2 className="text-base sm:text-lg font-display font-bold text-zinc-950 dark:text-white">
              {wadaInfo.headline}
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
              {wadaInfo.subtext}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-black/5 dark:bg-white/5 font-mono text-[10px] text-zinc-500 dark:text-zinc-400 shrink-0">
            {wadaInfo.listVersion || 'WADA 2026 List'}
          </span>
        </div>

        {wadaInfo.prohibitedMatches?.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {wadaInfo.prohibitedMatches.map((m, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-red-950/25 dark:bg-red-950/40 border border-red-500/40 text-xs space-y-1.5"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusPill status="BANNED">{m.name}</StatusPill>
                  {m.wadaCode && (
                    <span className="px-2 py-0.5 rounded bg-red-500/20 text-red-700 dark:text-red-200 font-mono text-[10px] font-bold">
                      WADA {m.wadaCode}
                    </span>
                  )}
                  {m.prohibitedScope && (
                    <span className="text-[10px] font-mono text-red-600 dark:text-red-300">
                      • {m.prohibitedScope}
                    </span>
                  )}
                </div>
                <p className="text-zinc-700 dark:text-red-100/90 leading-snug">{m.whyProblem}</p>
              </div>
            ))}
          </div>
        )}

        {wadaInfo.riskMatches?.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {wadaInfo.riskMatches.map((r, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-1"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusPill status="CAUTION">{r.name}</StatusPill>
                  {r.category && (
                    <span className="text-[10px] font-mono text-amber-700 dark:text-amber-300">
                      {r.category}
                    </span>
                  )}
                </div>
                <p className="text-zinc-700 dark:text-zinc-200 leading-snug">{r.whyProblem}</p>
              </div>
            ))}
          </div>
        )}

        {wadaInfo.monitoringNotices?.length > 0 && (
          <div className="p-3 rounded-xl bg-black/5 dark:bg-white/[0.04] border border-zinc-900/10 dark:border-white/10 space-y-1.5 text-xs">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              WADA 2026 Monitoring Program &amp; Exceptions (Not Prohibited)
            </p>
            <ul className="space-y-1 text-zinc-600 dark:text-zinc-300">
              {wadaInfo.monitoringNotices.map((mon, idx) => (
                <li key={idx}>
                  <strong className="text-zinc-900 dark:text-white">{mon.name}</strong> ({mon.wadaStatus}): {mon.note}
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
          {wadaInfo.disclaimer || STANDARD_DISCLAIMER}
        </p>
      </GlassCard>

      {/* Contamination Risk Warning (yellow/amber banner when contamination-risk botanicals/claims detected) */}
      {scan.contaminationRisksDetected?.length > 0 && (
        <GlassCard className="p-4 border border-amber-500/45 bg-amber-500/10 space-y-2">
          <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-semibold text-xs uppercase tracking-wider font-mono">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Contamination Risk Notice ({scan.contaminationRisksDetected.length})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {scan.contaminationRisksDetected.map((c, i) => (
              <div key={i} className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs">
                <StatusPill status="CAUTION">{c.name || c.substance}</StatusPill>
                <p className="mt-1 text-zinc-700 dark:text-zinc-200">{c.whyProblem || c.category}</p>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* 4-Card Clinical Audit KPI Strip */}
      {(ingredientsAnalyzed || scan.hasAnyNutrition || !isBlocked) && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <GlassCard className="p-4 space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              Ingredients Audited
            </span>
            <div className="text-xl font-display font-bold text-zinc-950 dark:text-white">
              {allIngItems.length}
            </div>
            <div className="flex flex-wrap gap-1 text-[10px] font-mono">
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
                {ingCounts.safe} Safe
              </span>
              {ingCounts.flagged > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300">
                  {ingCounts.flagged} Flagged
                </span>
              )}
              {ingCounts.banned > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-600 dark:text-red-300">
                  {ingCounts.banned} Banned
                </span>
              )}
            </div>
          </GlassCard>

          <GlassCard className="p-4 space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              Protein Integrity
            </span>
            <div className="text-xl font-display font-bold text-zinc-950 dark:text-white">
              {scan.claimedProtein || 'Unknown'}
            </div>
            <p className={`text-[11px] font-mono ${scan.flags?.aminoSpiking ? 'text-red-500 font-semibold' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {scan.flags?.aminoSpiking
                ? `Spiking risk (${scan.actualProtein || 'diluted'})`
                : scan.actualProtein && scan.actualProtein !== 'Unknown'
                ? scan.actualProtein
                : 'No spiking pattern detected'}
            </p>
          </GlassCard>

          <GlassCard className="p-4 space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              WADA 2026 Screen
            </span>
            <div
              className={`text-xl font-display font-bold ${
                wadaInfo.status === 'WADA_PROHIBITED'
                  ? 'text-red-500'
                  : wadaInfo.status === 'INGREDIENTS_UNAVAILABLE' || wadaInfo.status === 'POTENTIALLY_PROHIBITED_RISK'
                  ? 'text-amber-500'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {wadaInfo.status === 'WADA_PROHIBITED'
                ? `${wadaInfo.prohibitedMatches?.length || 1} Banned`
                : wadaInfo.status === 'INGREDIENTS_UNAVAILABLE'
                ? 'Unverified'
                : wadaInfo.status === 'POTENTIALLY_PROHIBITED_RISK'
                ? 'Caution'
                : 'No Bans Found'}
            </div>
            <p className="text-[11px] font-mono text-zinc-500">
              {wadaInfo.status === 'INGREDIENTS_UNAVAILABLE'
                ? 'Ingredients unavailable'
                : wadaInfo.status === 'POTENTIALLY_PROHIBITED_RISK'
                ? `${wadaInfo.riskMatches?.length || 1} risk flag(s)`
                : wadaInfo.status === 'WADA_PROHIBITED'
                ? 'WADA 2026 Prohibited'
                : '0 prohibited compounds'}
            </p>
          </GlassCard>

          <GlassCard className="p-4 space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              Nutrition &amp; Sweeteners
            </span>
            <div className="text-xl font-display font-bold text-zinc-950 dark:text-white">
              {scan.sugar && scan.sugar !== 'Unknown' ? `${scan.sugar} Sugar` : 'Unknown'}
            </div>
            <p className="text-[11px] font-mono text-zinc-500">
              {proteinDensityPct != null
                ? `${proteinDensityPct}% protein density`
                : `${scan.flags?.fillerCount || 0} cautions / fillers`}
            </p>
          </GlassCard>
        </div>
      )}

      {/* Allergens & Printed Warnings Card */}
      {((scan.allergens?.length || 0) > 0 || (scan.warnings?.length || 0) > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {scan.allergens?.length > 0 && (
            <GlassCard className="p-4 border border-amber-500/35 bg-amber-500/5 space-y-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-amber-600 dark:text-amber-300 font-bold">
                Allergens Disclosed on Pack
              </span>
              <div className="flex flex-wrap gap-1.5">
                {scan.allergens.map((al, i) => (
                  <StatusPill key={i} status="CAUTION">{al}</StatusPill>
                ))}
              </div>
            </GlassCard>
          )}
          {scan.warnings?.length > 0 && (
            <GlassCard className="p-4 border border-zinc-900/10 dark:border-white/10 space-y-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 font-bold">
                Printed Advisory Warnings
              </span>
              <ul className="space-y-1 text-xs text-zinc-700 dark:text-zinc-300">
                {scan.warnings.map((w, i) => (
                  <li key={i}>• {w}</li>
                ))}
              </ul>
            </GlassCard>
          )}
        </div>
      )}

      {/* Alerts: Profile Warnings, Combination Stacking & Claims */}
      {(scan.personalizationAlerts?.length > 0 ||
        scan.combinationAlerts?.length > 0 ||
        scan.claimChecks?.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {scan.personalizationAlerts?.length > 0 && (
            <GlassCard className="p-5 border border-red-500/35 space-y-2.5">
              <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-red-500">
                Personal Health Profile Warnings
              </h3>
              {scan.personalizationAlerts.map((a, i) => (
                <div key={i} className="p-3 rounded-xl bg-red-500/10 text-xs space-y-1">
                  <p className="font-bold text-zinc-950 dark:text-white">{a.title}</p>
                  <p className="text-zinc-600 dark:text-zinc-300">{a.detail}</p>
                </div>
              ))}
            </GlassCard>
          )}

          {scan.combinationAlerts?.length > 0 && (
            <GlassCard className="p-5 border border-orange-500/35 space-y-2.5">
              <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-orange-500">
                Stacking &amp; Combination Risk Cards
              </h3>
              {scan.combinationAlerts.map((c, i) => (
                <div key={i} className="p-3 rounded-xl bg-orange-500/10 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-zinc-950 dark:text-white">{c.title}</span>
                    <StatusPill status={c.severity} />
                  </div>
                  <p className="text-zinc-600 dark:text-zinc-300">{c.detail}</p>
                </div>
              ))}
            </GlassCard>
          )}

          {scan.claimChecks?.length > 0 && (
            <GlassCard className="p-5 md:col-span-2 space-y-3">
              <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-zinc-500">
                Marketing Claim vs. Ingredient Reality
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {scan.claimChecks.map((chk, i) => (
                  <div key={i} className="p-3.5 rounded-xl bg-zinc-900/5 dark:bg-white/5 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-950 dark:text-white">{chk.claim}</span>
                      <StatusPill
                        status={
                          chk.verdict === 'VERIFIED'
                            ? 'SAFE'
                            : chk.verdict === 'MISLEADING'
                            ? 'BANNED'
                            : 'CAUTION'
                        }
                      >
                        {chk.verdict}
                      </StatusPill>
                    </div>
                    <p className="text-zinc-600 dark:text-zinc-400">{chk.explanation}</p>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}
        </div>
      )}

      {/* Middle Grid: Nutrition Facts & Why This Score / Missing Details */}
      {(showNutritionBlock || hasWhyBreakdown) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {showNutritionBlock && (
            <GlassCard className={`${hasWhyBreakdown ? 'lg:col-span-5' : 'lg:col-span-12'} p-5 space-y-3`}>
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-display font-bold text-zinc-950 dark:text-white">Nutrition Snapshot</h3>
                  <p className="text-[11px] font-mono text-zinc-500">
                    {basis === 'per_100g' ? 'Per 100g standardized' : `Serving: ${scan.servingSize || 'Unknown'}`}
                  </p>
                </div>
                <div className="inline-flex rounded-xl bg-zinc-900/5 dark:bg-white/5 p-0.5 text-[10px] font-mono">
                  <button
                    type="button"
                    onClick={() => setBasis('per_serving')}
                    className={`px-2 py-1 rounded-lg cursor-pointer ${basis === 'per_serving' ? 'bg-limebolt-400 text-zinc-950 font-semibold' : ''}`}
                  >
                    Serving
                  </button>
                  <button
                    type="button"
                    onClick={() => setBasis('per_100g')}
                    className={`px-2 py-1 rounded-lg cursor-pointer ${basis === 'per_100g' ? 'bg-limebolt-400 text-zinc-950 font-semibold' : ''}`}
                  >
                    100g
                  </button>
                </div>
              </div>
              <div className="divide-y divide-zinc-900/10 dark:divide-white/10 text-xs">
                {[
                  ['Serving Size', scan.servingSize || 'Unknown'],
                  ...(scan.servingsPerContainer != null
                    ? [['Servings / Pack', String(scan.servingsPerContainer)]]
                    : []),
                  ['Calories', fmtMacro(scan.calories, ' kcal')],
                  ['Protein', fmtMacro(scan.claimedProtein)],
                  ['Total Carbs', fmtMacro(scan.carbs)],
                  ['Sugars', fmtMacro(scan.sugar)],
                  ['Total Fat', fmtMacro(scan.fat)],
                  ['Caffeine', fmtMacro(scan.caffeine, 'mg')],
                ].map(([k, v]) => (
                  <div key={k} className="py-2 flex items-center justify-between">
                    <span className="text-zinc-600 dark:text-zinc-400">{k}</span>
                    <span className="font-mono font-semibold text-zinc-950 dark:text-white">{v}</span>
                  </div>
                ))}
              </div>

              {proteinDensityPct != null && (
                <div className="pt-2 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-zinc-500">Protein per Scoop Ratio</span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {proteinDensityPct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-zinc-200 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-lime-400"
                      style={{ width: `${proteinDensityPct}%` }}
                    />
                  </div>
                </div>
              )}

              {Array.isArray(scan.nutritionRows) && scan.nutritionRows.length > 0 && (
                <div className="pt-3 border-t border-zinc-900/10 dark:border-white/10 space-y-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    Additional Panel Rows Read ({scan.nutritionRows.length})
                  </span>
                  <div className="divide-y divide-zinc-900/5 dark:divide-white/5 text-[11px] max-h-44 overflow-y-auto">
                    {scan.nutritionRows.map((row, idx) => (
                      <div key={idx} className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-zinc-600 dark:text-zinc-400 truncate">{row.nutrient}</span>
                        <span className="font-mono text-zinc-900 dark:text-zinc-200 shrink-0">
                          {row.amount != null ? `${row.amount}${row.unit || ''}` : row.unit || 'Listed'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </GlassCard>
          )}

          {hasWhyBreakdown && (
            <GlassCard className={`${showNutritionBlock ? 'lg:col-span-7' : 'lg:col-span-12'} p-5 space-y-3`}>
              <h3 className="text-sm font-display font-bold flex items-center gap-2 text-zinc-950 dark:text-white">
                <BarChart3 className="w-4 h-4 text-limebolt-500" />
                <span>{isBlocked ? 'Score & Data Audit Breakdown' : 'Why This Score'}</span>
              </h3>
              {scan.whyThisScore?.length > 0 ? (
                <div className="divide-y divide-zinc-900/10 dark:divide-white/10 text-xs">
                  {scan.whyThisScore.map((item, idx) => {
                    const imp = Number(item.impact || 0);
                    return (
                      <div key={idx} className="py-2 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-zinc-800 dark:text-zinc-200">{item.label}</p>
                          {item.detail && <p className="text-[11px] text-zinc-500">{item.detail}</p>}
                        </div>
                        {imp !== 0 && (
                          <span className={`font-mono font-semibold shrink-0 ${imp > 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                            {imp > 0 ? `+${imp}` : imp} pts
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-zinc-500">Clean profile with no negative score deductions triggered.</p>
              )}
            </GlassCard>
          )}
        </div>
      )}

      {/* Ingredients Breakdown (hidden when zero ingredients were read) */}
      {(scan.ingredientsList?.length || 0) > 0 && (
        <GlassCard className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-display font-bold text-zinc-950 dark:text-white">
                Ingredient Assay Breakdown ({scan.ingredientsList?.length || 0})
              </h3>
              <p className="text-xs text-zinc-500">
                Each printed ingredient screened against dictionary roles, WADA bans, and spiking markers.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
              {[
                ['all', `All (${allIngItems.length})`],
                ['safe', `Safe (${ingCounts.safe})`],
                ['flagged', `Caution / Avoid (${ingCounts.flagged})`],
                ['banned', `Banned (${ingCounts.banned})`],
              ].map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setFilter(val)}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                    filter === val ? 'bg-limebolt-400 text-zinc-950 font-semibold' : 'gs-glass text-zinc-500'
                  }`}
                >
                  {lbl}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setExpandAllReasons((v) => !v)}
                className="px-2.5 py-1 rounded-lg gs-glass text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
              >
                {expandAllReasons ? 'Compact' : 'Show Reasons'}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-900/10 dark:border-white/10">
            {filteredIngredients.length === 0 ? (
              <p className="p-5 text-center text-xs text-zinc-500">
                No ingredients found in this filter view.
              </p>
            ) : (
              filteredIngredients.map((ing, idx) => (
                <IngredientRow
                  key={idx}
                  index={idx}
                  name={ing.name || ing.raw}
                  status={ing.badge || (ing.mlClass === 'banned_wada' ? 'BANNED' : ing.mlClass === 'harmful' ? 'AVOID' : ing.mlClass === 'neutral' ? 'CAUTION' : 'SAFE')}
                  unrecognized={ing.unrecognized}
                  reason={ing.reason}
                  defaultExpanded={expandAllReasons}
                />
              ))
            )}
          </div>
        </GlassCard>
      )}

      {/* Smart Swap Carousel */}
      {swaps?.triggered && swaps?.items?.length > 0 && (
        <GlassCard className="p-5 sm:p-6 border border-emerald-500/35 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-500" />
              <h3 className="text-base font-display font-bold text-zinc-950 dark:text-white">
                Smart Swap — Cleaner Alternatives
              </h3>
            </div>
            <StatusPill status="NEUTRAL">Sample Catalog Reference</StatusPill>
          </div>
          {swaps.reason && <p className="text-xs text-zinc-600 dark:text-zinc-400">{swaps.reason}</p>}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 overflow-x-auto">
            {swaps.items.map((alt) => (
              <div key={alt.id} className="p-4 rounded-xl bg-zinc-900/5 dark:bg-white/5 border border-emerald-500/25 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase text-emerald-500 font-semibold">{alt.brand}</span>
                    <StatusPill status="SAFE">{alt.purityScore}/100</StatusPill>
                  </div>
                  <p className="text-sm font-display font-bold text-zinc-950 dark:text-white">{alt.name}</p>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">{alt.whyCleaner}</p>
                </div>
                {alt.storeSearchUrl && (
                  <a
                    href={alt.storeSearchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-300 text-xs font-semibold"
                  >
                    <span>Find Store Listing</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* Collapsible Scan Details Panel (all technical diagnostics live here) */}
      <GlassCard className="overflow-hidden">
        <button
          type="button"
          onClick={() => setDebugOpen((v) => {
            if (!v && !mlHealth?.online) refreshMlHealth?.();
            return !v;
          })}
          className="w-full p-4 flex items-center justify-between text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-limebolt-500" />
            <span>Scan details</span>
          </span>
          {debugOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        {debugOpen && (
          <div className="p-4 pt-0 space-y-3 border-t border-zinc-900/10 dark:border-white/10 text-xs">
            <div className="flex flex-wrap items-center gap-2 pt-3">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-[11px] border ${
                  apiHealth?.online
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/35 text-rose-600 dark:text-rose-300'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${apiHealth?.online ? 'bg-emerald-500' : 'bg-rose-500'}`}
                />
                API (/api/health): {apiHealth?.online ? 'Online' : 'Offline'}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-[11px] border ${
                  mlHealth?.online
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
                    : 'bg-amber-500/10 border-amber-500/35 text-amber-600 dark:text-amber-300'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${mlHealth?.online ? 'bg-emerald-500' : 'bg-amber-500'}`}
                />
                ML Service: {scan.mlPowered ? 'Online (ML Scorer Used)' : mlHealth?.online ? 'Online' : 'Fallback Scorer'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 font-mono text-[11px]">
              <div className="p-3 rounded-xl bg-zinc-900/5 dark:bg-white/5">
                Engine: {scan.debugInfo?.engineUsed || scan.ocrEngineUsed || 'tesseract.js'}
                {(scan.debugInfo?.chosenModel || scan.debugInfo?.modelUsed || scan.ocrMeta?.modelUsed || apiHealth?.chosenModel)
                  ? ` (Model: ${scan.debugInfo?.chosenModel || scan.debugInfo?.modelUsed || scan.ocrMeta?.modelUsed || apiHealth?.chosenModel})`
                  : ''}
              </div>
              <div className="p-3 rounded-xl bg-zinc-900/5 dark:bg-white/5">
                Confidence: {scan.ocrMeta?.confidence ?? 'Unknown'}%
              </div>
              <div className="p-3 rounded-xl bg-zinc-900/5 dark:bg-white/5">
                Match rate:{' '}
                {typeof scan.ocrMeta?.matchRate === 'number'
                  ? `${scan.ocrMeta.matchRate}%`
                  : `${scan.ocrMeta?.recognizedCount ?? 0}/${(scan.ingredientsList || []).length} matched`}
              </div>
              <div className="p-3 rounded-xl bg-zinc-900/5 dark:bg-white/5">
                Name source: {effectiveNameSource}
              </div>
            </div>
            {(scan.ocrFallbackNotice ||
              scan.ocrFallbackCode ||
              scan.debugInfo?.rawExtractionJson?.fallbackReason ||
              scan.debugInfo?.rawExtractionJson?.fallbackErrorCode ||
              apiHealth?.geminiTest) && (
              <div className="space-y-1.5">
                {(scan.ocrFallbackNotice ||
                  scan.ocrFallbackCode ||
                  scan.debugInfo?.rawExtractionJson?.fallbackReason ||
                  scan.debugInfo?.rawExtractionJson?.fallbackErrorCode ||
                  scan.debugInfo?.rawExtractionJson?.lookupFailureReason) && (
                  <div className="p-3 rounded-xl bg-zinc-900/5 dark:bg-white/5 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                    Fallback reason:{' '}
                    {scan.ocrFallbackNotice ||
                      scan.debugInfo?.rawExtractionJson?.fallbackReason ||
                      scan.debugInfo?.rawExtractionJson?.lookupFailureReason ||
                      scan.ocrFallbackCode ||
                      scan.debugInfo?.rawExtractionJson?.fallbackErrorCode}
                  </div>
                )}
                {apiHealth?.geminiTest && (
                  <div className="p-3 rounded-xl bg-zinc-900/5 dark:bg-white/5 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                    Gemini smoke test (/api/scan/gemini-test): ok={String(apiHealth.geminiTest.ok)} | model=
                    {apiHealth.geminiTest.model || 'none'} | latency={apiHealth.geminiTest.latencyMs}ms | reason=
                    {apiHealth.geminiTest.reason}
                  </div>
                )}
              </div>
            )}
            <div className="p-3 rounded-xl bg-zinc-900/5 dark:bg-white/5 font-mono text-[11px]">
              Rules triggered: {scan.debugInfo?.rulesTriggered?.join(', ') || 'BASE'}
            </div>
            <pre className="p-3 rounded-xl bg-zinc-900/10 dark:bg-black/60 font-mono text-[10px] overflow-x-auto max-h-56">
              {JSON.stringify(scan.debugInfo?.rawExtractionJson || { rawText: scan.rawText }, null, 2)}
            </pre>
          </div>
        )}
      </GlassCard>

      <p className="text-center text-xs text-zinc-500">{scan.disclaimer || STANDARD_DISCLAIMER}</p>

      {printOpen && (
        <Suspense fallback={null}>
          <ClinicalAuditReport
            isOpen={printOpen}
            onClose={() => setPrintOpen(false)}
            scanResult={currentScan}
            userEmail={user?.email || null}
          />
        </Suspense>
      )}
    </div>
  );
}

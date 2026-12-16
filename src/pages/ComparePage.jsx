import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Plus,
  Trash2,
  Trophy,
  Search,
  GitCompare,
  Upload,
  Camera,
  Loader2,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import {
  getInitialScoredCatalogSample,
  getScoredSupplementCatalog,
  findScoredCatalogProductById,
} from '../scan/analyzer';
import { analyzeUploadedLabelDirect } from '../scan/pipeline';
import {
  Button,
  GlassCard,
  SectionHeader,
  ScoreGauge,
  StatusPill,
} from '../components/ui/Primitives';
import { extractDroppedImageFiles } from '../utils/dragDrop';

const COMPARE_PROFILE_FILTERS = [
  { id: 'high_protein', label: 'High Protein (≥20g)' },
  { id: 'wada_tested', label: 'WADA Tested Athlete' },
  { id: 'zero_spiking', label: 'Zero Amino-Spiking' },
  { id: 'low_sugar', label: 'Low Sugar (≤3g)' },
  { id: 'no_artificial', label: 'No Artificial Sweeteners' },
  { id: 'dairy_free', label: 'Dairy-Free' },
  { id: 'vegan', label: 'Vegan' },
  { id: 'gluten_free', label: 'Gluten-Free' },
];

function evaluateProfileFit(item, activeFilters = []) {
  if (!item || activeFilters.length === 0) return { fits: true, failures: [] };
  const failures = [];
  const proteinG = parseNum(item.claimedProtein ?? item.proteinG);
  const sugarG = parseNum(item.sugar);
  const ingsText = (item.ingredientsList || []).map((i) => i.name || i.raw || '').join(' ').toLowerCase();
  const allergensText = (item.allergens || []).join(' ').toLowerCase();

  if (activeFilters.includes('high_protein') && (proteinG == null || proteinG < 20)) {
    failures.push('Protein <20g');
  }
  if (
    activeFilters.includes('wada_tested') &&
    (item.flags?.bannedSubstances ||
      item.wadaStatus?.status === 'WADA_PROHIBITED' ||
      item.wadaStatus?.status === 'POTENTIALLY_PROHIBITED_RISK' ||
      item.wadaStatus?.status === 'INGREDIENTS_UNAVAILABLE')
  ) {
    failures.push('WADA unverified/risk');
  }
  if (activeFilters.includes('zero_spiking') && item.flags?.aminoSpiking) {
    failures.push('Amino-spiking detected');
  }
  if (activeFilters.includes('low_sugar') && sugarG != null && sugarG > 3) {
    failures.push(`Sugar ${sugarG}g > 3g`);
  }
  if (
    activeFilters.includes('no_artificial') &&
    /\b(?:sucralose|acesulfame|aspartame|saccharin|neotame)\b/.test(ingsText)
  ) {
    failures.push('Artificial sweeteners');
  }
  if (
    activeFilters.includes('dairy_free') &&
    (/\b(?:whey|casein|milk|lactose|caseinate)\b/.test(ingsText) || /\bmilk\b/.test(allergensText))
  ) {
    failures.push('Contains dairy');
  }
  if (
    activeFilters.includes('vegan') &&
    /\b(?:whey|casein|milk|egg|collagen|gelatin|fish)\b/.test(`${ingsText} ${allergensText}`)
  ) {
    failures.push('Non-vegan source');
  }
  if (
    activeFilters.includes('gluten_free') &&
    /\b(?:wheat|gluten|barley|rye)\b/.test(`${ingsText} ${allergensText}`)
  ) {
    failures.push('Contains gluten');
  }
  return { fits: failures.length === 0, failures };
}

function readFilesAsDataUrls(fileList) {
  const arr = Array.from(fileList || []).filter((f) => f?.type?.startsWith('image/')).slice(0, 3);
  return Promise.all(
    arr.map(
      (file) =>
        new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result);
          r.onerror = () => reject(new Error('Failed to read selected photo.'));
          r.readAsDataURL(file);
        })
    )
  );
}

function parseNum(v) {
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  const str = String(v ?? '').trim();
  if (!str || /^unknown$/i.test(str) || /^n\/?a$/i.test(str)) return null;
  const m = str.match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : null;
}

function getCostPerGramProtein(item, enteredPrice) {
  const price = enteredPrice !== undefined && enteredPrice !== '' ? parseNum(enteredPrice) : parseNum(item?.priceINR);
  const prot = parseNum(item?.claimedProtein ?? item?.proteinG);
  const servG = parseNum(item?.servingSize ?? item?.servingSizeG);
  if (!price || price <= 0 || !prot || prot <= 0) return 'Unknown';
  const estServings = servG && servG >= 15 ? Math.max(15, Math.round(1000 / servG)) : 30;
  const costPerGram = price / (estServings * prot);
  return `₹${costPerGram.toFixed(2)}/g`;
}

export default function ComparePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { scanHistory, savedItems, findScanById, addScanToHistory } = useStore();
  const { addToast } = useToast();
  const [catalog, setCatalog] = useState(() => getInitialScoredCatalogSample(2));

  useEffect(() => {
    const tid = setTimeout(() => {
      setCatalog(getScoredSupplementCatalog());
    }, 60);
    return () => clearTimeout(tid);
  }, []);

  const pool = useMemo(() => {
    const merged = [...scanHistory, ...savedItems, ...catalog];
    const seen = new Set();
    return merged.filter((x) => {
      const key = x.id || x.name;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [scanHistory, savedItems, catalog]);

  const leftParamId = params.get('left');
  const initialLeft =
    (leftParamId ? findScanById(leftParamId) || findScoredCatalogProductById(leftParamId) : null) ||
    pool[0] ||
    null;
  const rightParamId = params.get('right');
  const explicitRight = rightParamId
    ? findScanById(rightParamId) || findScoredCatalogProductById(rightParamId) || pool.find((p) => p.id === rightParamId)
    : null;
  const initialRight =
    explicitRight || pool.find((p) => p.id !== initialLeft?.id) || pool[1] || null;

  const [slots, setSlots] = useState([initialLeft, initialRight]);
  const [priceOverrides, setPriceOverrides] = useState({});
  const [pickerIdx, setPickerIdx] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilters, setActiveFilters] = useState(['wada_tested', 'zero_spiking']);
  const [scanningSlot, setScanningSlot] = useState(null);
  const [scanningText, setScanningText] = useState('');
  const [compareError, setCompareError] = useState('');
  const [cameraSlotIdx, setCameraSlotIdx] = useState(null);
  const [dragOverSlotIdx, setDragOverSlotIdx] = useState(null);

  const uploadRefs = useRef({});
  const videoRef = useRef(null);
  const camStreamRef = useRef(null);

  const stopCompareCamera = () => {
    if (camStreamRef.current) {
      camStreamRef.current.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
    }
    setCameraSlotIdx(null);
  };

  useEffect(() => {
    return () => {
      if (camStreamRef.current) {
        camStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const openCompareCamera = async (slotIdx) => {
    setCompareError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      camStreamRef.current = stream;
      setCameraSlotIdx(slotIdx);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setCompareError('Camera permission denied. Use Upload Photo(s) instead.');
    }
  };

  const handlePhotoAnalyzeForSlot = async (slotIdx, dataUrls) => {
    if (!dataUrls?.length) return;
    setCompareError('');
    setScanningSlot(slotIdx);
    setScanningText('Reading product label...');
    try {
      const profilePayload = {
        drug_tested_athlete: activeFilters.includes('wada_tested'),
        vegan: activeFilters.includes('vegan'),
        diabetic: activeFilters.includes('low_sugar'),
        allergies: [
          ...(activeFilters.includes('dairy_free') ? ['Milk'] : []),
          ...(activeFilters.includes('gluten_free') ? ['Gluten'] : []),
        ],
      };
      const result = await analyzeUploadedLabelDirect({
        files: dataUrls,
        healthProfile: profilePayload,
        onStageChange: (_stage, msg) => setScanningText(msg || 'Analyzing ingredients & ML spiking...'),
      });
      addScanToHistory?.(result);
      setSlots((prev) => prev.map((s, i) => (i === slotIdx ? result : s)));
      addToast?.(`Scanned ${result.name || 'product'} into Compare slot ${slotIdx + 1}.`, 'success');
    } catch (err) {
      setCompareError(err?.message || 'Could not scan photo cleanly. Try clearer lighting.');
    } finally {
      setScanningSlot(null);
      setScanningText('');
    }
  };

  const snapCompareCamera = async () => {
    if (!videoRef.current || !videoRef.current.videoWidth || cameraSlotIdx === null) return;
    const c = document.createElement('canvas');
    c.width = videoRef.current.videoWidth;
    c.height = videoRef.current.videoHeight;
    c.getContext('2d').drawImage(videoRef.current, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/jpeg', 0.88);
    const targetIdx = cameraSlotIdx;
    stopCompareCamera();
    await handlePhotoAnalyzeForSlot(targetIdx, [dataUrl]);
  };

  // Keep slot records synchronized with Store (e.g. if product was renamed in History/Result)
  const resolvedSlots = useMemo(
    () =>
      slots.map((s) => {
        if (!s) return null;
        return pool.find((p) => (p.id || p.name) === (s.id || s.name)) || s;
      }),
    [slots, pool]
  );

  const addThirdColumn = () => {
    if (slots.length >= 3) return;
    setSlots((s) => [...s, null]);
  };

  const removeColumn = (idx) => {
    if (slots.length <= 2) {
      setSlots((s) => s.map((item, i) => (i === idx ? null : item)));
    } else {
      setSlots((s) => s.filter((_, i) => i !== idx));
    }
  };

  const winner = useMemo(() => {
    const valid = resolvedSlots
      .map((item, idx) => ({ item, idx, fit: evaluateProfileFit(item, activeFilters) }))
      .filter((x) => x.item && typeof x.item.purityScore === 'number');
    if (valid.length < 2) return null;
    valid.sort((a, b) => {
      const banA = a.item.flags?.bannedSubstances ? 1 : 0;
      const banB = b.item.flags?.bannedSubstances ? 1 : 0;
      if (banA !== banB) return banA - banB;
      const spkA = a.item.flags?.aminoSpiking ? 1 : 0;
      const spkB = b.item.flags?.aminoSpiking ? 1 : 0;
      if (spkA !== spkB) return spkA - spkB;
      const fitA = a.fit.fits ? 0 : 1;
      const fitB = b.fit.fits ? 0 : 1;
      if (fitA !== fitB) return fitA - fitB;
      return b.item.purityScore - a.item.purityScore;
    });
    const best = valid[0];
    const runner = valid[1];
    const reasons = [
      `Higher purity score (${best.item.purityScore}/100 vs ${runner.item.purityScore}/100).`,
      best.item.flags?.bannedSubstances
        ? 'Caution: WADA banned flag present.'
        : 'Zero WADA banned substances flagged.',
      best.item.flags?.aminoSpiking
        ? 'Amino-spiking indicator triggered.'
        : 'Low amino-spiking probability with cleaner protein fraction.',
    ];
    if (activeFilters.length > 0) {
      reasons.push(
        best.fit.fits
          ? `Matches all ${activeFilters.length} selected safety/diet filters.`
          : `Profile notes: ${best.fit.failures.join(', ')}.`
      );
    }
    return { idx: best.idx, item: best.item, reasons };
  }, [resolvedSlots, activeFilters]);

  const filteredPool = pool.filter((p) =>
    `${p.name} ${p.brand} ${p.category}`.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <SectionHeader
          eyebrow="SIDE-BY-SIDE COMPARE"
          title="Compare any two supplements"
          subtitle="Upload photos of unseen store labels, snap with camera, or pick from Saved/Catalog to run full ML amino-spiking, WADA 2026, macro, and cost/g comparisons."
        />
        {slots.length < 3 && (
          <Button variant="secondary" onClick={addThirdColumn}>
            <Plus className="w-4 h-4" />
            <span>Add 3rd Product</span>
          </Button>
        )}
      </div>

      {/* Health & Athlete Filter Toggles (ScanSafe-inspired Compare Filters) */}
      <GlassCard className="p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
            Goal &amp; Safety Filters ({activeFilters.length} active)
          </span>
          {activeFilters.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveFilters([])}
              className="text-[11px] font-mono text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {COMPARE_PROFILE_FILTERS.map((f) => {
            const on = activeFilters.includes(f.id);
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setActiveFilters((prev) =>
                    prev.includes(f.id) ? prev.filter((x) => x !== f.id) : [...prev, f.id]
                  )
                }
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition cursor-pointer ${
                  on
                    ? 'bg-limebolt-400 text-zinc-950 border-limebolt-400 font-semibold'
                    : 'gs-glass text-zinc-600 dark:text-zinc-300 hover:border-limebolt-400/40'
                }`}
              >
                {on ? '✓ ' : ''}
                {f.label}
              </button>
            );
          })}
        </div>
      </GlassCard>

      {/* Error Banner */}
      {compareError && (
        <GlassCard role="alert" className="p-4 border border-red-500/40 bg-red-500/10 flex items-center justify-between gap-3 text-xs text-red-700 dark:text-red-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
            <span>{compareError}</span>
          </div>
          <button type="button" onClick={() => setCompareError('')} className="cursor-pointer p-1">
            <X className="w-4 h-4" />
          </button>
        </GlassCard>
      )}

      {/* Inline Camera Capture Modal for Compare Slot */}
      {cameraSlotIdx !== null && (
        <GlassCard className="p-4 space-y-3 border-2 border-limebolt-400/50">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-bold uppercase text-limebolt-500">
              Snap Product {cameraSlotIdx + 1} Label
            </span>
            <Button size="sm" variant="ghost" onClick={stopCompareCamera}>
              Cancel
            </Button>
          </div>
          <div className="relative rounded-xl overflow-hidden bg-black aspect-video max-h-80 flex items-center justify-center">
            <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={snapCompareCamera}>
              <Camera className="w-4 h-4" />
              <span>Capture &amp; Analyze</span>
            </Button>
          </div>
        </GlassCard>
      )}

      {/* Winner Banner */}
      {winner && (
        <GlassCard className="p-5 border border-limebolt-400/40 bg-limebolt-400/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase text-limebolt-600 dark:text-limebolt-400">
              <Trophy className="w-4 h-4" />
              <span>Recommended Winner: {winner.item.name}</span>
            </span>
            <ul className="text-xs text-zinc-700 dark:text-zinc-300 space-y-0.5">
              {winner.reasons.map((r, i) => (
                <li key={i}>• {r}</li>
              ))}
            </ul>
          </div>
          <Button size="sm" onClick={() => navigate(`/result/${encodeURIComponent(winner.item.id)}`, { state: { scanResult: winner.item } })}>
            <span>Inspect Winner</span>
          </Button>
        </GlassCard>
      )}

      {/* Columns */}
      <div className={`grid grid-cols-1 ${resolvedSlots.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'} gap-5`}>
        {resolvedSlots.map((item, idx) => {
          const isWinner = winner?.idx === idx;
          const isSlotBusy = scanningSlot === idx;
          const key = item?.id || item?.name || `slot-${idx}`;
          const enteredPrice = priceOverrides[key] ?? (item?.priceINR ? String(item.priceINR) : '');
          const fit = evaluateProfileFit(item, activeFilters);
          const flags = {
            banned: Boolean(item?.flags?.bannedSubstances),
            spiking: Boolean(item?.flags?.aminoSpiking),
            avoidCount: (item?.ingredientsList || []).filter(
              (x) => x.badge === 'AVOID' || x.badge === 'BANNED' || x.status === 'danger'
            ).length,
          };

          const slotUploadInput = (
            <input
              ref={(el) => {
                uploadRefs.current[idx] = el;
              }}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={async (e) => {
                const picked = e.target.files;
                e.target.value = '';
                if (!picked?.length) return;
                const urls = await readFilesAsDataUrls(picked);
                await handlePhotoAnalyzeForSlot(idx, urls);
              }}
            />
          );

          return (
            <GlassCard
              key={idx}
              onDragEnter={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                setDragOverSlotIdx(idx);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                if (dragOverSlotIdx !== idx) setDragOverSlotIdx(idx);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!e.currentTarget.contains(e.relatedTarget)) {
                  setDragOverSlotIdx((prev) => (prev === idx ? null : prev));
                }
              }}
              onDrop={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragOverSlotIdx(null);
                const files = extractDroppedImageFiles(e.dataTransfer);
                if (!files.length) return;
                const urls = await readFilesAsDataUrls(files);
                await handlePhotoAnalyzeForSlot(idx, urls);
              }}
              className={`p-5 sm:p-6 space-y-5 flex flex-col justify-between relative transition ${
                dragOverSlotIdx === idx
                  ? 'border-2 border-dashed border-limebolt-400 bg-limebolt-400/10'
                  : isWinner
                  ? 'border-2 border-limebolt-400'
                  : ''
              }`}
            >
              {slotUploadInput}

              {isSlotBusy ? (
                <div className="py-16 text-center space-y-3">
                  <Loader2 className="w-8 h-8 mx-auto animate-spin text-limebolt-500" />
                  <p className="text-sm font-display font-bold text-zinc-900 dark:text-white">
                    Analyzing Product {idx + 1}...
                  </p>
                  <p className="text-xs text-zinc-500">{scanningText || 'Running OCR & ML scoring...'}</p>
                </div>
              ) : !item ? (
                <div className="py-10 px-4 rounded-2xl border-2 border-dashed border-zinc-300/70 dark:border-white/15 text-center space-y-4">
                  <GitCompare className="w-8 h-8 mx-auto text-zinc-400" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                      {dragOverSlotIdx === idx
                        ? `Drop photo to scan into Slot ${idx + 1}`
                        : `Product ${idx + 1} — Drag & drop photo here`}
                    </p>
                    <p className="text-xs text-zinc-500 max-w-xs mx-auto">
                      Drag &amp; drop or upload any unlisted supplement label photo, snap via camera, or pick a saved item.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button size="sm" onClick={() => uploadRefs.current[idx]?.click()}>
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Photo</span>
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => openCompareCamera(idx)}>
                      <Camera className="w-3.5 h-3.5" />
                      <span>Camera</span>
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setPickerIdx(idx)}>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Choose Saved</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] font-mono uppercase text-zinc-500">{item.brand} • {item.category}</span>
                        <h3 className="text-lg font-display font-bold text-zinc-950 dark:text-white leading-snug">
                          {item.name}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeColumn(idx)}
                        aria-label="Clear slot"
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-4">
                        <ScoreGauge score={item.purityScore} blocked={item.scoreBlocked} size={84} />
                        <div className="flex flex-wrap gap-1.5">
                          {isWinner && <StatusPill status="ACCENT">WINNER</StatusPill>}
                          {flags.banned ? <StatusPill status="BANNED">WADA BANNED</StatusPill> : <StatusPill status="SAFE">NO BANNED</StatusPill>}
                          {flags.spiking ? <StatusPill status="AVOID">HIGH AMINO SPIKE</StatusPill> : <StatusPill status="SAFE">NO SPIKING</StatusPill>}
                        </div>
                      </div>
                      {flags.spiking && (
                        <div className="px-2.5 py-1 rounded border-2 border-red-600/85 bg-red-600/10 text-[10px] font-mono font-black uppercase tracking-wider text-red-700 dark:text-red-400 -rotate-3">
                          HIGH AMINO SPIKE
                        </div>
                      )}
                    </div>

                    {activeFilters.length > 0 && (
                      <div
                        className={`px-3 py-2 rounded-xl text-xs flex items-center gap-2 border ${
                          fit.fits
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/10 border-amber-500/35 text-amber-800 dark:text-amber-200'
                        }`}
                      >
                        {fit.fits ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {fit.fits
                            ? 'Matches all selected Compare filters'
                            : `Filter flags: ${fit.failures.join(', ')}`}
                        </span>
                      </div>
                    )}

                    <div className="divide-y divide-zinc-900/10 dark:divide-white/10 text-xs">
                      <div className="py-2 flex justify-between">
                        <span className="text-zinc-500">Protein Integrity</span>
                        <span className={`font-mono font-semibold ${flags.spiking ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          {item.claimedProtein || 'Unknown'} {flags.spiking ? '(Spiking Risk)' : ''}
                        </span>
                      </div>
                      <div className="py-2 flex justify-between">
                        <span className="text-zinc-500">Calories / Carbs / Fat</span>
                        <span className="font-mono font-semibold">
                          {item.calories || 'Unknown'} / {item.carbs || 'Unknown'} / {item.fat || 'Unknown'}
                        </span>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-2">
                        <label htmlFor={`compare-price-${idx}`} className="text-zinc-500">
                          Tub Price (₹, optional)
                        </label>
                        <input
                          id={`compare-price-${idx}`}
                          type="number"
                          min="0"
                          placeholder="Enter price"
                          value={enteredPrice}
                          onChange={(e) =>
                            setPriceOverrides((prev) => ({ ...prev, [key]: e.target.value }))
                          }
                          className="w-24 px-2 py-1 rounded-lg gs-glass font-mono text-right outline-none"
                        />
                      </div>
                      <div className="py-2 flex justify-between">
                        <span className="text-zinc-500">Est. Cost / g protein</span>
                        <span className="font-mono font-semibold">{getCostPerGramProtein(item, enteredPrice)}</span>
                      </div>
                      <div className="py-2 flex justify-between">
                        <span className="text-zinc-500">Sugar</span>
                        <span className="font-mono font-semibold">{item.sugar || 'Unknown'}</span>
                      </div>
                      <div className="py-2 flex justify-between">
                        <span className="text-zinc-500">Avoid / Banned flags</span>
                        <span className="font-mono font-semibold">{flags.avoidCount}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2 border-t border-zinc-900/10 dark:border-white/10">
                    <Button size="sm" variant="secondary" onClick={() => uploadRefs.current[idx]?.click()}>
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Photo</span>
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => openCompareCamera(idx)}>
                      <Camera className="w-3.5 h-3.5" />
                      <span>Camera</span>
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setPickerIdx(idx)}>
                      <span>Change</span>
                    </Button>
                    {item.id && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-auto"
                        onClick={() => navigate(`/result/${encodeURIComponent(item.id)}`, { state: { scanResult: item } })}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Full Audit</span>
                      </Button>
                    )}
                  </div>
                </>
              )}
            </GlassCard>
          );
        })}
      </div>

      {/* Product Selector Drawer */}
      {pickerIdx !== null && (
        <GlassCard className="p-5 sm:p-6 space-y-4 border border-limebolt-400/35">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-display font-bold">Select Product for Column {pickerIdx + 1}</h3>
            <Button size="sm" variant="ghost" onClick={() => setPickerIdx(null)}>
              Close
            </Button>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search recent scans, saved supplements, or catalog..."
              className="w-full pl-9 pr-4 py-2.5 rounded-xl gs-glass text-sm outline-none"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto">
            {filteredPool.length === 0 ? (
              <p className="col-span-full py-6 text-center text-xs text-zinc-500">
                No scanned or catalog products match &quot;{searchQuery}&quot;.
              </p>
            ) : (
              filteredPool.map((p) => (
                <button
                  key={p.id || p.name}
                  type="button"
                  onClick={() => {
                    setSlots((prev) => prev.map((x, i) => (i === pickerIdx ? p : x)));
                    setPickerIdx(null);
                  }}
                  className="p-3 rounded-xl gs-glass-card text-left flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate text-zinc-950 dark:text-white">{p.name}</p>
                    <p className="text-[10px] text-zinc-500 truncate">{p.brand || 'Unknown brand'}</p>
                  </div>
                  <StatusPill status={p.purityScore >= 75 ? 'SAFE' : p.purityScore >= 50 ? 'CAUTION' : 'AVOID'}>
                    {p.purityScore ?? 'N/A'}
                  </StatusPill>
                </button>
              ))
            )}
          </div>
        </GlassCard>
      )}
    </div>
  );
}

import React, { useState, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Sparkles,
  GitCompare,
  ArrowRight,
  Info,
  X,
  Check,
} from 'lucide-react';
import DEMO_PRODUCTS from '../data/demoProducts.json';
import { runDemoProductScan } from '../scan/pipeline';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import ScanProgressOverlay from '../pages/scanner/ScanProgressOverlay';
import { GlassCard, Button, StatusPill } from './ui/Primitives';

const CATEGORY_PALETTE = {
  'Whey Isolate': { primary: '#a3e635', secondary: '#10b981', shape: 'tub' },
  'Whey Blend': { primary: '#38bdf8', secondary: '#0284c7', shape: 'tub' },
  'Casein Protein': { primary: '#818cf8', secondary: '#4f46e5', shape: 'tub' },
  'Plant Protein': { primary: '#4ade80', secondary: '#16a34a', shape: 'pouch' },
  'Mass Gainer': { primary: '#fbbf24', secondary: '#d97706', shape: 'jug' },
  Creatine: { primary: '#22d3ee', secondary: '#0891b2', shape: 'tub' },
  'BCAA / Intra-Workout': { primary: '#2dd4bf', secondary: '#0d9488', shape: 'tub' },
  'Pre-Workout': { primary: '#fb7185', secondary: '#e11d48', shape: 'tub' },
  'Fat Burner': { primary: '#f97316', secondary: '#dc2626', shape: 'bottle' },
  'Protein Bar': { primary: '#c084fc', secondary: '#7c3aed', shape: 'bar' },
  Multivitamin: { primary: '#60a5fa', secondary: '#2563eb', shape: 'bottle' },
};

function friendlyStageMessage(stage) {
  switch (stage) {
    case 'Capturing':
    case 'Reading':
      return 'Reading label...';
    case 'Matching':
      return 'Matching ingredients...';
    case 'Analyzing':
      return 'Analyzing risks...';
    case 'Scoring':
      return 'Calculating score...';
    default:
      return 'Analyzing sample label...';
  }
}

export function DemoPackIllustration({ product }) {
  const pal = CATEGORY_PALETTE[product?.category] || {
    primary: '#a3e635',
    secondary: '#059669',
    shape: 'tub',
  };
  const initials = String(product?.brand || 'GS')
    .replace(/[^A-Z]/g, '')
    .slice(0, 2) || String(product?.brand || 'GS').slice(0, 2).toUpperCase();
  const uid = String(product?.id || 'pack').replace(/[^a-zA-Z0-9_-]/g, '');

  return (
    <div className="relative w-full h-36 rounded-2xl bg-gradient-to-br from-zinc-900/90 to-zinc-950 border border-white/10 flex items-center justify-center overflow-hidden">
      <div
        className="absolute -inset-6 opacity-20 blur-2xl pointer-events-none"
        style={{ background: `radial-gradient(circle, ${pal.primary}, transparent 70%)` }}
      />
      <svg
        viewBox="0 0 120 110"
        className="w-28 h-24 relative z-10 drop-shadow-md"
        role="img"
        aria-label={`${product?.brand || 'Sample'} ${product?.name || 'Pack'} illustration`}
      >
        <defs>
          <linearGradient id={`grad-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={pal.primary} />
            <stop offset="100%" stopColor={pal.secondary} />
          </linearGradient>
        </defs>

        {pal.shape === 'bar' ? (
          <>
            <rect x="14" y="32" width="92" height="46" rx="9" fill="#18181b" stroke={pal.primary} strokeWidth="2.2" />
            <rect x="22" y="40" width="76" height="30" rx="5" fill={`url(#grad-${uid})`} opacity="0.22" />
            <rect x="22" y="40" width="22" height="30" rx="4" fill={`url(#grad-${uid})`} />
            <text x="33" y="59" textAnchor="middle" fill="#09090b" fontSize="10" fontWeight="800" fontFamily="monospace">
              {initials}
            </text>
            <rect x="50" y="47" width="40" height="4" rx="2" fill="#e4e4e7" opacity="0.85" />
            <rect x="50" y="56" width="28" height="3.5" rx="1.7" fill={pal.primary} opacity="0.9" />
          </>
        ) : pal.shape === 'bottle' ? (
          <>
            <rect x="44" y="10" width="32" height="12" rx="3" fill={`url(#grad-${uid})`} />
            <rect x="34" y="24" width="52" height="74" rx="12" fill="#18181b" stroke={pal.primary} strokeWidth="2.2" />
            <rect x="38" y="38" width="44" height="42" rx="4" fill={`url(#grad-${uid})`} opacity="0.18" />
            <circle cx="60" cy="54" r="11" fill={`url(#grad-${uid})`} />
            <text x="60" y="58" textAnchor="middle" fill="#09090b" fontSize="9.5" fontWeight="800" fontFamily="monospace">
              {initials}
            </text>
            <rect x="44" y="70" width="32" height="3.5" rx="1.7" fill="#e4e4e7" opacity="0.85" />
          </>
        ) : pal.shape === 'jug' ? (
          <>
            <rect x="40" y="8" width="40" height="12" rx="3" fill={`url(#grad-${uid})`} />
            <path d="M84 30 C98 32, 98 62, 84 64" fill="none" stroke={pal.primary} strokeWidth="5" strokeLinecap="round" />
            <rect x="24" y="22" width="66" height="76" rx="11" fill="#18181b" stroke={pal.primary} strokeWidth="2.2" />
            <rect x="29" y="36" width="56" height="46" rx="5" fill={`url(#grad-${uid})`} opacity="0.18" />
            <rect x="34" y="42" width="46" height="14" rx="3" fill={`url(#grad-${uid})`} />
            <text x="57" y="52.5" textAnchor="middle" fill="#09090b" fontSize="10" fontWeight="800" fontFamily="monospace">
              {initials}
            </text>
            <rect x="36" y="64" width="42" height="4" rx="2" fill="#e4e4e7" opacity="0.85" />
            <rect x="42" y="72" width="30" height="3.5" rx="1.7" fill={pal.primary} opacity="0.9" />
          </>
        ) : (
          <>
            <rect x="32" y="12" width="56" height="14" rx="4" fill={`url(#grad-${uid})`} />
            <line x1="39" y1="12" x2="39" y2="26" stroke="#09090b" strokeOpacity="0.25" strokeWidth="1.5" />
            <line x1="81" y1="12" x2="81" y2="26" stroke="#09090b" strokeOpacity="0.25" strokeWidth="1.5" />
            <rect x="24" y="27" width="72" height="70" rx="11" fill="#18181b" stroke={pal.primary} strokeWidth="2.2" />
            <rect x="29" y="38" width="62" height="46" rx="5" fill={`url(#grad-${uid})`} opacity="0.18" />
            <circle cx="60" cy="54" r="13" fill={`url(#grad-${uid})`} />
            <text x="60" y="58" textAnchor="middle" fill="#09090b" fontSize="10.5" fontWeight="800" fontFamily="monospace">
              {initials}
            </text>
            <rect x="38" y="72" width="44" height="3.5" rx="1.7" fill="#e4e4e7" opacity="0.85" />
            <rect x="45" y="78" width="30" height="3" rx="1.5" fill={pal.primary} opacity="0.9" />
          </>
        )}
      </svg>

      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-white/10 text-zinc-200 border border-white/15">
        Sample
      </span>
      <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md text-[10px] font-mono text-zinc-300 bg-black/50 border border-white/10">
        {product?.servingSize}
      </span>
    </div>
  );
}

export default function DemoProductLibrary({ healthProfile = {} }) {
  const navigate = useNavigate();
  const { saveScanToHistory } = useStore();
  const { addToast } = useToast();

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [isScanning, setIsScanning] = useState(false);
  const [pipelineStage, setPipelineStage] = useState('Reading');
  const [scanStageText, setScanStageText] = useState('Reading label...');
  const [compareLeftProduct, setCompareLeftProduct] = useState(null);
  const runIdRef = useRef(0);

  const categories = useMemo(
    () => ['All', ...new Set(DEMO_PRODUCTS.map((p) => p.category))],
    []
  );

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DEMO_PRODUCTS.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (!q) return true;
      const hay = `${p.name} ${p.brand} ${p.category} ${p.flavor} ${(p.ingredients || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [query, categoryFilter]);

  const handleAnalyzeDemo = async (product) => {
    const runId = ++runIdRef.current;
    setIsScanning(true);
    setPipelineStage('Reading');
    setScanStageText('Reading label...');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    try {
      const result = await runDemoProductScan(product, {
        healthProfile,
        useMLService: true,
        onStageChange: (stage) => {
          if (runIdRef.current !== runId) return;
          setPipelineStage(stage);
          setScanStageText(friendlyStageMessage(stage));
        },
      });
      if (runIdRef.current !== runId) return;

      const stamped = saveScanToHistory({
        ...result,
        source: 'demo',
        isDemoSample: true,
        priceINR: product.price,
      });
      setIsScanning(false);
      navigate(`/result/${encodeURIComponent(stamped.id)}`, {
        state: { scanResult: stamped },
      });
    } catch (err) {
      if (runIdRef.current !== runId) return;
      setIsScanning(false);
      addToast(err?.message || 'Demo analysis failed unexpectedly.', 'error');
    }
  };

  const handleCompareSelect = async (product) => {
    if (!compareLeftProduct) {
      setCompareLeftProduct(product);
      addToast(
        `Selected "${product.brand} ${product.name}" for Slot A. Pick a second demo product to compare.`,
        'info'
      );
      return;
    }
    if (compareLeftProduct.id === product.id) {
      setCompareLeftProduct(null);
      return;
    }

    const runId = ++runIdRef.current;
    setIsScanning(true);
    setPipelineStage('Analyzing');
    setScanStageText('Analyzing both demo products for comparison...');

    try {
      const [leftRes, rightRes] = await Promise.all([
        runDemoProductScan(compareLeftProduct, { healthProfile, useMLService: true }),
        runDemoProductScan(product, { healthProfile, useMLService: true }),
      ]);
      if (runIdRef.current !== runId) return;

      const savedLeft = saveScanToHistory({
        ...leftRes,
        source: 'demo',
        isDemoSample: true,
        priceINR: compareLeftProduct.price,
      });
      const savedRight = saveScanToHistory({
        ...rightRes,
        source: 'demo',
        isDemoSample: true,
        priceINR: product.price,
      });

      setCompareLeftProduct(null);
      setIsScanning(false);
      navigate(
        `/compare?left=${encodeURIComponent(savedLeft.id)}&right=${encodeURIComponent(savedRight.id)}`
      );
    } catch (err) {
      if (runIdRef.current !== runId) return;
      setIsScanning(false);
      addToast(err?.message || 'Failed to prepare demo comparison.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <ScanProgressOverlay
        open={isScanning}
        pipelineStage={pipelineStage}
        statusMessage={scanStageText}
        onCancel={() => {
          runIdRef.current += 1;
          setIsScanning(false);
          addToast('Demo analysis cancelled.', 'info');
        }}
      />

      {/* Honesty Notice */}
      <GlassCard className="p-4 border border-limebolt-400/30 bg-limebolt-400/5 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-700 dark:text-zinc-200">
        <div className="flex items-start sm:items-center gap-2.5">
          <Info className="w-4 h-4 text-limebolt-500 shrink-0 mt-0.5 sm:mt-0" />
          <span>
            Sample products with fictional names, used to demonstrate the analysis. Scores come from the live analysis engine.
          </span>
        </div>
        <span className="font-mono text-[11px] px-2.5 py-1 rounded-full gs-glass text-zinc-600 dark:text-zinc-300">
          {DEMO_PRODUCTS.length} Fictional Labels
        </span>
      </GlassCard>

      {/* Active Compare Selection Bar */}
      {compareLeftProduct && (
        <GlassCard className="p-3.5 border border-cyan-500/40 bg-cyan-500/10 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-cyan-800 dark:text-cyan-200 font-medium">
            <GitCompare className="w-4 h-4 shrink-0" />
            <span>
              Compare Slot A: <strong>{compareLeftProduct.brand} {compareLeftProduct.name}</strong> — Click
              &ldquo;Compare with another demo product&rdquo; on any second card to compare side by side.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCompareLeftProduct(null)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg gs-glass text-xs cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </GlassCard>
      )}

      {/* Search & Category Filter */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search fictional brands, categories, or ingredients (e.g. IronPeak, DMAA, Glycine)..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl gs-glass text-xs sm:text-sm text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
                  active
                    ? 'bg-limebolt-400 text-zinc-950 font-semibold'
                    : 'gs-glass text-zinc-600 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Product Card Grid */}
      {filteredProducts.length === 0 ? (
        <GlassCard className="p-8 text-center text-xs text-zinc-500">
          No sample products match &ldquo;{query}&rdquo; in {categoryFilter}.
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredProducts.map((product) => {
            const isPickedA = compareLeftProduct?.id === product.id;
            return (
              <GlassCard
                key={product.id}
                className={`p-4 flex flex-col justify-between gap-4 transition ${
                  isPickedA ? 'border-2 border-cyan-400' : ''
                }`}
              >
                <div className="space-y-3">
                  <DemoPackIllustration product={product} />

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-limebolt-600 dark:text-limebolt-400 font-semibold">
                        {product.brand}
                      </span>
                      <StatusPill status="NEUTRAL">{product.category}</StatusPill>
                    </div>

                    <h3 className="text-sm sm:text-base font-display font-bold text-zinc-950 dark:text-white leading-snug">
                      {product.name}
                    </h3>

                    <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                      <span>{product.flavor}</span>
                      <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                        ₹{product.price}
                      </span>
                    </div>

                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-2">
                      Ingredients: {(product.ingredients || []).slice(0, 4).join(', ')}
                      {(product.ingredients || []).length > 4
                        ? ` +${product.ingredients.length - 4} more`
                        : ''}
                    </p>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-zinc-900/10 dark:border-white/10">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleAnalyzeDemo(product)}
                    className="w-full"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Analyze this product</span>
                    <ArrowRight className="w-3.5 h-3.5 ml-auto" />
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant={isPickedA ? 'primary' : 'secondary'}
                    onClick={() => handleCompareSelect(product)}
                    className="w-full"
                  >
                    {isPickedA ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <GitCompare className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isPickedA
                        ? 'Selected for Compare (Cancel)'
                        : compareLeftProduct
                        ? 'Compare with Slot A'
                        : 'Compare with another demo product'}
                    </span>
                  </Button>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}

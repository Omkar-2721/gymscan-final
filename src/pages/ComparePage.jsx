import React, { useState, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Plus, Trash2, Trophy, Search, GitCompare } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { getScoredSupplementCatalog } from '../scan/analyzer';
import {
  Button,
  GlassCard,
  SectionHeader,
  ScoreGauge,
  StatusPill,
} from '../components/ui/Primitives';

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
  const { scanHistory, savedItems, findScanById } = useStore();
  const catalog = useMemo(() => getScoredSupplementCatalog(), []);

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

  const initialLeft = findScanById(params.get('left')) || pool[0] || null;
  const rightParamId = params.get('right');
  const explicitRight = rightParamId
    ? findScanById(rightParamId) || pool.find((p) => p.id === rightParamId)
    : null;
  const initialRight =
    explicitRight || pool.find((p) => p.id !== initialLeft?.id) || pool[1] || null;

  const [slots, setSlots] = useState([initialLeft, initialRight]);
  const [priceOverrides, setPriceOverrides] = useState({});
  const [pickerIdx, setPickerIdx] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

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
    setPickerIdx(slots.length);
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
      .map((item, idx) => ({ item, idx }))
      .filter((x) => x.item && typeof x.item.purityScore === 'number');
    if (valid.length < 2) return null;
    valid.sort((a, b) => {
      const banA = a.item.flags?.bannedSubstances ? 1 : 0;
      const banB = b.item.flags?.bannedSubstances ? 1 : 0;
      if (banA !== banB) return banA - banB;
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
    return { idx: best.idx, item: best.item, reasons };
  }, [resolvedSlots]);

  const filteredPool = pool.filter((p) =>
    `${p.name} ${p.brand} ${p.category}`.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <SectionHeader
          eyebrow="SIDE-BY-SIDE COMPARE"
          title="Compare supplements cleanly"
          subtitle="Evaluate purity score, amino-spiking risk, banned flags, protein per serving, and estimated cost per gram across 2–3 products."
        />
        {slots.length < 3 && (
          <Button variant="secondary" onClick={addThirdColumn}>
            <Plus className="w-4 h-4" />
            <span>Add 3rd Product</span>
          </Button>
        )}
      </div>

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
          const key = item?.id || item?.name || `slot-${idx}`;
          const enteredPrice = priceOverrides[key] ?? (item?.priceINR ? String(item.priceINR) : '');
          const flags = {
            banned: Boolean(item?.flags?.bannedSubstances),
            spiking: Boolean(item?.flags?.aminoSpiking),
            avoidCount: (item?.ingredientsList || []).filter(
              (x) => x.badge === 'AVOID' || x.badge === 'BANNED' || x.status === 'danger'
            ).length,
          };

          return (
            <GlassCard
              key={idx}
              className={`p-5 sm:p-6 space-y-5 flex flex-col justify-between ${
                isWinner ? 'border-2 border-limebolt-400' : ''
              }`}
            >
              {!item ? (
                <div className="py-12 text-center space-y-4">
                  <GitCompare className="w-8 h-8 mx-auto text-zinc-400" />
                  <p className="text-sm text-zinc-500">Select a scanned or catalog product</p>
                  <Button size="sm" onClick={() => setPickerIdx(idx)}>
                    <Plus className="w-3.5 h-3.5" />
                    <span>Choose Product</span>
                  </Button>
                </div>
              ) : (
                <>
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-mono uppercase text-zinc-500">{item.brand} • {item.category}</span>
                        <h3 className="text-lg font-display font-bold text-zinc-950 dark:text-white leading-snug">
                          {item.name}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeColumn(idx)}
                        aria-label="Clear slot"
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center gap-4">
                      <ScoreGauge score={item.purityScore} blocked={item.scoreBlocked} size={84} />
                      <div className="flex flex-wrap gap-1.5">
                        {isWinner && <StatusPill status="ACCENT">WINNER</StatusPill>}
                        {flags.banned ? <StatusPill status="BANNED">BANNED</StatusPill> : <StatusPill status="SAFE">NO BANNED</StatusPill>}
                        {flags.spiking ? <StatusPill status="AVOID">SPIKE RISK</StatusPill> : <StatusPill status="SAFE">LOW SPIKE</StatusPill>}
                      </div>
                    </div>

                    <div className="divide-y divide-zinc-900/10 dark:divide-white/10 text-xs">
                      <div className="py-2 flex justify-between">
                        <span className="text-zinc-500">Protein / serving</span>
                        <span className="font-mono font-semibold">{item.claimedProtein || 'Unknown'}</span>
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
                        <span className="text-zinc-500">Avoid / Harmful flags</span>
                        <span className="font-mono font-semibold">{flags.avoidCount}</span>
                      </div>
                    </div>
                  </div>

                  <Button size="sm" variant="secondary" onClick={() => setPickerIdx(idx)}>
                    Change Product
                  </Button>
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

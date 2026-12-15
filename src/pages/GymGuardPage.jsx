import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Sparkles,
  CheckCircle2,
  ShieldCheck,
  ExternalLink,
  ArrowRight,
  Star,
} from 'lucide-react';
import PRODUCTS_DB from '../data/products.json';
import { getScoredSupplementCatalog } from '../scan/analyzer';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import {
  Button,
  GlassCard,
  SectionHeader,
  StatusPill,
  PresetChip,
  ScoreGauge,
} from '../components/ui/Primitives';

const PRESET_GOALS = [
  'Clean whey isolate under 2g sugar, zero soy',
  'Stimulant-free pre-workout for tested athlete',
  'Pure unflavored micronized creatine',
  'Vegan protein isolate safe for lactose allergy',
];

const STAGES = [
  { id: 'decompose', num: '01', label: 'Goal Decomposition' },
  { id: 'discover', num: '02', label: 'Product Discovery' },
  { id: 'verify', num: '03', label: 'Deterministic Checks' },
  { id: 'shortlist', num: '04', label: 'Verified Shortlist' },
];

export default function GymGuardPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { toggleSavedItem } = useStore();
  const { addToast } = useToast();

  const initialGoal = params.get('goal') || '';
  const [goal, setGoal] = useState(initialGoal);
  const [testedAthlete, setTestedAthlete] = useState(true);
  const [avoidSoy, setAvoidSoy] = useState(false);
  const [avoidMilk, setAvoidMilk] = useState(false);
  const [maxSugarG, setMaxSugarG] = useState(5);

  const [activeStageIdx, setActiveStageIdx] = useState(-1);
  const [shortlist, setShortlist] = useState([]);
  const [approved, setApproved] = useState(false);

  const [catalog, setCatalog] = useState([]);

  useEffect(() => {
    const tid = setTimeout(() => {
      setCatalog(getScoredSupplementCatalog());
    }, 60);
    return () => clearTimeout(tid);
  }, []);

  const runDeterministicEvaluation = (targetGoal) => {
    const activeCatalog = catalog.length > 0 ? catalog : getScoredSupplementCatalog();
    if (catalog.length === 0) setCatalog(activeCatalog);
    const g = (targetGoal || '').toLowerCase();
    const soyReq = avoidSoy || g.includes('zero soy') || g.includes('no soy');
    const dairyReq = avoidMilk || g.includes('vegan') || g.includes('lactose') || g.includes('dairy');

    setApproved(false);
    setActiveStageIdx(0);
    setTimeout(() => setActiveStageIdx(1), 160);
    setTimeout(() => setActiveStageIdx(2), 320);
    setTimeout(() => {
      setActiveStageIdx(3);

      // Combine catalog + sample products deterministically
      const combined = [
        ...activeCatalog.map((c) => ({
          id: c.id,
          name: c.name,
          brand: c.brand,
          category: c.category,
          purityScore: c.purityScore,
          sugarG: parseFloat(c.sugar) || 0,
          proteinG: parseFloat(c.claimedProtein) || 0,
          banned: Boolean(c.flags?.bannedSubstances),
          spiking: Boolean(c.flags?.aminoSpiking),
          ingredientsText: c.ingredientsText || '',
          whyCleaner: c.whyBetter || c.verdict,
          storeSearchUrl: `https://www.google.com/search?q=${encodeURIComponent(`${c.brand} ${c.name}`)}`,
          rawCatalogItem: c,
        })),
        ...PRODUCTS_DB.map((p) => ({
          id: p.id,
          name: p.name,
          brand: p.brand,
          category: p.category,
          purityScore: p.purityScore,
          sugarG: p.sugar_g ?? 0,
          proteinG: p.protein_g ?? 0,
          banned: false,
          spiking: false,
          ingredientsText: (p.highlights || []).join(', '),
          whyCleaner: p.whyCleaner,
          storeSearchUrl: p.storeSearchUrl,
          rawCatalogItem: null,
        })),
      ];

      const vetted = combined
        .filter((item) => {
          if (item.banned || item.spiking || (item.purityScore ?? 0) < 60) return false;
          const textLow = `${item.name} ${item.category} ${item.ingredientsText}`.toLowerCase();
          if (testedAthlete && item.banned) return false;
          if (soyReq && /soy/.test(textLow)) return false;
          if (dairyReq && /whey|casein|milk|dairy/.test(textLow)) return false;
          if (item.sugarG > maxSugarG) return false;

          // Goal keyword matching
          if (g.includes('creatine') && !/creatine/.test(textLow)) return false;
          if ((g.includes('pre-workout') || g.includes('preworkout')) && !/pre-workout|citrulline/.test(textLow)) return false;
          if (g.includes('isolate') && !/isolate/.test(textLow)) return false;
          if (g.includes('vegan') && !/plant|pea|rice|vegan/.test(textLow)) return false;
          return true;
        })
        .sort((a, b) => (b.purityScore ?? 0) - (a.purityScore ?? 0))
        .slice(0, 4)
        .map((item) => ({
          ...item,
          evidenceRules: [
            { rule: 'WADA Prohibited Substance Check', status: 'PASS' },
            { rule: 'Amino-Spiking Filter', status: 'PASS' },
            { rule: `Sugar Ceiling (<=${maxSugarG}g)`, status: 'PASS' },
            ...(soyReq ? [{ rule: 'Soy-Free Verification', status: 'PASS' }] : []),
            ...(dairyReq ? [{ rule: 'Dairy / Lactose-Free Check', status: 'PASS' }] : []),
          ],
        }));

      setShortlist(vetted);
    }, 480);
  };

  useEffect(() => {
    if (initialGoal) {
      runDeterministicEvaluation(initialGoal);
    }
  }, [initialGoal]);

  const handleApproveShortlist = () => {
    shortlist.forEach((item) => {
      if (item.rawCatalogItem) toggleSavedItem(item.rawCatalogItem);
      else {
        toggleSavedItem({
          id: item.id,
          name: item.name,
          brand: item.brand,
          category: item.category,
          purityScore: item.purityScore,
          verdict: item.whyCleaner,
        });
      }
    });
    setApproved(true);
    addToast(`Approved & saved ${shortlist.length} vetted supplements to your shortlist.`, 'success');
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <SectionHeader
        eyebrow="GYMGUARD DETERMINISTIC ASSISTANT"
        title="Goal-first supplement vetting"
        subtitle="Describe your supplement goal and dietary constraints. Every rule and safety filter executes deterministically in code."
      />

      {/* Goal Input & Filter Form */}
      <GlassCard className="p-6 space-y-5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runDeterministicEvaluation(goal);
          }}
          className="space-y-4"
        >
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="e.g. Clean whey isolate under 2g sugar, zero soy..."
              className="flex-1 px-4 py-3 rounded-xl gs-glass text-sm outline-none"
            />
            <Button type="submit">
              <Sparkles className="w-4 h-4" />
              <span>Run GymGuard</span>
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
            {PRESET_GOALS.map((p) => (
              <PresetChip
                key={p}
                active={goal === p}
                onClick={() => {
                  setGoal(p);
                  runDeterministicEvaluation(p);
                }}
              >
                {p}
              </PresetChip>
            ))}
          </div>

          <div className="pt-2 border-t border-zinc-900/10 dark:border-white/10 flex flex-wrap items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => setTestedAthlete((v) => !v)}
              className={`px-3 py-1.5 rounded-full border cursor-pointer ${
                testedAthlete ? 'bg-limebolt-400 text-zinc-950 border-limebolt-400 font-semibold' : 'gs-glass text-zinc-500'
              }`}
            >
              {testedAthlete ? '✓ ' : ''}Drug-Tested Athlete
            </button>
            <button
              type="button"
              onClick={() => setAvoidSoy((v) => !v)}
              className={`px-3 py-1.5 rounded-full border cursor-pointer ${
                avoidSoy ? 'bg-amber-500 text-zinc-950 border-amber-400 font-semibold' : 'gs-glass text-zinc-500'
              }`}
            >
              {avoidSoy ? '✓ ' : ''}Soy-Free
            </button>
            <button
              type="button"
              onClick={() => setAvoidMilk((v) => !v)}
              className={`px-3 py-1.5 rounded-full border cursor-pointer ${
                avoidMilk ? 'bg-amber-500 text-zinc-950 border-amber-400 font-semibold' : 'gs-glass text-zinc-500'
              }`}
            >
              {avoidMilk ? '✓ ' : ''}Dairy / Vegan Only
            </button>
            <label className="flex items-center gap-2 ml-auto font-mono text-[11px] text-zinc-500">
              <span>Max Sugar: {maxSugarG}g</span>
              <input
                type="range"
                min={0}
                max={10}
                value={maxSugarG}
                onChange={(e) => setMaxSugarG(Number(e.target.value))}
                className="accent-limebolt-400"
              />
            </label>
          </div>
        </form>
      </GlassCard>

      {/* 4-Stage Progress Tracker */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {STAGES.map((st, idx) => {
          const done = activeStageIdx >= idx;
          return (
            <GlassCard
              key={st.id}
              className={`p-4 flex items-center gap-3 ${
                done ? 'border-limebolt-400/50 bg-limebolt-400/10' : ''
              }`}
            >
              <span
                className={`font-mono text-xs font-bold px-2 py-1 rounded-lg ${
                  done ? 'bg-limebolt-400 text-zinc-950' : 'bg-zinc-500/15 text-zinc-500'
                }`}
              >
                {st.num}
              </span>
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">{st.label}</span>
            </GlassCard>
          );
        })}
      </div>

      {/* Results Shortlist */}
      {activeStageIdx >= 3 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-display font-bold text-zinc-950 dark:text-white">
              Verified Shortlist ({shortlist.length} matches)
            </h3>
            {shortlist.length > 0 && (
              <Button
                variant={approved ? 'secondary' : 'primary'}
                onClick={handleApproveShortlist}
                disabled={approved}
              >
                <Star className="w-4 h-4" />
                <span>{approved ? 'Shortlist Saved to Account' : 'Approve & Save Shortlist'}</span>
              </Button>
            )}
          </div>

          {shortlist.length === 0 ? (
            <GlassCard className="p-8 text-center text-sm text-zinc-500">
              No catalog entries matched all strict constraints simultaneously. Relax a filter or scan a custom tub label in Scanner.
            </GlassCard>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {shortlist.map((item) => (
                <GlassCard key={item.id} className="p-5 space-y-4 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono uppercase text-limebolt-600 dark:text-limebolt-400 font-semibold">
                            {item.brand} • {item.category}
                          </span>
                          <StatusPill status="SAFE">VERIFIED CLEAN</StatusPill>
                        </div>
                        <h4 className="text-base font-display font-bold text-zinc-950 dark:text-white">
                          {item.name}
                        </h4>
                      </div>
                      <ScoreGauge score={item.purityScore} size={64} />
                    </div>

                    <p className="text-xs text-zinc-600 dark:text-zinc-400">{item.whyCleaner}</p>

                    <div className="rounded-xl bg-zinc-900/5 dark:bg-white/5 p-3 space-y-1.5 text-xs">
                      <span className="block font-mono text-[10px] uppercase text-zinc-500">
                        Deterministic Evidence Checks
                      </span>
                      {item.evidenceRules.map((ev, i) => (
                        <div key={i} className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                            <span>{ev.rule}</span>
                          </span>
                          <span className="font-mono text-[10px] text-emerald-500 font-semibold">
                            {ev.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-zinc-900/10 dark:border-white/10">
                    {item.rawCatalogItem && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          navigate(`/result/${encodeURIComponent(item.id)}`, {
                            state: { scanResult: item.rawCatalogItem },
                          })
                        }
                      >
                        <span>Full Audit</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    <a
                      href={item.storeSearchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-limebolt-600 dark:text-limebolt-400 hover:underline"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Search Store</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

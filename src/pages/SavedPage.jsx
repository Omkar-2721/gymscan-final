import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Star, Search, Trash2, ArrowRight, StickyNote, FileDown, Loader2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import {
  Button,
  GlassCard,
  SectionHeader,
  StatusPill,
  EmptyState,
} from '../components/ui/Primitives';

export default function SavedPage() {
  const { savedItems, updateSavedNote, deleteSavedItem } = useStore();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [scoreFilter, setScoreFilter] = useState('all'); // all | clean | moderate | low
  const [bannedOnly, setBannedOnly] = useState(false);
  const [sortBy, setSortBy] = useState('newest');
  const [editingNoteId, setEditingNoteId] = useState(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [downloadingId, setDownloadingId] = useState(null);

  const handleDownloadPdf = async (item, id) => {
    if (downloadingId) return;
    setDownloadingId(id);
    try {
      const { downloadScanReportPDF } = await import('../utils/pdfReport');
      const res = await downloadScanReportPDF(item);
      addToast(`Downloaded ${res?.filename || 'PDF report'}.`, 'success');
    } catch {
      addToast('Failed to generate PDF report.', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  const categories = useMemo(
    () => ['All', ...new Set(savedItems.map((i) => i.category).filter(Boolean))],
    [savedItems]
  );

  const filtered = useMemo(() => {
    return savedItems
      .filter((item) => {
        if (query && !`${item.name} ${item.brand} ${item.notes || ''}`.toLowerCase().includes(query.toLowerCase())) {
          return false;
        }
        if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
        const sc = item.purityScore;
        if (scoreFilter === 'clean' && (typeof sc !== 'number' || sc < 75)) return false;
        if (scoreFilter === 'moderate' && (typeof sc !== 'number' || sc < 50 || sc >= 75)) return false;
        if (scoreFilter === 'low' && (typeof sc !== 'number' || sc >= 50)) return false;
        if (bannedOnly && !item.flags?.bannedSubstances) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'high') return (b.purityScore ?? -1) - (a.purityScore ?? -1);
        if (sortBy === 'low') return (a.purityScore ?? 999) - (b.purityScore ?? 999);
        return new Date(b.savedAt || 0) - new Date(a.savedAt || 0);
      });
  }, [savedItems, query, categoryFilter, scoreFilter, bannedOnly, sortBy]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <SectionHeader
        eyebrow="SAVED SHORTLIST"
        title="Saved Supplements & Notes"
        subtitle="Filter your saved products by category, score range, or WADA banned flags, and record batch notes."
      />

      {savedItems.length === 0 ? (
        <EmptyState
          icon={Star}
          title="No saved supplements yet"
          description="Save scanned products from any Result page to build your trusted stack shortlist."
          action={<Button onClick={() => navigate('/scan')}>Scan a Label</Button>}
        />
      ) : (
        <>
          <GlassCard className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search saved products or notes..."
                className="w-full pl-9 pr-3 py-2 rounded-xl gs-glass outline-none"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 rounded-xl gs-glass outline-none cursor-pointer"
            >
              {categories.map((c) => (
                <option key={c} value={c} className="bg-white dark:bg-zinc-900">
                  {c}
                </option>
              ))}
            </select>
            <select
              value={scoreFilter}
              onChange={(e) => setScoreFilter(e.target.value)}
              className="px-3 py-2 rounded-xl gs-glass outline-none cursor-pointer"
            >
              <option value="all" className="bg-white dark:bg-zinc-900">All Scores</option>
              <option value="clean" className="bg-white dark:bg-zinc-900">75+ Clean</option>
              <option value="moderate" className="bg-white dark:bg-zinc-900">50–74 Moderate</option>
              <option value="low" className="bg-white dark:bg-zinc-900">&lt;50 Low Purity</option>
            </select>
            <div className="flex items-center gap-2">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl gs-glass outline-none cursor-pointer"
              >
                <option value="newest" className="bg-white dark:bg-zinc-900">Newest</option>
                <option value="high" className="bg-white dark:bg-zinc-900">Highest Score</option>
                <option value="low" className="bg-white dark:bg-zinc-900">Lowest Score</option>
              </select>
              <button
                type="button"
                onClick={() => setBannedOnly((v) => !v)}
                className={`px-2.5 py-2 rounded-xl border text-[11px] font-mono cursor-pointer ${
                  bannedOnly ? 'bg-red-500/20 border-red-500 text-red-400' : 'gs-glass text-zinc-500'
                }`}
              >
                Banned
              </button>
            </div>
          </GlassCard>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtered.length === 0 ? (
              <div className="col-span-full">
                <EmptyState
                  icon={Star}
                  title="No matching saved products"
                  description="Try clearing your search or score/banned filter."
                  action={
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setQuery('');
                        setCategoryFilter('All');
                        setScoreFilter('all');
                        setBannedOnly(false);
                      }}
                    >
                      Reset Filters
                    </Button>
                  }
                />
              </div>
            ) : (
              filtered.map((item) => {
                const id = item.id || item.name;
                const isEditing = editingNoteId === id;
                return (
                  <GlassCard key={id} hover className="p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {item.thumbnailUrl && (
                            <img src={item.thumbnailUrl} alt={item.name} className="w-11 h-11 rounded-xl object-cover shrink-0" />
                          )}
                          <div className="min-w-0">
                            <span className="text-[10px] font-mono uppercase text-zinc-500">
                              {item.brand || 'Unknown brand'}
                            </span>
                            <h3 className="text-sm font-display font-bold text-zinc-950 dark:text-white truncate">
                              {item.name || 'Unknown product'}
                            </h3>
                          </div>
                        </div>
                        <StatusPill
                          status={
                            item.flags?.bannedSubstances
                              ? 'BANNED'
                              : item.purityScore >= 75
                              ? 'SAFE'
                              : item.purityScore >= 50
                              ? 'CAUTION'
                              : 'AVOID'
                          }
                        >
                          {item.purityScore ?? 'N/A'}
                        </StatusPill>
                      </div>

                      <p className="text-[11px] font-mono text-zinc-500">
                        Saved {item.savedAt ? new Date(item.savedAt).toLocaleDateString() : 'recently'} • {item.category || 'Supplement'}
                      </p>

                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            rows={2}
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder="Add personal batch or taste note..."
                            className="w-full p-2 rounded-xl gs-glass text-xs outline-none"
                          />
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              onClick={() => {
                                updateSavedNote(id, noteDraft);
                                setEditingNoteId(null);
                              }}
                            >
                              Save Note
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setEditingNoteId(null)}>
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNoteId(id);
                            setNoteDraft(item.notes || '');
                          }}
                          className="w-full p-2.5 rounded-xl bg-zinc-900/5 dark:bg-white/5 text-left text-xs text-zinc-600 dark:text-zinc-400 flex items-start gap-2 cursor-pointer"
                        >
                          <StickyNote className="w-3.5 h-3.5 shrink-0 mt-0.5 text-limebolt-500" />
                          <span>{item.notes ? item.notes : 'Tap to add batch/flavor note...'}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-900/10 dark:border-white/10">
                      <button
                        type="button"
                        onClick={() => deleteSavedItem(id)}
                        className="text-xs text-red-500 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={downloadingId === id}
                          onClick={() => handleDownloadPdf(item, id)}
                        >
                          {downloadingId === id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <FileDown className="w-3.5 h-3.5" />
                          )}
                          <span>{downloadingId === id ? 'PDF...' : 'Download PDF'}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => navigate(`/result/${encodeURIComponent(id)}`, { state: { scanResult: item } })}
                        >
                          <span>Open Audit</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  </GlassCard>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}

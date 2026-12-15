import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { History, Search, Trash2, ArrowRight, FileDown, Loader2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import {
  Button,
  GlassCard,
  SectionHeader,
  StatusPill,
  EmptyState,
} from '../components/ui/Primitives';

export default function HistoryPage() {
  const { scanHistory, deleteHistoryItem, clearHistory } = useStore();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [scoreFilter, setScoreFilter] = useState('all');
  const [bannedOnly, setBannedOnly] = useState(false);
  const [sortBy, setSortBy] = useState('newest');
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
    () => ['All', ...new Set(scanHistory.map((i) => i.category).filter(Boolean))],
    [scanHistory]
  );

  const filtered = useMemo(() => {
    return scanHistory
      .filter((item) => {
        if (query && !`${item.name} ${item.brand}`.toLowerCase().includes(query.toLowerCase())) return false;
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
        return new Date(b.scannedAt || 0) - new Date(a.scannedAt || 0);
      });
  }, [scanHistory, query, categoryFilter, scoreFilter, bannedOnly, sortBy]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SectionHeader
          eyebrow="AUDIT TIMELINE"
          title="Scan History"
          subtitle="All label scans evaluated in your current account session."
        />
        {scanHistory.length > 0 && (
          <Button size="sm" variant="secondary" onClick={clearHistory}>
            <Trash2 className="w-3.5 h-3.5 text-red-500" />
            <span>Clear All</span>
          </Button>
        )}
      </div>

      {scanHistory.length === 0 ? (
        <EmptyState
          icon={History}
          title="No scan history recorded"
          description="Your recent OCR, barcode, and manual label audits will appear here cleanly."
          action={<Button onClick={() => navigate('/scan')}>Start First Scan</Button>}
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
                placeholder="Search scan history..."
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

          <div className="space-y-3">
            {filtered.length === 0 ? (
              <EmptyState
                icon={History}
                title="No matching scan history"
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
            ) : (
              filtered.map((item) => {
                const id = item.id || item.name;
                return (
                  <GlassCard key={id} hover className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      {item.thumbnailUrl && (
                        <img src={item.thumbnailUrl} alt={item.name} className="w-12 h-12 rounded-xl object-cover shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-mono uppercase text-zinc-500">
                            {item.brand || 'Unknown brand'} • {item.category || 'Supplement'}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400">
                            {item.scannedAt ? new Date(item.scannedAt).toLocaleString() : 'Recent'}
                          </span>
                        </div>
                        <h3 className="text-sm sm:text-base font-display font-bold text-zinc-950 dark:text-white truncate">
                          {item.name || 'Unknown product'}
                        </h3>
                        <p className="text-xs text-zinc-500 truncate">{item.verdict}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <StatusPill
                        status={
                          item.flags?.bannedSubstances
                            ? 'BANNED'
                            : item.purityScore >= 75
                            ? 'SAFE'
                            : item.purityScore >= 50
                            ? 'CAUTION'
                            : item.purityScore != null
                            ? 'AVOID'
                            : 'UNRECOGNIZED'
                        }
                      >
                        {item.purityScore != null ? `${item.purityScore}/100` : 'N/A'}
                      </StatusPill>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={downloadingId === id}
                        onClick={() => handleDownloadPdf(item, id)}
                        title="Download PDF Report"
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
                        variant="secondary"
                        onClick={() => navigate(`/result/${encodeURIComponent(id)}`, { state: { scanResult: item } })}
                      >
                        <span>View</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Button>
                      <button
                        type="button"
                        onClick={() => deleteHistoryItem(id)}
                        aria-label="Delete history entry"
                        className="p-2 rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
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

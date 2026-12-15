import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from './AuthContext';
import { authFetch } from '../lib/apiClient';
import { checkMLHealth } from '../utils/mlService';
import { readSharedReportFromUrl } from '../utils/shareReport';
import { normalizeResult } from '../scan/resultSchema';

const StoreContext = createContext(null);
const DIRECT_SCAN_CACHE_KEY = 'gymscan_recent_results_v1';

function compactScanRecord(item, { stripLargeThumb = false } = {}) {
  if (!item || typeof item !== 'object') return item;
  const thumb =
    typeof item.thumbnailUrl === 'string' && (!stripLargeThumb || item.thumbnailUrl.length <= 22000)
      ? item.thumbnailUrl
      : null;
  const { debugInfo, ...rest } = item;
  const lightRawExtract = debugInfo?.rawExtractionJson
    ? {
        engineUsed: debugInfo.rawExtractionJson.engineUsed,
        fallbackReason: debugInfo.rawExtractionJson.fallbackReason || item.ocrFallbackNotice || null,
        fallbackErrorCode: debugInfo.rawExtractionJson.fallbackErrorCode || item.ocrFallbackCode || null,
        rawText: debugInfo.rawExtractionJson.rawText
          ? String(debugInfo.rawExtractionJson.rawText).slice(0, 4000)
          : undefined,
      }
    : undefined;
  const lightDebug = debugInfo
    ? {
        engineUsed: debugInfo.engineUsed,
        modelUsed: debugInfo.modelUsed || debugInfo.rawExtractionJson?.modelUsed || null,
        requestStats: debugInfo.requestStats || null,
        fieldConfidence: debugInfo.fieldConfidence,
        rulesTriggered: debugInfo.rulesTriggered,
        ...(lightRawExtract ? { rawExtractionJson: lightRawExtract } : {}),
      }
    : undefined;
  return {
    ...rest,
    thumbnailUrl: thumb,
    ...(lightDebug ? { debugInfo: lightDebug } : {}),
  };
}

function writeStorageArraySafe(key, list, maxItems = 35) {
  if (!key) return;
  const trimmed = list.slice(0, maxItems).map((it) => compactScanRecord(it, { stripLargeThumb: false }));
  try {
    localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    try {
      const lighter = trimmed.slice(0, 15).map((it) => compactScanRecord(it, { stripLargeThumb: true }));
      localStorage.setItem(key, JSON.stringify(lighter));
    } catch {}
  }
}

function writeDirectResultLookup(stamped) {
  if (!stamped?.id) return;
  try {
    const raw = localStorage.getItem(DIRECT_SCAN_CACHE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    const next = [compactScanRecord(stamped), ...arr.filter((x) => x.id !== stamped.id)].slice(0, 15);
    writeStorageArraySafe(DIRECT_SCAN_CACHE_KEY, next, 15);
  } catch {}
}

function readDirectResultLookup(id) {
  if (!id) return null;
  try {
    const raw = localStorage.getItem(DIRECT_SCAN_CACHE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return arr.find((x) => x.id === id) || null;
  } catch {
    return null;
  }
}

function mergeById(primary = [], secondary = [], limit = 40) {
  const seen = new Set();
  const merged = [];
  for (const item of [...primary, ...secondary]) {
    if (!item) continue;
    const key = item.id || item.name;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= limit) break;
  }
  return merged;
}

export function StoreProvider({ children }) {
  const { user, authLoading } = useAuth();

  const [isDarkMode, setIsDarkMode] = useState(() => {
    try {
      const saved = localStorage.getItem('gymscan_theme');
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      localStorage.setItem('gymscan_theme', isDarkMode ? 'dark' : 'light');
    } catch {}
  }, [isDarkMode]);

  const toggleTheme = useCallback(() => setIsDarkMode((prev) => !prev), []);

  const [mlHealth, setMlHealth] = useState({
    online: false,
    modelsLoaded: false,
    checking: true,
    status: 'checking',
  });
  const [apiHealth, setApiHealth] = useState({
    online: false,
    checked: false,
    status: 'checking',
    chosenModel: null,
    availableModels: [],
    geminiConfigured: false,
  });

  const refreshMlHealth = useCallback(async () => {
    setMlHealth((prev) => ({ ...prev, checking: true }));
    const res = await checkMLHealth();
    setMlHealth({ ...res, checking: false });
    return res;
  }, []);

  const refreshApiHealth = useCallback(async () => {
    try {
      const [hRes, sRes] = await Promise.allSettled([
        fetch('/api/health', { cache: 'no-store' }),
        fetch('/api/scan/status', { cache: 'no-store' }),
      ]);
      const hJson = hRes.status === 'fulfilled' && hRes.value.ok ? await hRes.value.json() : null;
      const sJson = sRes.status === 'fulfilled' && sRes.value.ok ? await sRes.value.json() : null;
      const online = Boolean(hJson?.ok || hJson?.status === 'ok' || sJson);
      const next = {
        online,
        checked: true,
        status: online ? 'online' : 'offline',
        chosenModel: sJson?.model || hJson?.geminiModel || hJson?.gemini?.model || null,
        availableModels: sJson?.availableModels || [],
        geminiTest: sJson?.geminiTest || null,
        geminiConfigured: Boolean(sJson?.geminiConfigured || hJson?.geminiConfigured || hJson?.gemini?.configured),
      };
      setApiHealth(next);
      return next;
    } catch {
      const fallback = {
        online: false,
        checked: true,
        status: 'offline',
        chosenModel: null,
        availableModels: [],
        geminiTest: null,
        geminiConfigured: false,
      };
      setApiHealth(fallback);
      return fallback;
    }
  }, []);

  useEffect(() => {
    const tid = setTimeout(() => {
      refreshApiHealth();
    }, 350);
    return () => clearTimeout(tid);
  }, [refreshApiHealth]);

  useEffect(() => {
    let cancelled = false;
    let timerId = null;

    const pollHealth = async () => {
      const res = await checkMLHealth();
      if (cancelled) return;
      setMlHealth({ ...res, checking: false });
      // Back off cleanly (45-60s) to avoid background network contention in deployed/serverless views
      timerId = setTimeout(pollHealth, res.online ? 45000 : 60000);
    };

    const bootId = setTimeout(pollHealth, 450);
    return () => {
      cancelled = true;
      clearTimeout(bootId);
      if (timerId) clearTimeout(timerId);
    };
  }, []);

  const uidKey = user?.uid && user?.emailVerified ? user.uid : null;
  const historyKey = uidKey ? `gymscan_history_uid_${uidKey}` : null;
  const savedKey = uidKey ? `gymscan_saved_uid_${uidKey}` : null;

  const [scanHistory, setScanHistory] = useState([]);
  const [savedItems, setSavedItems] = useState([]);
  const [historyHydrated, setHistoryHydrated] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!uidKey) {
      setScanHistory([]);
      setSavedItems([]);
      setHistoryHydrated(true);
      return;
    }

    let cancelled = false;
    let localHist = [];
    let localSaved = [];
    try {
      const h = localStorage.getItem(historyKey);
      localHist = h ? JSON.parse(h) : [];
      setScanHistory(localHist);
      const f = localStorage.getItem(savedKey);
      localSaved = f ? JSON.parse(f) : [];
      setSavedItems(localSaved);
    } catch {
      setScanHistory([]);
      setSavedItems([]);
    } finally {
      setHistoryHydrated(true);
    }

    // Merge remote server history/saved cleanly without clobbering newer local scans
    authFetch('/api/user/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (Array.isArray(data.scanHistory) && data.scanHistory.length > 0) {
          setScanHistory((prev) => {
            const merged = mergeById(prev, data.scanHistory, 40);
            writeStorageArraySafe(historyKey, merged, 35);
            return merged;
          });
        }
        if (Array.isArray(data.savedItems) && data.savedItems.length > 0) {
          setSavedItems((prev) => {
            const merged = mergeById(prev, data.savedItems, 40);
            writeStorageArraySafe(savedKey, merged, 35);
            return merged;
          });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [authLoading, uidKey, historyKey, savedKey]);

  const syncToServer = (payload) => {
    if (!uidKey) return;
    const cleaned = {};
    if (payload.scanHistory) {
      cleaned.scanHistory = payload.scanHistory
        .slice(0, 20)
        .map((it) => compactScanRecord(it, { stripLargeThumb: true }));
    }
    if (payload.savedItems) {
      cleaned.savedItems = payload.savedItems
        .slice(0, 20)
        .map((it) => compactScanRecord(it, { stripLargeThumb: true }));
    }
    authFetch('/api/user/data', {
      method: 'POST',
      body: JSON.stringify(cleaned),
    }).catch(() => {});
  };

  const persistHistory = useCallback(
    (next) => {
      setScanHistory(next);
      writeStorageArraySafe(historyKey, next, 35);
      syncToServer({ scanHistory: next });
    },
    [uidKey, historyKey]
  );

  const persistSaved = useCallback(
    (next) => {
      setSavedItems(next);
      writeStorageArraySafe(savedKey, next, 35);
      syncToServer({ savedItems: next });
    },
    [uidKey, savedKey]
  );

  const saveScanToHistory = useCallback(
    (item) => {
      if (!item || item.isSharedSnapshot) return item;
      const canonical = normalizeResult(item);
      const stamped = {
        ...canonical,
        id: canonical.id || `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        scannedAt: canonical.scannedAt || new Date().toISOString(),
      };
      writeDirectResultLookup(stamped);
      setScanHistory((prev) => {
        const next = [stamped, ...prev.filter((x) => x.id !== stamped.id)].slice(0, 40);
        writeStorageArraySafe(historyKey, next, 35);
        syncToServer({ scanHistory: next });
        return next;
      });
      // Synchronize corrected product name & record fields with any matching Saved entry
      setSavedItems((prev) => {
        const hasMatch = prev.some((x) => x.id === stamped.id);
        if (!hasMatch) return prev;
        const nextSaved = prev.map((x) =>
          x.id === stamped.id ? { ...stamped, savedAt: x.savedAt, notes: x.notes || '' } : x
        );
        writeStorageArraySafe(savedKey, nextSaved, 35);
        syncToServer({ savedItems: nextSaved });
        return nextSaved;
      });
      return stamped;
    },
    [uidKey, historyKey, savedKey]
  );

  const toggleSavedItem = useCallback(
    (item) => {
      if (!item) return false;
      const itemId = item.id || item.name;
      let nowSaved = false;
      setSavedItems((prev) => {
        const exists = prev.some((f) => (f.id || f.name) === itemId);
        nowSaved = !exists;
        const next = exists
          ? prev.filter((f) => (f.id || f.name) !== itemId)
          : [{ ...item, id: itemId, savedAt: new Date().toISOString(), notes: item.notes || '' }, ...prev];
        writeStorageArraySafe(savedKey, next, 35);
        syncToServer({ savedItems: next });
        return next;
      });
      return nowSaved;
    },
    [uidKey, savedKey]
  );

  const updateSavedNote = useCallback(
    (id, notes) => {
      persistSaved(savedItems.map((it) => ((it.id || it.name) === id ? { ...it, notes } : it)));
    },
    [savedItems, persistSaved]
  );

  const deleteSavedItem = useCallback(
    (id) => {
      persistSaved(savedItems.filter((it) => (it.id || it.name) !== id));
    },
    [savedItems, persistSaved]
  );

  const deleteHistoryItem = useCallback(
    (id) => {
      persistHistory(scanHistory.filter((it) => (it.id || it.name) !== id));
    },
    [scanHistory, persistHistory]
  );

  const clearHistory = useCallback(() => persistHistory([]), [persistHistory]);

  const findScanById = useCallback(
    (id) => {
      if (id === 'shared') {
        const shared = readSharedReportFromUrl();
        if (shared) return normalizeResult(shared);
      }
      const fromHist = scanHistory.find((s) => s.id === id);
      if (fromHist) return normalizeResult(fromHist);
      const fromSaved = savedItems.find((s) => s.id === id);
      if (fromSaved) return normalizeResult(fromSaved);
      const fromDirect = readDirectResultLookup(id);
      if (fromDirect) return normalizeResult(fromDirect);
      return null;
    },
    [scanHistory, savedItems]
  );

  return (
    <StoreContext.Provider
      value={{
        isDarkMode,
        toggleTheme,
        mlHealth,
        refreshMlHealth,
        apiHealth,
        refreshApiHealth,
        scanHistory,
        savedItems,
        historyHydrated,
        saveScanToHistory,
        toggleSavedItem,
        updateSavedNote,
        deleteSavedItem,
        deleteHistoryItem,
        clearHistory,
        findScanById,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}

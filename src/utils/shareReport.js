const DEFAULT_SHARE_DISCLAIMER =
  "Informational only, not medical or legal advice. Check the official 2026 WADA Prohibited List (effective 1 Jan 2026) and your sport's anti-doping body.";

/**
 * Encodes a concise portable audit snapshot into a shareable URL (?report=...).
 */
export function buildShareableReportUrl(scanResult) {
  const snapshot = {
    name: scanResult?.name || 'Unknown product',
    nameSource: scanResult?.nameSource || 'Unknown',
    brand: scanResult?.brand,
    category: scanResult?.category,
    purityScore: scanResult?.purityScore,
    scoreBlocked: Boolean(scanResult?.scoreBlocked),
    verdict: scanResult?.verdict,
    claimedProtein: scanResult?.claimedProtein,
    sugar: scanResult?.sugar,
    calories: scanResult?.calories,
    servingSize: scanResult?.servingSize,
    bannedSubstancesDetected: (scanResult?.bannedSubstancesDetected || []).slice(0, 5),
    contaminationRisksDetected: (scanResult?.contaminationRisksDetected || []).slice(0, 5),
    whyThisScore: (scanResult?.whyThisScore || []).slice(0, 8),
    ingredientsList: (scanResult?.ingredientsList || []).slice(0, 20).map((i) => ({
      name: i.name,
      badge: i.badge,
      category: i.category,
      mlClass: i.mlClass,
      status: i.status,
      reason: i.reason,
      unrecognized: i.unrecognized,
    })),
    disclaimer: scanResult?.disclaimer || DEFAULT_SHARE_DISCLAIMER,
  };
  const json = JSON.stringify(snapshot);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const base =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'http://localhost:3000/';
  return `${base}?report=${b64}`;
}

/**
 * Lightweight zero-dependency reader for portable shared report URLs (?report=...).
 * Kept separate from pdfReport.js so root chunks stay small.
 */
export function readSharedReportFromUrl() {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('report');
    if (!token) return null;
    const b64 = token.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64 + '==='.slice((b64.length + 3) % 4);
    const bin = atob(pad);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? { ...parsed, isSharedSnapshot: true } : null;
  } catch {
    return null;
  }
}

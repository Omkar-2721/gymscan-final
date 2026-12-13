import { preprocessImageInBrowser, loadOrientedDrawable } from '../utils/imagePreprocess.js';
import {
  recognizeWithVariants,
  parseLabelAndMatch,
  extractMacrosFromOCR,
  normalizeOcrToken,
  classifyPhotoTextType,
  levenshteinSimilarity,
} from '../utils/ocrEngine.js';
import {
  detectBarcodeFromCanvasOrImage,
  lookupBarcodeOpenFoodFacts,
} from '../utils/barcodeScanner.js';
import { RAW_CATALOG_ITEMS } from '../data/supplementCatalog.js';
import { getFreshIdToken } from '../lib/apiClient.js';
import { computeScanHash, getCachedExtraction, setCachedExtraction } from './cache.js';
import { normalizeNutritionSnapshot } from './resultSchema.js';

const PLACEHOLDER_NAMES = new Set([
  'shopping',
  'download',
  'downloads',
  'image',
  'img',
  'photo',
  'picture',
  'pic',
  'screenshot',
  'untitled',
  'camera',
  'scan',
  'file',
  'upload',
  'product',
  'whatsapp image',
  'camera label scan',
  'camera scan',
  'live stabilized label',
  'pasted supplement label',
  'custom scanned label',
  'scanned supplement',
  'unknown',
  'unknown product',
  'unknown product - tap to name it',
]);

/**
 * Accepts ONLY genuine human-entered product titles; rejects file names, extensions, timestamps, and UI placeholders.
 */
export function cleanProductHint(hint) {
  const s = String(hint || '').trim();
  if (!s || s.length < 2) return null;

  // Reject anything that looks like a file path or file extension
  if (/\.(jpe?g|png|webp|heic|gif|bmp|tiff?|pdf|svg|txt)$/i.test(s)) {
    return null;
  }

  // Reject camera/device/screenshot filenames like IMG_20261212_001, PXL_..., DSC_..., WhatsApp Image ...
  if (/^(?:img|pxl|dsc|dcim|mvimg|screenshot|whatsapp[\s_-]*image|photo|image|pic|camera|scan|file|upload|download|shopping|untitled|tmp|temp)[\s_()-]*[\d\s_()-]*$/i.test(s)) {
    return null;
  }

  // Reject purely numeric timestamps / random IDs
  if (/^[\d\s_-]{5,}$/.test(s)) {
    return null;
  }

  const normalized = s.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const alphaOnly = normalized.replace(/\d+/g, '').trim();
  if (!alphaOnly || PLACEHOLDER_NAMES.has(normalized) || PLACEHOLDER_NAMES.has(alphaOnly)) {
    return null;
  }

  return s.slice(0, 90);
}

/**
 * Strict Brand + Product-Line matching (BOTH brand AND specific SKU line required — no loose tokens like 'mb' or 'atom').
 */
const TIGHT_CATALOG_RULES = [
  { id: 'cat-mb-biozyme-isozero', brandRe: /\b(?:m[u0]sc[l1i]e\s*b[l1i]aze|mb|b[i1l][o0]zyme)\b/i, lineRe: /\bb[i1l][o0]zyme\s*[i1l]s[o0][\s-]*zer[o0]\b|\b[i1l]s[o0][\s-]*zer[o0]\s*100%/i },
  { id: 'cat-mb-biozyme-performance', brandRe: /\b(?:m[u0]sc[l1i]e\s*b[l1i]aze|mb|b[i1l][o0]zyme)\b/i, lineRe: /\b(?:b[i1l][o0]zyme|perf[o0]rm[ae]nce\s*wh[e3]y|50%\s*higher\s*prot)\b/i },
  { id: 'cat-mb-creamp', brandRe: /\b(?:m[u0]sc[l1i]e\s*b[l1i]aze|mb|creamp)\b/i, lineRe: /\bcreamp\b/i },
  { id: 'cat-on-serious-mass', brandRe: /\b(?:optimum\s*nutrition|serious\s*mass)\b/i, lineRe: /\bserious\s*mass\b/i },
  { id: 'cat-on-creatine', brandRe: /\boptimum\s*nutrition\b/i, lineRe: /\b(?:micronized\s*)?creatine\b/i },
  { id: 'cat-on-gold-standard', brandRe: /\b(?:optimum\s*nutrition|gold\s*standard|100%\s*whey)\b/i, lineRe: /\bgold\s*standard(?:\s*100%|\s*whey)?\b/i },
  { id: 'cat-dymatize-iso100', brandRe: /\b(?:dymatize|iso[\s-]*100)\b/i, lineRe: /\biso[\s-]*100\b/i },
  { id: 'cat-isopure-zero-carb', brandRe: /\b(?:isopure|zero\s*carb)\b/i, lineRe: /\b(?:zero\s*carb|isopure)\b/i },
  { id: 'cat-myprotein-impact-whey', brandRe: /\b(?:my\s*protein|impact\s*whey)\b/i, lineRe: /\bimpact\s*whey\b/i },
  { id: 'cat-muscletech-nitrotech', brandRe: /\b(?:muscle\s*tech|n[i1l]tr[o0][\s-]*t[e3]ch)\b/i, lineRe: /\bn[i1l]tr[o0][\s-]*t[e3]ch\b/i },
  { id: 'cat-wellcore-creatine', brandRe: /\bwell\s*c[o0]re\b/i, lineRe: /\b(?:creatine|micronized|monohydrate)\b/i },
  { id: 'cat-cellucor-c4', brandRe: /\b(?:cellucor|c4\s*(?:original|pre|energy|sport))\b/i, lineRe: /\bc4\b/i },
  { id: 'cat-bsn-syntha6', brandRe: /\b(?:bsn|syntha[\s-]*6)\b/i, lineRe: /\bsyntha[\s-]*6\b/i },
  { id: 'cat-bigmuscles-crude', brandRe: /\bbig\s*muscles?\b/i, lineRe: /\bcrude\s*whey\b/i },
  { id: 'cat-bigmuscles-gold', brandRe: /\bbig\s*muscles?\b/i, lineRe: /\b(?:gold\s*whey|premium\s*gold|100%\s*whey|frotein)\b/i },
  { id: 'cat-labrada-mass', brandRe: /\blabrada\b/i, lineRe: /\b(?:muscle\s*mass|mass\s*gainer)\b/i },
  { id: 'cat-nutrabay-pure-whey', brandRe: /\bnutrabay\b/i, lineRe: /\b(?:pure|gold|whey|concentrate|isolate)\b/i },
  { id: 'cat-gnc-pro-whey', brandRe: /\bgnc\b/i, lineRe: /\bpro\s*performance\b/i },
  { id: 'cat-asitis-atom', brandRe: /\b(?:as[\s-]*it[\s-]*is|atom)\b/i, lineRe: /\bat[o0]m\s*(?:whey|performance|isolate)\b|\bas[\s-]*it[\s-]*is.*atom\b/i },
  { id: 'cat-asitis-raw-whey', brandRe: /\bas[\s-]*it[\s-]*is\b/i, lineRe: /\b(?:atom|raw\s*whey)\b/i },
  { id: 'cat-nakpro-platinum-stevia', brandRe: /\bnakpro\b/i, lineRe: /\bplatinum\b/i },
  { id: 'cat-nakpro-gold', brandRe: /\bnakpro\b/i, lineRe: /\b(?:gold|perform|whey|impact)\b/i },
  { id: 'cat-twt-unflavored-isolate', brandRe: /\bwhole\s*truth\b/i, lineRe: /\bwhey\s*(?:isolate|protein)\b/i },
  { id: 'cat-fastup-plant-isolate', brandRe: /\bfast\s*(?:&|and)?\s*up\b/i, lineRe: /\b(?:plant|vegan|pea|whey)\b/i },
  { id: 'cat-yogabar-almond', brandRe: /\byogabar\b/i, lineRe: /\b(?:almond\s*fudge|protein\s*bar)\b/i },
  { id: 'cat-ritebite-choco', brandRe: /\brite\s*bite\b/i, lineRe: /\bmax\s*protein\b/i },
  { id: 'cat-avvatar-isorich', brandRe: /\bavvatar\b/i, lineRe: /\bis[o0]r[i1l]ch\b/i },
  { id: 'cat-avvatar-whey', brandRe: /\bavvatar\b/i, lineRe: /\b(?:performance\s*whey|whey\s*protein)\b/i },
  { id: 'cat-rule1-whey', brandRe: /\b(?:rule\s*(?:one|1)|r1\s*whey)\b/i, lineRe: /\b(?:whey|isolate|blend)\b/i },
  { id: 'cat-hk-vitals-whey', brandRe: /\b(?:health\s*kart|hk\s*vitals)\b/i, lineRe: /\b(?:perform|whey|protein)\b/i },
  { id: 'cat-beastlife-whey', brandRe: /\bbeast\s*life\b/i, lineRe: /\b(?:whey|concentrate|isolate|protein)\b/i },
  { id: 'cat-scitron-whey', brandRe: /\bscitron\b/i, lineRe: /\b(?:whey|advance|essential|protein)\b/i },
];

const GENERIC_CATALOG_STOPWORDS = new Set([
  'whey',
  'protein',
  'isolate',
  'concentrate',
  'blend',
  'powder',
  'nutrition',
  'supplements',
  'supplement',
  '100',
  'rich',
  'chocolate',
  'double',
  'vanilla',
  'unflavored',
  'bar',
  'mass',
  'gainer',
  'creatine',
  'monohydrate',
  'pre',
  'workout',
  'performance',
  'clean',
  'pure',
]);

/**
 * Computes honest extraction confidence strictly from real matched ingredients
 * and the presence of readable nutrition fields (never raw OCR character confidence).
 */
export function computeExtractionConfidence({
  recognizedCount = 0,
  totalCount = 0,
  protein_g = null,
  sugar_g = null,
  servingSize = null,
  calories = null,
  carbs_g = null,
  fat_g = null,
  caffeine_mg = null,
} = {}) {
  const matchRate = totalCount > 0 ? recognizedCount / totalCount : 0;
  const nutPresent = [
    servingSize,
    protein_g,
    sugar_g,
    calories,
    carbs_g,
    fat_g,
    caffeine_mg,
  ].filter((v) => v !== null && v !== undefined && String(v).trim() !== '').length;
  const nutRatio = Math.min(1, nutPresent / 3);
  if (totalCount === 0 && nutPresent === 0) return 0;
  return Math.max(0, Math.min(98, Math.round(matchRate * 75 + nutRatio * 25)));
}

/**
 * Fuzzy + exact brand and product-line matcher against src/data/supplementCatalog.js.
 * Works even with minor OCR typos while rejecting loose standalone filler words ('mb', 'atom', etc.).
 */
export function matchFrontLabelCatalog(rawText, detectedBrand = null) {
  // Exclude Ingredients / Distributed-by text so back-panel filler phrases never trigger catalog hits
  const frontOnlyLines = stripIngredientsAndDistributorText(rawText || '');
  const normalized = normalizeOcrToken(frontOnlyLines.join('\n'));
  const lower = normalized.toLowerCase();
  if (!lower || lower.length < 3) return null;

  // 1. Exact tight regex rules first
  for (const rule of TIGHT_CATALOG_RULES) {
    if (rule.brandRe.test(normalized) && rule.lineRe.test(normalized)) {
      const item = RAW_CATALOG_ITEMS.find((c) => c.id === rule.id);
      if (item) return item;
    }
  }

  // 2. Fuzzy token comparison against RAW_CATALOG_ITEMS (requires brand match + distinctive product words)
  const ocrWords = lower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
  if (ocrWords.length < 2) return null;

  let bestItem = null;
  let bestScore = 0;

  for (const item of RAW_CATALOG_ITEMS) {
    const brandClean = String(item.brand || '')
      .toLowerCase()
      .replace(/\(.*?\)/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .trim();
    const brandTokens = brandClean.split(/\s+/).filter((w) => w.length >= 3);
    if (brandTokens.length === 0) continue;

    // Check brand presence either from detectedBrand or fuzzy >= 0.78 word similarity in OCR text
    let brandMatched = Boolean(
      detectedBrand && brandClean.includes(detectedBrand.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim())
    );
    if (!brandMatched) {
      brandMatched = brandTokens.every((bt) =>
        ocrWords.some((ow) => ow === bt || (ow.length >= 4 && levenshteinSimilarity(ow, bt) >= 0.78))
      );
    }
    if (!brandMatched) continue;

    const lineTokens = String(item.name || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !GENERIC_CATALOG_STOPWORDS.has(w));
    if (lineTokens.length === 0) continue;

    let hitCount = 0;
    for (const lt of lineTokens) {
      if (ocrWords.some((ow) => ow === lt || (ow.length >= 4 && levenshteinSimilarity(ow, lt) >= 0.76))) {
        hitCount++;
      }
    }
    const lineCoverage = hitCount / lineTokens.length;
    if (hitCount >= 1 && lineCoverage >= 0.45 && lineCoverage > bestScore) {
      bestScore = lineCoverage;
      bestItem = item;
    }
  }

  return bestItem;
}

const EXTRACT_TIMEOUT_MS = 18000;

export function formatExtractErrorMessage(errorCode, rawReason = '', httpStatus = 0) {
  switch (errorCode) {
    case 'no_key':
      return 'Vision AI is off (GEMINI_API_KEY missing in server/.env) — fell back to offline Tesseract.js OCR. Add a free Gemini key in server/.env to enable Vision AI.';
    case 'auth_not_configured':
      return 'Vision AI blocked (503 auth_not_configured: Firebase Admin not configured in server/.env) — fell back to offline Tesseract.js OCR. Configure Firebase Admin or set DEV_SKIP_AUTH=true locally.';
    case 'timeout':
      return 'Vision AI timed out after 30s (including automatic retry) — fell back to offline Tesseract.js OCR. Try clearer or fewer label photos.';
    case 'rate_limited':
      return 'Vision AI rate limit reached (429 rate_limited) — fell back to offline Tesseract.js OCR. Please wait a minute before scanning again.';
    case 'quota':
      return 'Gemini API quota exceeded (429 quota) — fell back to offline Tesseract.js OCR. Check your Google AI Studio quota or billing.';
    case 'bad_json':
      return 'Vision AI returned an unexpected response format (bad_json) — fell back to offline Tesseract.js OCR.';
    case 'auth_required':
      return 'Session auth token missing or expired — fell back to offline Tesseract.js OCR. Sign in again to use cloud Vision AI.';
    case 'EMAIL_NOT_VERIFIED':
      return 'Email address is not verified yet — fell back to offline Tesseract.js OCR.';
    case 'server_unreachable':
      return 'Express API server (/api/scan/extract) is unreachable — fell back to offline Tesseract.js OCR. Start the backend with npm run dev:all or npm run dev:server.';
    default:
      if (httpStatus === 503) {
        return rawReason || 'Vision AI unavailable (HTTP 503) — fell back to offline Tesseract.js OCR.';
      }
      return rawReason || 'Vision AI unavailable — fell back to offline Tesseract.js OCR.';
  }
}

const KNOWN_BRAND_DEFS = [
  { name: 'Optimum Nutrition', regex: /\boptimum\s+nutrition\b/i },
  { name: 'MuscleBlaze', regex: /\bmuscle\s*blaze\b/i },
  { name: 'HealthKart', regex: /\bhealth\s*kart\b/i },
  { name: 'Dymatize', regex: /\bdymatize\b/i },
  { name: 'MyProtein', regex: /\bmy\s*protein\b/i },
  { name: 'The Whole Truth', regex: /\bthe\s+whole\s+truth\b/i },
  { name: 'AS-IT-IS Nutrition', regex: /\bas[\s-]*it[\s-]*is(?:\s+nutrition)?\b|\basitis\b/i },
  { name: 'RiteBite Max Protein', regex: /\brite\s*bite\b/i },
  { name: 'Wellbeing Nutrition', regex: /\bwellbeing\s+nutrition\b/i },
  { name: 'Ronnie Coleman', regex: /\bronnie\s+coleman\b/i },
  { name: 'Transparent Labs', regex: /\btransparent\s+labs\b/i },
  { name: 'BPI Sports', regex: /\bbpi\s+sports\b/i },
  { name: 'Rule 1', regex: /\brule\s*(?:one|1)\b/i },
  { name: 'BigMuscles', regex: /\bbig\s*muscles\b/i },
  { name: 'MuscleTech', regex: /\bmuscle\s*tech\b/i },
  { name: 'MusclePharm', regex: /\bmuscle\s*pharm\b/i },
  { name: 'Fast&Up', regex: /\bfast\s*(?:&|and)\s*up\b/i },
  { name: 'Isopure', regex: /\bisopure\b/i },
  { name: 'Avvatar', regex: /\bavvatar\b/i },
  { name: 'NAKPRO', regex: /\bnakpro\b/i },
  { name: 'Nutrabay', regex: /\bnutrabay\b/i },
  { name: 'Yogabar', regex: /\byogabar\b|\byoga\s+bar\b/i },
  { name: 'Cellucor', regex: /\bcellucor\b/i },
  { name: 'Labrada', regex: /\blabrada\b/i },
  { name: 'Scitron', regex: /\bscitron\b/i },
  { name: 'Redcon1', regex: /\bredcon\s*1\b/i },
  { name: 'AllMax', regex: /\ballmax\b/i },
  { name: 'Kaged', regex: /\bkaged\b/i },
  { name: 'Nutrex', regex: /\bnutrex\b/i },
  { name: 'GNC', regex: /\bgnc\b/i },
  { name: 'BSN', regex: /\bbsn\b/i },
  { name: 'Ghost', regex: /\bghost\b/i },
  { name: 'OZiva', regex: /\boziva\b/i },
  { name: 'Cosmix', regex: /\bcosmix\b/i },
  { name: 'Wellcore', regex: /\bwellcore\b/i },
  { name: 'Procel', regex: /\bprocel\b/i },
  { name: 'BeastLife', regex: /\bbeast\s*life\b/i },
  { name: 'FuelOne', regex: /\bfuel\s*one\b/i },
  { name: 'TrueForm Sports', regex: /\btrue\s*form\b/i },
  { name: 'Six Pack Nutrition', regex: /\bsix\s*pack\s+nutrition\b/i },
];

function matchBrandFuzzy(frontBlob, ocrLines = []) {
  let brand = null;
  let bestBrandScore = 0;

  for (const def of KNOWN_BRAND_DEFS) {
    if (def.regex.test(frontBlob)) {
      let score = def.name.length + 10;
      const inBboxTop = (ocrLines || []).some(
        (ln) => def.regex.test(ln.text || '') && !NON_TITLE_LINE_RE.test(ln.text || '') && (ln.height || 0) >= 24
      );
      if (inBboxTop) score += 20;
      if (score > bestBrandScore) {
        bestBrandScore = score;
        brand = def.name;
      }
    }
  }
  if (brand) return brand;

  // Fuzzy n-gram fallback for minor OCR misreads (e.g. "MuscIeBlaze", "Optirnum Nutrition")
  const words = String(frontBlob || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  if (words.length === 0) return null;

  let bestFuzzySim = 0;
  for (const def of KNOWN_BRAND_DEFS) {
    const target = def.name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const targetWordCount = target.split(' ').length;
    if (target.length <= 3) continue; // avoid fuzzy matching tiny 3-letter acronyms like GNC/BSN
    for (let i = 0; i <= words.length - targetWordCount; i++) {
      const gram = words.slice(i, i + targetWordCount).join(' ');
      if (Math.abs(gram.length - target.length) > 3) continue;
      const sim = levenshteinSimilarity(gram, target);
      if (sim >= 0.80 && sim > bestFuzzySim) {
        bestFuzzySim = sim;
        brand = def.name;
      }
    }
  }
  return brand;
}

const NON_TITLE_LINE_RE = /^(?:supplement\s+facts|nutrition\s+facts|nutritional\s+information|serving\s+size|servings\s+per|amount\s+per|calories|energy|total\s+fat|total\s+carb|total\s+sugar|sugars?|protein\s*(?::|\d|per\b)|ingredients?|other\s+ingredients?|active\s+ingredients?|contains\s*:|allergen|directions|suggested\s+use|warn[i1l]ng|caution|manufactured|distributed|marketed|packed|imported|best\s+before|batch|fssai|customer\s+care|%?\s*daily\s+value)/i;

function stripIngredientsAndDistributorText(rawText) {
  const lines = String(rawText || '').split(/\r?\n/);
  const frontLines = [];
  let inIngredientsBlock = false;

  for (const rawLine of lines) {
    const ln = normalizeOcrToken(rawLine).trim();
    if (!ln) continue;

    if (/^(?:other\s+ingredients|ingredients|active\s+ingredients)\s*[:\-]/i.test(ln)) {
      inIngredientsBlock = true;
      continue;
    }
    if (inIngredientsBlock) {
      if (/^(?:contains|allergen|directions|suggested\s+use|warn[i1l]ng|caution)\b/i.test(ln)) {
        inIngredientsBlock = false;
      }
      continue;
    }
    if (/\b(?:distributed|manufactured|marketed|packed|imported)\s+(?:for|by)\b|\bfssai\b|\blic\.?\s*no\b/i.test(ln)) {
      continue;
    }
    frontLines.push(ln);
  }
  return frontLines;
}

const KNOWN_PRODUCT_LINE_RE = /\b(gold\s+standard(?:\s+100%)?\s+whey|biozyme\s+(?:performance\s+whey|iso[\s-]*zero)|iso[\s-]*100|nitro[\s-]*tech(?:\s+100%\s+whey)?|serious\s+mass|c4\s+original|syntha[\s-]*6|impact\s+whey(?:\s+isolate)?|zero\s+carb(?:\s+100%)?\s+(?:whey\s+)?isolate|pro\s+performance(?:\s+100%)?\s+whey|crude\s+whey|premium\s+gold\s+whey|muscle\s+mass\s+gainer|isorich\s+whey|r1\s+whey\s+blend|creapure(?:\s+100%)?\s+creatine|micronized\s+creatine\s*(?:monohydrate|powder)?|100%\s+whey\s+(?:isolate|protein|blend|gold)|hydrolyzed\s+whey\s+isolate)\b/i;

function inferCategoryFromText(text) {
  const lower = (text || '').toLowerCase();
  if (/pre[\s-]*workout|citrulline|beta[\s-]*alanine|caffeine anhydrous|dmaa|dmha/.test(lower)) {
    return 'Pre-Workout';
  }
  if (/mass gainer|weight gainer|serious mass|super mass/.test(lower)) {
    return 'Mass Gainer';
  }
  if (/creatine monohydrate|creapure|micronized creatine/.test(lower)) {
    return 'Creatine';
  }
  if (/bcaa|essential amino|eaa|intra[\s-]*workout/.test(lower)) {
    return 'BCAA / Intra-Workout';
  }
  if (/fat burner|thermogenic|l-carnitine|synephrine|yohimbine/.test(lower)) {
    return 'Fat Burner';
  }
  if (/protein bar|rolled oats|cocoa butter|dates/.test(lower)) {
    return 'Protein Bar';
  }
  if (/energy drink|taurine.*caffeine|carbonated water.*caffeine/.test(lower)) {
    return 'Energy Drink';
  }
  if (/whey.*isolate|hydrolyzed whey isolate/i.test(lower)) {
    return 'Whey Isolate';
  }
  if (/whey|casein|pea protein|soy protein|prot[e3]?[i1l]?n|proten/i.test(lower)) {
    return 'Whey Blend';
  }
  return null;
}

export function extractMetadataFromText(rawText, userTypedName = null, ocrLines = []) {
  const clean = normalizeOcrToken(rawText || '');
  const lower = clean.toLowerCase();

  const frontClaims = [];
  if (/\bsugar\s*free\b|\b0\s*g?\s*sugar\b|\bzero\s*sugar\b|\bno\s*added\s*sugar\b/i.test(lower)) {
    frontClaims.push('Sugar Free');
  }
  if (/100%\s*(?:whey\s*)?(?:protein\s*)?isolate|\bpure\s*isolate\b/i.test(lower)) {
    frontClaims.push('100% Whey Isolate');
  }
  if (/clinically\s*dosed|full\s*transparency|transparent\s*label/i.test(lower)) {
    frontClaims.push('Clinically Dosed');
  }
  const proteinClaimMatch = lower.match(/(\d{2})\s*g\s*(?:pure\s*)?protein/);
  if (proteinClaimMatch) {
    frontClaims.push(`${proteinClaimMatch[1]}g Protein`);
  }

  let caffeineMg = null;
  const cafMatch = lower.match(/caffeine[^0-9\n]{0,20}(\d{2,4})\s*mg\b/i);
  if (cafMatch) {
    caffeineMg = parseInt(cafMatch[1], 10);
  }

  const allergens = [];
  if (/\bmilk\b|\bwhey\b|\bcasein\b|\blactose\b/.test(lower)) allergens.push('Milk');
  if (/\bsoy\b|\bsoya\b/.test(lower)) allergens.push('Soy');
  if (/\bgluten\b|\bwheat\b/.test(lower)) allergens.push('Gluten');
  if (/\bpeanut\b|\btree nut\b|\balmond\b|\bhazelnut\b/.test(lower)) allergens.push('Nuts');
  if (/\begg\b|\balbumin\b/.test(lower)) allergens.push('Eggs');

  const warnings = [];
  const warnMatch = clean.match(/warn[i1l]ng[s]?\s*[:\-]?\s*([^\n]{10,180})/i);
  if (warnMatch) warnings.push(warnMatch[1].trim());
  if (/not recommended for children|18\+|under 18|pregnant|nursing/i.test(lower)) {
    warnings.push('Not intended for individuals under 18, pregnant, or nursing women.');
  }

  // Front-only lines (excluding Ingredients body & Manufactured/Distributed by footer)
  const frontLines = stripIngredientsAndDistributorText(rawText || '');
  const frontBlob = frontLines.join('\n');

  // Determine highest-scoring exact or fuzzy brand outside ingredients/distributor text
  const brand = matchBrandFuzzy(frontBlob, ocrLines);

  // Pick largest/boldest OCR heading on front pack when bounding-box height metadata is present
  let tallestTitle = null;
  if (Array.isArray(ocrLines) && ocrLines.length > 0) {
    const candidateLines = ocrLines
      .map((ln) => ({
        text: normalizeOcrToken(ln.text || ''),
        height: Number(ln.height || (ln.bbox ? (ln.bbox.y1 ?? 0) - (ln.bbox.y0 ?? 0) : 0)),
        confidence: Number(ln.confidence ?? 0),
      }))
      .filter(
        (ln) =>
          ln.text.length >= 4 &&
          ln.height >= 16 &&
          ln.confidence >= 25 &&
          /[a-zA-Z]{3,}/.test(ln.text) &&
          !NON_TITLE_LINE_RE.test(ln.text) &&
          !/\b(?:distributed|manufactured|marketed|packed|imported)\s+(?:for|by)\b/i.test(ln.text)
      );

    if (candidateLines.length > 0) {
      const maxH = Math.max(...candidateLines.map((c) => c.height));
      const boldLines = candidateLines
        .filter((c) => c.height >= maxH * 0.65)
        .slice(0, 2)
        .map((c) => c.text);
      const joined = cleanProductHint(boldLines.join(' ').trim());
      if (joined && joined.length >= 4) {
        tallestTitle = joined;
      }
    }
  }

  // Product line phrase match from front text (when no bbox heading was extracted)
  let productLineMatch = null;
  const lineM = frontBlob.match(KNOWN_PRODUCT_LINE_RE);
  if (lineM && lineM[1]) {
    productLineMatch = lineM[1].trim();
  }

  // Fallback heading above the first Supplement/Nutrition Facts block (e.g. "APEX PURE ISOLATE WHEY")
  let topPanelHeading = null;
  if (!tallestTitle && !(brand && productLineMatch)) {
    const rawLinesList = String(rawText || '')
      .split(/\r?\n/)
      .map((s) => normalizeOcrToken(s).replace(/^[|\[\]()*\s]+|[|\[\]()*\s]+$/g, '').trim())
      .filter(Boolean);
    const factsIdx = rawLinesList.findIndex((ln) =>
      /^(?:supplement\s+facts|nutrition(?:al)?\s+(?:facts|information)|(?:other\s+)?ingredients?\s*[:\-])/i.test(ln)
    );
    if (factsIdx > 0) {
      const preLines = rawLinesList
        .slice(0, factsIdx)
        .filter(
          (ln) =>
            ln.length >= 4 &&
            !NON_TITLE_LINE_RE.test(ln) &&
            !/\b(?:distributed|manufactured|marketed|packed|imported)\s+(?:for|by)\b|\bfssai\b/i.test(ln) &&
            /\b[a-zA-Z]{3,}\b.*\b[a-zA-Z]{3,}\b/.test(ln)
        );
      if (preLines.length > 0) {
        const candidate = cleanProductHint(preLines.slice(0, 2).join(' '));
        if (candidate && candidate.length >= 5) {
          topPanelHeading = candidate;
        }
      }
    }
  }

  const sanitizedTyped = cleanProductHint(userTypedName);
  let productName = null;
  let nameSource = 'Unknown';

  if (sanitizedTyped) {
    productName = sanitizedTyped;
    nameSource = 'Typed';
  } else if (tallestTitle) {
    productName =
      brand && !tallestTitle.toLowerCase().includes(brand.toLowerCase())
        ? `${brand} ${tallestTitle}`.slice(0, 90)
        : tallestTitle;
    nameSource = 'Read from label';
  } else if (brand && productLineMatch) {
    productName = productLineMatch.toLowerCase().includes(brand.toLowerCase())
      ? productLineMatch
      : `${brand} ${productLineMatch}`;
    nameSource = 'Read from label';
  } else if (topPanelHeading) {
    productName =
      brand && !topPanelHeading.toLowerCase().includes(brand.toLowerCase())
        ? `${brand} ${topPanelHeading}`.slice(0, 90)
        : topPanelHeading;
    nameSource = 'Read from label';
  }

  return {
    productName,
    nameSource,
    brand,
    category: inferCategoryFromText(clean),
    frontClaims,
    caffeine_mg: caffeineMg,
    allergens,
    warnings,
  };
}

export function isLikelyNonLabel(rawText, matchedCount, macros) {
  const alphaWords = (rawText || '').match(/[a-zA-Z]{3,}/g) || [];
  const lower = (rawText || '').toLowerCase();
  const hasDomainClues =
    /ingredient|ingred|supplement|nutrition|serving|prot[e3]?[i1l]?n|proten|sugar|calorie|kcal|mg\b|wh[e3]y|creatin|caffeine|scoop|allergen|warning|contains|bcaa|glutamine|citrulline|taurine|beta[\s-]*alanine|electrolyte|vitamin|capsule|powder|flavour|flavor|biozyme|isolate|muscleblaze|optimum|gold\s*standard|dymatize|isopure|myprotein|avvatar|nakpro|as[\s-]*it[\s-]*is|nitrotech|nitro[\s-]*tech|syntha|wellcore|bigmuscles|labrada|nutrabay|healthkart|cellucor|beastlife|scitron|rule\s*1|mass\s*gainer/i.test(
      lower
    );
  const hasMacros =
    macros &&
    (macros.proteinG != null ||
      macros.sugarG != null ||
      macros.calories != null ||
      macros.servingSizeG != null);
  if (alphaWords.length < 4 && matchedCount === 0 && !hasDomainClues && !hasMacros) {
    return true;
  }
  if (!hasDomainClues && matchedCount === 0 && alphaWords.length < 18) {
    return true;
  }
  return false;
}

export const MAX_EXTRACT_IMAGE_SIDE = 1800;
export const DEFAULT_EXTRACT_JPEG_QUALITY = 0.82;
export const EXTRACT_QUALITY_STEPS = [0.82, 0.75, 0.68, 0.6];
export const MAX_EXTRACT_PHOTO_BYTES = 700 * 1024;
export const MAX_EXTRACT_REQUEST_BYTES = 6 * 1024 * 1024;
export const PAYLOAD_TOO_LARGE_MSG =
  'Photos are too large, please retake or upload smaller photos';

export function estimateDataUrlBytes(dataUrl) {
  const s = String(dataUrl || '');
  const idx = s.indexOf('base64,');
  if (idx === -1) return s.length;
  const b64Len = s.length - (idx + 7);
  return Math.floor((b64Len * 3) / 4);
}

/**
 * Resizes and compresses a single image (File, Blob, Canvas, or DataURL) in browser Canvas:
 * - Decodes EXIF orientation via loadOrientedDrawable
 * - Downscales longest side to at most 1800px (never upscales small images)
 * - Exports JPEG starting at quality 0.82, stepping down (0.75, 0.68, 0.6) to stay under 700 KB
 */
export async function compressImageForExtract(
  fileOrSource,
  {
    maxSide = MAX_EXTRACT_IMAGE_SIDE,
    initialQuality = DEFAULT_EXTRACT_JPEG_QUALITY,
    maxBytes = MAX_EXTRACT_PHOTO_BYTES,
    minQualityStepIndex = 0,
    customEncodeFn = null,
  } = {}
) {
  const qualitySchedule = EXTRACT_QUALITY_STEPS.slice(minQualityStepIndex);

  if (typeof customEncodeFn === 'function') {
    for (const q of qualitySchedule) {
      const encoded = await customEncodeFn(fileOrSource, { maxSide, quality: q });
      const byteSize = estimateDataUrlBytes(encoded);
      if (byteSize <= maxBytes || q === qualitySchedule[qualitySchedule.length - 1]) {
        return { dataUrl: encoded, byteSize, qualityUsed: q, maxSideUsed: maxSide };
      }
    }
  }

  if (typeof document === 'undefined') {
    if (typeof fileOrSource === 'string' && fileOrSource.startsWith('data:image/')) {
      return {
        dataUrl: fileOrSource,
        byteSize: estimateDataUrlBytes(fileOrSource),
        qualityUsed: initialQuality,
        maxSideUsed: maxSide,
      };
    }
    throw new Error('Browser canvas unavailable for image compression.');
  }

  const loaded = await loadOrientedDrawable(fileOrSource);
  try {
    const srcW = loaded.width || 1000;
    const srcH = loaded.height || 1000;
    const sideSteps = [maxSide, Math.min(maxSide, 1400), Math.min(maxSide, 1100)];

    let bestDataUrl = null;
    let bestBytes = Infinity;
    let bestQuality = qualitySchedule[qualitySchedule.length - 1];
    let bestSide = maxSide;

    for (let sIdx = 0; sIdx < sideSteps.length; sIdx++) {
      const activeMaxSide = sideSteps[sIdx];
      const scale = Math.min(1, activeMaxSide / Math.max(srcW, srcH));
      const targetW = Math.max(1, Math.round(srcW * scale));
      const targetH = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(loaded.drawable, 0, 0, targetW, targetH);

      const qList = sIdx === 0 ? qualitySchedule : [0.6];
      for (const q of qList) {
        const jpegUrl = canvas.toDataURL('image/jpeg', q);
        const bytes = estimateDataUrlBytes(jpegUrl);
        if (bytes < bestBytes) {
          bestDataUrl = jpegUrl;
          bestBytes = bytes;
          bestQuality = q;
          bestSide = Math.max(targetW, targetH);
        }
        if (bytes <= maxBytes) {
          return {
            dataUrl: jpegUrl,
            width: targetW,
            height: targetH,
            byteSize: bytes,
            qualityUsed: q,
            maxSideUsed: Math.max(targetW, targetH),
          };
        }
      }
    }

    return {
      dataUrl: bestDataUrl,
      byteSize: bestBytes,
      qualityUsed: bestQuality,
      maxSideUsed: bestSide,
    };
  } finally {
    loaded.cleanup?.();
  }
}

/**
 * Prepares up to 4 photos for POST /api/scan/extract:
 * - Each photo <= 1800px longest side, <= 700 KB JPEG
 * - Total JSON request body strictly < 6 MB (stepping down quality 0.75 -> 0.68 -> 0.6 if needed)
 * - Keeps original images untouched in caller scope for OCR fallback / thumbnailing
 */
export async function prepareImagesForExtractRequest(files = [], options = {}) {
  const capped = Array.isArray(files) ? files.filter(Boolean).slice(0, 4) : [];
  if (capped.length === 0) {
    return {
      images: [],
      stats: { photoCount: 0, perPhotoBytes: [], totalRequestBytes: 0, qualitiesUsed: [] },
    };
  }

  let results = await Promise.all(
    capped.map((src) => compressImageForExtract(src, options))
  );

  let payloadUrls = results.map((r) => r.dataUrl);
  let totalRequestBytes = JSON.stringify({ images: payloadUrls }).length;

  for (let stepIdx = 1; stepIdx < EXTRACT_QUALITY_STEPS.length; stepIdx++) {
    if (totalRequestBytes <= MAX_EXTRACT_REQUEST_BYTES) break;
    const stepQuality = EXTRACT_QUALITY_STEPS[stepIdx];
    const perPhotoCap = Math.min(
      MAX_EXTRACT_PHOTO_BYTES,
      Math.floor((MAX_EXTRACT_REQUEST_BYTES * 0.7) / capped.length)
    );
    results = await Promise.all(
      capped.map((src) =>
        compressImageForExtract(src, {
          ...options,
          initialQuality: stepQuality,
          minQualityStepIndex: stepIdx,
          maxBytes: perPhotoCap,
        })
      )
    );
    payloadUrls = results.map((r) => r.dataUrl);
    totalRequestBytes = JSON.stringify({ images: payloadUrls }).length;
  }

  return {
    images: payloadUrls,
    stats: {
      photoCount: payloadUrls.length,
      perPhotoBytes: results.map((r) => r.byteSize),
      totalRequestBytes,
      qualitiesUsed: results.map((r) => r.qualityUsed),
    },
  };
}

async function singleGeminiExtractAttempt(dataUrls) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EXTRACT_TIMEOUT_MS);
  try {
    const token = await getFreshIdToken(false);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch('/api/scan/extract', {
      method: 'POST',
      headers,
      body: JSON.stringify({ images: dataUrls }),
      signal: controller.signal,
    });
    const ct = res.headers?.get?.('content-type') || '';
    if (!ct.includes('application/json')) {
      if (res.status === 413) {
        return {
          httpStatus: 413,
          ok: false,
          errorCode: 'payload_too_large',
          fallbackRequired: false,
          reason: PAYLOAD_TOO_LARGE_MSG,
        };
      }
      return {
        httpStatus: res.status,
        ok: false,
        errorCode: res.status >= 500 ? 'server_unreachable' : 'upstream_error',
        fallbackRequired: true,
        reason: `Unexpected non-JSON response (HTTP ${res.status}) from /api/scan/extract.`,
      };
    }
    const json = await res.json();
    const derivedCode =
      json.errorCode ||
      json.code ||
      (res.status === 413
        ? 'payload_too_large'
        : res.status === 401
        ? 'auth_required'
        : res.status === 403
        ? 'EMAIL_NOT_VERIFIED'
        : res.status === 504
        ? 'timeout'
        : res.status === 429
        ? 'rate_limited'
        : res.status === 503
        ? 'auth_not_configured'
        : null);
    return {
      httpStatus: res.status,
      ...json,
      errorCode: derivedCode,
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return {
        httpStatus: 504,
        ok: false,
        errorCode: 'timeout',
        fallbackRequired: true,
        reason: 'Client request to /api/scan/extract timed out after 30s.',
      };
    }
    return {
      httpStatus: 0,
      ok: false,
      errorCode: 'server_unreachable',
      fallbackRequired: true,
      reason: err?.message || 'Network error reaching /api/scan/extract.',
    };
  } finally {
    clearTimeout(timer);
  }
}

const RETRYABLE_EXTRACT_CODES = new Set(['timeout', 'bad_json', 'server_unreachable']);

export async function callGeminiExtractionEndpoint(dataUrls) {
  const first = await singleGeminiExtractAttempt(dataUrls);
  if (first.ok) return first;

  // Automatic 1x retry for transient timeouts / bad_json / network blips (especially multi-photo scans)
  if (RETRYABLE_EXTRACT_CODES.has(first.errorCode)) {
    const second = await singleGeminiExtractAttempt(dataUrls);
    return {
      ...second,
      retriedOnce: true,
    };
  }

  return first;
}

/**
 * STAGE 2 EXTRACTION (Primary: Gemini Vision via Express; Automatic Fallback: Tesseract.js / Barcode / Manual).
 * Priority for productName: userTypedProductName ('Typed') > Gemini front label ('Read from label') >
 * Barcode ('Barcode') > Confident OCR heading / brand+line ('Read from label') > null ('Unknown').
 */
function buildCatalogReference(matchedCatalog) {
  if (!matchedCatalog) return null;
  return {
    id: matchedCatalog.id,
    name: `${matchedCatalog.brand} ${matchedCatalog.name}`,
    brand: matchedCatalog.brand,
    category: matchedCatalog.category,
    ingredientsText: matchedCatalog.ingredientsText,
    proteinG: matchedCatalog.proteinG,
    sugarG: matchedCatalog.sugarG,
    servingSizeG: matchedCatalog.servingSizeG,
    calories: matchedCatalog.calories,
  };
}

export async function extractProductData({
  files = [],
  cropRect = null,
  barcode = null,
  manualText = '',
  userTypedProductName = null,
  manualProductName = null,
  fastMode = false,
  skipCache = false,
} = {}) {
  const typedName = cleanProductHint(userTypedProductName ?? manualProductName);
  // Keep original full-res sources ONLY for local OCR fallback and thumbnails (max 4 photos)
  const imageSources = Array.isArray(files) ? files.filter(Boolean).slice(0, 4) : [];

  let preparedExtract = { images: [], stats: null };
  if (imageSources.length > 0) {
    preparedExtract = await prepareImagesForExtractRequest(imageSources);
  }
  const requestImages = preparedExtract.images;

  const cacheKey = await computeScanHash({
    blobsOrStrings: requestImages,
    cropRect,
    barcode,
    manualText,
  });

  if (!skipCache && cacheKey) {
    const cached = getCachedExtraction(cacheKey);
    if (cached) {
      if (typedName) {
        return { ...cached, productName: typedName, nameSource: 'Typed', cacheHit: true };
      }
      return { ...cached, cacheHit: true };
    }
  }

  // Case A: Explicit Barcode lookup
  if (barcode && imageSources.length === 0) {
    const off = await lookupBarcodeOpenFoodFacts(barcode);
    if (!off.found) {
      const err = new Error(off.message || `No supplement found for barcode ${barcode}.`);
      err.code = 'BARCODE_NOT_FOUND';
      throw err;
    }
    const textToParse = off.ingredientsText || '';
    const parsed = parseLabelAndMatch(textToParse);
    const meta = extractMetadataFromText(`${off.name || ''} ${off.brand || ''} ${textToParse}`, null);
    const resolvedName = typedName || cleanProductHint(off.name) || meta.productName || null;
    const nameSource = typedName
      ? 'Typed'
      : cleanProductHint(off.name)
      ? 'Barcode'
      : meta.productName
      ? 'Read from label'
      : 'Unknown';

    const extracted = {
      isProductLabel: true,
      productName: resolvedName,
      nameSource,
      brand: off.brand || meta.brand || null,
      category: meta.category || null,
      frontClaims: meta.frontClaims,
      ingredients: parsed.ingredients.map((i) => i.raw),
      proprietaryBlends: parsed.proprietaryBlends,
      nutritionPer100g: off.macros || null,
      nutritionPerServing: off.macros || null,
      servingSize: off.macros?.servingSizeG ? `${off.macros.servingSizeG}g` : null,
      protein_g: off.macros?.proteinG ?? null,
      sugar_g: off.macros?.sugarG ?? null,
      caffeine_mg: meta.caffeine_mg,
      allergens: meta.allergens,
      warnings: meta.warnings,
      rawText: textToParse,
      fieldConfidence: { productName: resolvedName ? 90 : 0, ingredients: 85, nutrition: 80, overall: 85 },
      engineUsed: 'barcode:openfoodfacts',
      fallbackReason: null,
      barcodeDetected: barcode,
      catalogMatchUsed: false,
      catalogBanner: null,
      catalogReference: null,
      ocrMeta: { confidence: 88, engine: 'barcode:openfoodfacts' },
    };
    if (cacheKey) setCachedExtraction(cacheKey, extracted);
    return extracted;
  }

  // Case B: Manual Text Paste
  if (manualText && manualText.trim().length > 0 && imageSources.length === 0) {
    const cleanText = manualText.trim();
    const cls = classifyPhotoTextType(cleanText);
    const isFrontOnlyManual = cls.type === 'front' && !cls.hasIngredients && !cls.hasNutrition;
    const parsed = isFrontOnlyManual
      ? { foundRegion: false, sectionText: '', proprietaryBlends: [], ingredients: [], recognizedCount: 0, totalCount: 0, matchRate: 0 }
      : parseLabelAndMatch(cleanText);
    const macros = isFrontOnlyManual ? {} : extractMacrosFromOCR(cleanText);
    const meta = extractMetadataFromText(cleanText, typedName);
    const hasScannedIng = parsed.foundRegion || parsed.recognizedCount > 0;
    const scannedIngredients = hasScannedIng ? parsed.ingredients.map((i) => i.raw) : [];
    const matchedCatalog = matchFrontLabelCatalog(cleanText, meta.brand);
    const catalogReference = buildCatalogReference(matchedCatalog);
    const catalogBanner = matchedCatalog
      ? 'Identified from catalog - add the ingredients photo to verify'
      : null;
    const nonLabel = isLikelyNonLabel(cleanText, parsed.recognizedCount, macros) && !matchedCatalog;
    const conf = computeExtractionConfidence({
      recognizedCount: parsed.recognizedCount,
      totalCount: parsed.totalCount,
      protein_g: macros.proteinG,
      sugar_g: macros.sugarG,
      servingSize: macros.servingSizeG,
      calories: macros.calories,
      carbs_g: macros.carbsG,
      fat_g: macros.fatG,
      caffeine_mg: meta.caffeine_mg,
    });

    const extracted = {
      isProductLabel: !nonLabel,
      photoTypes: [cls.type],
      missingBackPanel: isFrontOnlyManual && scannedIngredients.length === 0,
      productName: meta.productName || (matchedCatalog ? `${matchedCatalog.brand} ${matchedCatalog.name}` : null),
      nameSource: meta.productName ? meta.nameSource : matchedCatalog ? 'Read from label' : 'Unknown',
      brand: meta.brand || matchedCatalog?.brand || null,
      category: meta.category || matchedCatalog?.category || null,
      frontClaims: meta.frontClaims,
      ingredients: scannedIngredients,
      proprietaryBlends: hasScannedIng ? parsed.proprietaryBlends : [],
      nutritionPer100g: null,
      nutritionPerServing: macros,
      servingSize: macros.servingSizeG != null ? `${macros.servingSizeG}g` : null,
      protein_g: macros.proteinG ?? null,
      sugar_g: macros.sugarG ?? null,
      caffeine_mg: meta.caffeine_mg ?? macros.caffeineMg ?? null,
      allergens: meta.allergens,
      warnings: meta.warnings,
      rawText: cleanText,
      fieldConfidence: { productName: meta.productName ? 90 : 0, ingredients: conf, nutrition: macros.proteinG != null || macros.calories != null ? 80 : 0, overall: conf },
      engineUsed: 'manual-entry',
      fallbackReason: null,
      barcodeDetected: null,
      catalogMatchUsed: Boolean(matchedCatalog),
      catalogBanner,
      catalogReference,
      ocrMeta: { confidence: conf, rawOcrConfidence: 100, engine: 'manual-entry', foundRegion: parsed.foundRegion },
    };
    if (cacheKey) setCachedExtraction(cacheKey, extracted);
    return extracted;
  }

  if (imageSources.length === 0) {
    throw new Error('Provide at least one label image, barcode, or pasted ingredient text.');
  }

  // Case C: Multi-image Scan (up to 4 photos) — Try Barcode hint + Primary Gemini Endpoint first
  let detectedBarcode = null;
  try {
    detectedBarcode = await detectBarcodeFromCanvasOrImage(imageSources[0]);
  } catch (_) {
    detectedBarcode = null;
  }

  let fallbackReason = null;
  let fallbackErrorCode = null;
  try {
    const geminiRes = await callGeminiExtractionEndpoint(requestImages);
    if (geminiRes.errorCode === 'payload_too_large' || geminiRes.httpStatus === 413) {
      const largeErr = new Error(geminiRes.reason || PAYLOAD_TOO_LARGE_MSG);
      largeErr.code = 'PAYLOAD_TOO_LARGE';
      throw largeErr;
    }
    if (geminiRes.ok && geminiRes.data) {
      const g = geminiRes.data;
      const gPhotoTypes = Array.isArray(g.photoTypes) && g.photoTypes.length > 0 ? g.photoTypes : [];
      const hasBackInGemini =
        gPhotoTypes.length === 0 ||
        gPhotoTypes.some((t) => t === 'ingredients_panel' || t === 'nutrition_table');

      const cleanGeminiName = cleanProductHint(g.productName);
      const mergedFrontMetaText = [
        cleanGeminiName,
        g.brand,
        g.flavor,
        ...(g.frontClaims || []),
      ]
        .filter(Boolean)
        .join('\n');
      const mergedTextForMeta = [
        mergedFrontMetaText,
        ...(g.ingredients || []),
        g.rawText || '',
      ]
        .filter(Boolean)
        .join('\n');
      const fallbackMeta = extractMetadataFromText(mergedTextForMeta, typedName);

      // Strictly forbid ingredients / back nutrition if Gemini classified uploaded image(s) as front-only / other
      const safeIngredients = hasBackInGemini ? (g.ingredients || []) : [];
      const parsedGeminiIng = parseLabelAndMatch(safeIngredients.join(', '));
      const gNut = hasBackInGemini ? normalizeNutritionSnapshot(g) : null;
      const proteinG = gNut ? gNut.numeric.protein_g : null;
      const sugarG = gNut ? gNut.numeric.sugar_g : null;
      const servingSz = gNut && gNut.display.servingSize !== 'Unknown' ? gNut.display.servingSize : null;
      const calories = gNut ? gNut.numeric.calories : null;
      const carbsG = gNut ? gNut.numeric.carbs_g : null;
      const fatG = gNut ? gNut.numeric.fat_g : null;
      const cafMg = hasBackInGemini
        ? (gNut?.numeric?.caffeine_mg ?? fallbackMeta.caffeine_mg)
        : null;

      const matchedCatalog = matchFrontLabelCatalog(mergedFrontMetaText || mergedTextForMeta, g.brand || fallbackMeta.brand);
      const catalogReference = buildCatalogReference(matchedCatalog);
      const missingBackPanel =
        !hasBackInGemini ||
        (safeIngredients.length === 0 &&
          proteinG == null &&
          sugarG == null &&
          calories == null &&
          servingSz == null);

      let resolvedName = null;
      let nameSource = 'Unknown';
      if (typedName) {
        resolvedName = typedName;
        nameSource = 'Typed';
      } else if (cleanGeminiName) {
        resolvedName = g.flavor && !cleanGeminiName.toLowerCase().includes(g.flavor.toLowerCase())
          ? `${cleanGeminiName} (${g.flavor})`
          : cleanGeminiName;
        nameSource = 'Read from label';
      } else if (fallbackMeta.productName) {
        resolvedName = fallbackMeta.productName;
        nameSource = fallbackMeta.nameSource;
      } else if (matchedCatalog) {
        resolvedName = `${matchedCatalog.brand} ${matchedCatalog.name}`;
        nameSource = 'Read from label';
      }

      const honestConf = computeExtractionConfidence({
        recognizedCount: parsedGeminiIng.recognizedCount,
        totalCount: parsedGeminiIng.totalCount || safeIngredients.length,
        protein_g: proteinG,
        sugar_g: sugarG,
        servingSize: servingSz,
        calories,
        carbs_g: carbsG,
        fat_g: fatG,
        caffeine_mg: cafMg,
      });

      const extracted = {
        ...g,
        photoTypes: gPhotoTypes,
        missingBackPanel,
        productName: resolvedName,
        nameSource,
        brand: g.brand || fallbackMeta.brand || matchedCatalog?.brand || null,
        category: g.category || fallbackMeta.category || matchedCatalog?.category || null,
        frontClaims: g.frontClaims?.length ? g.frontClaims : fallbackMeta.frontClaims,
        ingredients: safeIngredients,
        proprietaryBlends: hasBackInGemini ? g.proprietaryBlends || [] : [],
        nutritionPerServing: hasBackInGemini && gNut?.hasAnyNutrition ? gNut.numeric : g.nutritionPerServing,
        servingSize: servingSz,
        protein_g: proteinG,
        sugar_g: sugarG,
        caffeine_mg: cafMg,
        allergens: g.allergens?.length ? g.allergens : fallbackMeta.allergens,
        warnings: g.warnings?.length ? g.warnings : fallbackMeta.warnings,
        rawText: g.rawText || safeIngredients.join(', '),
        fieldConfidence: {
          productName: resolvedName ? g.fieldConfidence?.productName ?? 88 : 0,
          ingredients: honestConf,
          nutrition: proteinG != null || calories != null || servingSz != null ? 85 : 0,
          overall: honestConf,
        },
        engineUsed: geminiRes.engine || 'gemini',
        modelUsed: geminiRes.modelUsed || String(geminiRes.engine || '').replace(/^gemini:/i, '') || null,
        requestStats: preparedExtract.stats,
        fallbackReason: null,
        barcodeDetected: detectedBarcode,
        catalogMatchUsed: Boolean(matchedCatalog),
        catalogBanner: matchedCatalog
          ? 'Identified from catalog - add the ingredients photo to verify'
          : null,
        catalogReference,
        ocrMeta: {
          confidence: honestConf,
          rawOcrConfidence: g.fieldConfidence?.overall ?? 88,
          engine: geminiRes.engine || 'gemini',
          modelUsed: geminiRes.modelUsed || String(geminiRes.engine || '').replace(/^gemini:/i, '') || null,
          photoCount: imageSources.length,
          requestBytes: preparedExtract.stats?.totalRequestBytes ?? null,
        },
      };

      console.info(
        `[GymScan Vision] Scan extracted using ${extracted.modelUsed || extracted.engineUsed}` +
          (preparedExtract.stats?.totalRequestBytes
            ? ` (${Math.round(preparedExtract.stats.totalRequestBytes / 1024)} KB payload)`
            : '')
      );
      if (cacheKey) setCachedExtraction(cacheKey, extracted);
      return extracted;
    }
    fallbackErrorCode = geminiRes.errorCode || null;
    fallbackReason = formatExtractErrorMessage(
      fallbackErrorCode,
      geminiRes.reason || geminiRes.error || '',
      geminiRes.httpStatus
    );
  } catch (err) {
    if (err?.code === 'PAYLOAD_TOO_LARGE') throw err;
    fallbackErrorCode = 'upstream_error';
    fallbackReason = formatExtractErrorMessage('upstream_error', err?.message || '');
  }

  // Case D: Automatic Tesseract.js Multi-Image Fallback with Photo-Type Separation
  const frontChunks = [];
  const frontLines = [];
  const backIngredientChunks = [];
  const backNutritionChunks = [];
  const allRawChunks = [];
  const photoTypes = [];
  const confidences = [];
  const variantStats = [];
  let qualityHint = null;

  for (let i = 0; i < imageSources.length; i++) {
    const src = imageSources[i];
    const activeCrop = i === 0 ? cropRect : null;
    const preprocessed = await preprocessImageInBrowser(src, activeCrop);
    if (i === 0) qualityHint = preprocessed.quality || null;

    const ocrRes = await recognizeWithVariants(preprocessed.variants, {
      fastMode,
      imgWidth: preprocessed.width,
      imgHeight: preprocessed.height,
    });

    let imgText = ocrRes?.text || '';
    let imgLines = Array.isArray(ocrRes?.lines) ? [...ocrRes.lines] : [];
    let imgConf = typeof ocrRes?.confidence === 'number' ? ocrRes.confidence : 0;

    // 2nd-pass high-zoom crop on auto-detected Ingredients / Supplement Facts section
    if (!activeCrop && !fastMode && ocrRes?.regionBBox && !matchFrontLabelCatalog(imgText)) {
      const pass1Parsed = parseLabelAndMatch(imgText);
      if (pass1Parsed.recognizedCount < 3 || imgConf < 72) {
        try {
          const zoomedPrep = await preprocessImageInBrowser(src, ocrRes.regionBBox);
          const zoomOcr = await recognizeWithVariants(zoomedPrep.variants, {
            fastMode: true,
            imgWidth: zoomedPrep.width,
            imgHeight: zoomedPrep.height,
          });
          if (zoomOcr?.text) {
            const zoomParsed = parseLabelAndMatch(zoomOcr.text);
            if (zoomParsed.recognizedCount >= pass1Parsed.recognizedCount || (zoomOcr.confidence ?? 0) > imgConf) {
              imgText = `${imgText}\n${zoomOcr.text}`;
              if (Array.isArray(zoomOcr.lines)) imgLines.push(...zoomOcr.lines);
              if (typeof zoomOcr.confidence === 'number') imgConf = Math.max(imgConf, zoomOcr.confidence);
            }
          }
        } catch (_) {}
      }
    }

    const cls = classifyPhotoTextType(imgText);
    photoTypes.push(cls.type);
    if (imgText) allRawChunks.push(imgText);
    if (typeof ocrRes?.confidence === 'number') confidences.push(imgConf);
    if (ocrRes?.variantStats) variantStats.push(...ocrRes.variantStats);

    if (cls.type === 'front') {
      if (imgText) frontChunks.push(imgText);
      // If a combined front+back image explicitly prints an Ingredients: section, allow extracting only that section
      if (imgText && /\b(?:other\s+|active\s+)?[i1l]ngred[i1l]ents?\s*[:\-]/i.test(imgText)) {
        backIngredientChunks.push(imgText);
      }
      frontLines.push(...imgLines);
    } else if (cls.hasIngredients || cls.type === 'ingredients_panel') {
      if (imgText) backIngredientChunks.push(imgText);
      if (cls.hasNutrition && imgText) backNutritionChunks.push(imgText);
      frontLines.push(...imgLines);
    } else if (cls.type === 'nutrition_table' || cls.hasNutrition) {
      if (imgText) {
        backNutritionChunks.push(imgText);
        // Many nutrition tables list ingredients underneath without punctuation after the heading
        backIngredientChunks.push(imgText);
      }
      frontLines.push(...imgLines);
    } else {
      if (imgText) backIngredientChunks.push(imgText);
      frontLines.push(...imgLines);
    }
  }

  const mergedRawText = allRawChunks.join('\n');
  const ingredientsBlob = backIngredientChunks.join('\n');
  const nutritionBlob = (backNutritionChunks.length > 0 ? backNutritionChunks : backIngredientChunks).join('\n');
  const frontBlobForMeta = frontChunks.length > 0 ? frontChunks.join('\n') : mergedRawText;

  // NEVER parse ingredients from front-only photos
  const parsed = ingredientsBlob
    ? parseLabelAndMatch(ingredientsBlob)
    : { foundRegion: false, sectionText: '', proprietaryBlends: [], ingredients: [], corrections: [], recognizedCount: 0, totalCount: 0, matchRate: 0, unrecognizedRatio: 1 };

  const macros = nutritionBlob ? extractMacrosFromOCR(nutritionBlob) : {};
  const meta = extractMetadataFromText(frontBlobForMeta, typedName, frontLines);

  const avgRawOcrConf =
    confidences.length > 0
      ? Math.round(confidences.reduce((a, b) => a + b, 0) / confidences.length)
      : 0;

  const hasScannedIng = parsed.foundRegion || parsed.recognizedCount > 0;
  let finalIngredients = hasScannedIng ? parsed.ingredients.map((i) => i.raw) : [];
  let finalPropBlends = hasScannedIng ? parsed.proprietaryBlends : [];
  let engineUsed = 'tesseract.js';
  let offName = null;
  let offBrand = null;

  if (detectedBarcode) {
    try {
      const off = await lookupBarcodeOpenFoodFacts(detectedBarcode);
      if (off.found) {
        offName = cleanProductHint(off.name);
        offBrand = off.brand || null;
        if (parsed.recognizedCount < 2 && off.ingredientsText) {
          const offParsed = parseLabelAndMatch(off.ingredientsText);
          if (offParsed.recognizedCount > parsed.recognizedCount) {
            finalIngredients = offParsed.ingredients.map((i) => i.raw);
            finalPropBlends = offParsed.proprietaryBlends;
            engineUsed = 'tesseract.js + barcode';
          }
        }
      }
    } catch (_) {}
  }

  // Fuzzy catalog lookup against supplementCatalog.js (runs even when ingredients ARE found,
  // but NEVER fills nutrition or scanned ingredients from catalog!).
  const matchedCatalog = matchFrontLabelCatalog(frontBlobForMeta || mergedRawText, meta.brand);
  const catalogReference = buildCatalogReference(matchedCatalog);
  const catalogBanner = matchedCatalog
    ? 'Identified from catalog - add the ingredients photo to verify'
    : null;

  // Strict name priority: Typed > Barcode > OCR front label / Brand+Catalog match > null
  let resolvedName = null;
  let nameSource = 'Unknown';
  if (typedName) {
    resolvedName = typedName;
    nameSource = 'Typed';
  } else if (offName) {
    resolvedName = offName;
    nameSource = 'Barcode';
  } else if (meta.productName) {
    resolvedName = meta.productName;
    nameSource = meta.nameSource;
  } else if (matchedCatalog) {
    resolvedName = `${matchedCatalog.brand} ${matchedCatalog.name}`;
    nameSource = 'Read from label';
  }

  const hasBackPanelPhoto = photoTypes.some((t) => t === 'ingredients_panel' || t === 'nutrition_table');
  const hasAnyNutrition =
    macros.servingSizeG != null ||
    macros.proteinG != null ||
    macros.sugarG != null ||
    macros.calories != null ||
    macros.carbsG != null ||
    macros.fatG != null ||
    meta.caffeine_mg != null;
  const missingBackPanel =
    !hasBackPanelPhoto && finalIngredients.length === 0 && !hasAnyNutrition && Boolean(resolvedName || meta.brand || matchedCatalog || photoTypes.includes('front'));

  const honestConfidence = computeExtractionConfidence({
    recognizedCount: parsed.recognizedCount,
    totalCount: parsed.totalCount,
    protein_g: macros.proteinG ?? null,
    sugar_g: macros.sugarG ?? null,
    servingSize: macros.servingSizeG ?? null,
    calories: macros.calories ?? null,
    carbs_g: macros.carbsG ?? null,
    fat_g: macros.fatG ?? null,
    caffeine_mg: meta.caffeine_mg ?? null,
  });

  const nonLabel =
    isLikelyNonLabel(mergedRawText, parsed.recognizedCount, macros) &&
    !matchedCatalog &&
    !meta.productName &&
    !meta.brand &&
    !photoTypes.includes('front');

  const extracted = {
    isProductLabel: !nonLabel,
    photoTypes,
    missingBackPanel,
    productName: resolvedName,
    nameSource,
    brand: offBrand || meta.brand || matchedCatalog?.brand || null,
    category: meta.category || matchedCatalog?.category || null,
    frontClaims: meta.frontClaims,
    ingredients: finalIngredients,
    proprietaryBlends: finalPropBlends,
    nutritionPer100g: null,
    nutritionPerServing: hasAnyNutrition ? macros : null,
    servingSize: macros.servingSizeG != null ? `${macros.servingSizeG}g` : null,
    protein_g: macros.proteinG ?? null,
    sugar_g: macros.sugarG ?? null,
    caffeine_mg: meta.caffeine_mg ?? macros.caffeineMg ?? null,
    allergens: meta.allergens,
    warnings: meta.warnings,
    rawText: mergedRawText,
    fieldConfidence: {
      productName: resolvedName ? 90 : 0,
      ingredients: honestConfidence,
      nutrition: hasAnyNutrition ? Math.round(Math.min(1, [macros.servingSizeG, macros.proteinG, macros.sugarG, macros.calories].filter((v) => v != null).length / 3) * 100) : 0,
      overall: honestConfidence,
    },
    engineUsed,
    fallbackReason,
    fallbackErrorCode,
    barcodeDetected: detectedBarcode,
    catalogMatchUsed: Boolean(matchedCatalog),
    catalogBanner,
    catalogReference,
    ocrMeta: {
      confidence: honestConfidence,
      rawOcrConfidence: avgRawOcrConf,
      engine: engineUsed,
      foundRegion: parsed.foundRegion,
      photoCount: imageSources.length,
      variantStats: variantStats.slice(0, 6),
      quality: qualityHint,
    },
  };

  if (cacheKey) setCachedExtraction(cacheKey, extracted);
  return extracted;
}

/**
 * Merges a newly added back-panel extraction with an existing front-only scan record,
 * keeping front identity (name, brand, category, claims) while incorporating back ingredients and nutrition.
 */
export function mergeFrontAndBackExtraction(frontScan, backExtracted) {
  const fName =
    frontScan?.name && !/^unknown/i.test(frontScan.name) ? frontScan.name : null;
  const fBrand =
    frontScan?.brand && !/^unknown/i.test(frontScan.brand) ? frontScan.brand : null;
  const fCat =
    frontScan?.category && !/^unknown$/i.test(frontScan.category) ? frontScan.category : null;

  const mergedTypes = Array.from(
    new Set([...(frontScan?.photoTypes || ['front']), ...(backExtracted?.photoTypes || [])])
  );

  return {
    ...backExtracted,
    isProductLabel: true,
    photoTypes: mergedTypes,
    missingBackPanel: false,
    productName: fName || backExtracted?.productName || null,
    nameSource: fName ? (frontScan?.nameSource || 'Read from label') : (backExtracted?.nameSource || 'Unknown'),
    brand: fBrand || backExtracted?.brand || null,
    category: fCat || backExtracted?.category || null,
    frontClaims:
      frontScan?.scanDetails?.frontClaims?.length
        ? Array.from(new Set([...(frontScan.scanDetails.frontClaims || []), ...(backExtracted?.frontClaims || [])]))
        : backExtracted?.frontClaims || [],
    catalogMatchUsed: Boolean(frontScan?.catalogMatchUsed || backExtracted?.catalogMatchUsed),
    catalogBanner: backExtracted?.catalogBanner || frontScan?.catalogBanner || null,
    catalogReference: backExtracted?.catalogReference || frontScan?.catalogReference || null,
  };
}

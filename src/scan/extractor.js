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
  '24g protein',
  '25g protein',
  '26g protein',
  '27g protein',
  '30g protein',
  '100% pure',
  'lab tested',
  'clinically tested',
  'ultra filtered',
  'fast digesting',
  'zero sugar',
  'no added sugar',
  'best seller',
  'authentic',
  'imported',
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
  { id: 'cat-mb-raw-whey', brandRe: /\b(?:muscle\s*blaze|mb)\b/i, lineRe: /\braw\s*whey\b/i },
  { id: 'cat-mb-fuelone-whey', brandRe: /\b(?:muscle\s*blaze|mb|fuel\s*one)\b/i, lineRe: /\bfuel\s*one\b/i },
  { id: 'cat-mb-super-gainer-xxl', brandRe: /\b(?:muscle\s*blaze|mb|super\s*gainer)\b/i, lineRe: /\b(?:super\s*gainer|gainer\s*xxl)\b/i },
  { id: 'cat-mb-wrathx-pre', brandRe: /\b(?:muscle\s*blaze|mb|wrath\s*x)\b/i, lineRe: /\bwrath\s*x\b/i },
  { id: 'cat-on-amino-energy', brandRe: /\b(?:optimum\s*nutrition|amino\s*energy)\b/i, lineRe: /\bamino\s*energy\b/i },
  { id: 'cat-myprotein-clear-whey', brandRe: /\b(?:my\s*protein|clear\s*whey)\b/i, lineRe: /\bclear\s*whey\b/i },
  { id: 'cat-ghost-legend-pre', brandRe: /\bghost\b/i, lineRe: /\blegend\b/i },
  { id: 'cat-gnc-amp-isolate', brandRe: /\bgnc\b/i, lineRe: /\bamp\s*(?:gold|whey|isolate)\b/i },
  { id: 'cat-monster-ultra', brandRe: /\bmonster\b/i, lineRe: /\bultra\b/i },
  { id: 'cat-redbull-classic', brandRe: /\bred\s*bull\b/i, lineRe: /\benergy\s*drink\b|\bred\s*bull\b/i },
  { id: 'cat-amul-protein-shake', brandRe: /\bamul\b/i, lineRe: /\b(?:high\s*protein\s*shake|protein\s*shake)\b/i },
  { id: 'cat-amul-protein-lassi', brandRe: /\bamul\b/i, lineRe: /\b(?:protein\s*(?:lassi|buttermilk)|lassi)\b/i },
  { id: 'cat-body-fortress-whey', brandRe: /\bbody\s*fortress\b/i, lineRe: /\bsuper\s*advanced\s*whey\b|\bwhey\s*protein\b/i },
  { id: 'cat-sixstar-whey-plus', brandRe: /\bsix\s*star\b/i, lineRe: /\b100%\s*whey\b|\bwhey\s*protein\b/i },
  { id: 'cat-musclemilk-rtd-shake', brandRe: /\bmuscle\s*milk\b/i, lineRe: /\b(?:genuine|protein\s*shake|pro\s*series)\b/i },
  { id: 'cat-on-optimen-multi', brandRe: /\boptimum\s*nutrition\b/i, lineRe: /\bopti[\s-]*men\b/i },
  { id: 'cat-mb-vite-multi', brandRe: /\b(?:muscle\s*blaze|mb)\b/i, lineRe: /\bmb[\s-]*vite\b|\bmultivitamin\b/i },
  { id: 'cat-fastup-reload-electrolyte', brandRe: /\bfast\s*(?:&|and)?\s*up\b/i, lineRe: /\breload\b|\belectrolyte\b/i },
  { id: 'cat-liquid-iv-hydration', brandRe: /\bliquid\s*i\.?v\.?\b/i, lineRe: /\bhydration\b|\belectrolyte\b/i },
  { id: 'cat-gatorade-zero-electrolyte', brandRe: /\bgatorade\b/i, lineRe: /\bzero\b|\bthirst\s*quencher\b/i },
  { id: 'cat-prime-hydration', brandRe: /\bprime\b/i, lineRe: /\bhydration\b/i },
  { id: 'cat-xtend-bcaa', brandRe: /\b(?:scivation|xtend)\b/i, lineRe: /\bxtend\b|\bbcaa\b/i },
  { id: 'cat-one-science-nitra', brandRe: /\bone\s+science\b/i, lineRe: /\bnitra\s*whey\b/i },
  { id: 'cat-dymatize-elite-whey', brandRe: /\bdymatize\b/i, lineRe: /\belite\s*(?:100%\s*)?whey\b/i },
  { id: 'cat-hydroxycut-hardcore', brandRe: /\b(?:muscle\s*tech|hydroxycut)\b/i, lineRe: /\bhydroxycut\b/i },
  { id: 'cat-quaker-rolled-oats', brandRe: /\bquaker\b/i, lineRe: /\b(?:rolled|whole\s*grain|quick)\s*oats\b|\boats\b/i },
  { id: 'cat-pintola-high-protein-oats', brandRe: /\bpintola\b/i, lineRe: /\b(?:high\s*protein|protein|rolled)\s*oats\b/i },
  { id: 'cat-mb-protein-oats', brandRe: /\b(?:muscle\s*blaze|mb)\b/i, lineRe: /\b(?:high\s*protein|protein|fit)\s*oats\b/i },
  { id: 'cat-true-elements-steel-cut', brandRe: /\btrue\s*elements\b/i, lineRe: /\b(?:steel\s*cut|rolled)\s*oats\b/i },
  { id: 'cat-saffola-masala-oats', brandRe: /\bsaffola\b/i, lineRe: /\b(?:masala|classic)\s*oats\b|\boats\b/i },
  { id: 'cat-mb-lcarnitine-liquid', brandRe: /\b(?:muscle\s*blaze|mb)\b/i, lineRe: /\b(?:l[\s-]*carnitine|carnitine)\s*(?:liquid|1500|3000)\b/i },
  { id: 'cat-core-power-rtd', brandRe: /\b(?:fairlife|core\s*power)\b/i, lineRe: /\b(?:core\s*power|protein\s*shake)\b/i },
  { id: 'cat-mb-omega3-fish-oil', brandRe: /\b(?:muscle\s*blaze|mb)\b/i, lineRe: /\b(?:omega[\s-]*3|fish\s*oil)\b/i },
  { id: 'cat-on-fish-oil', brandRe: /\boptimum\s*nutrition\b/i, lineRe: /\bfish\s*oil\b|\bomega[\s-]*3\b/i },
  { id: 'cat-hk-vitals-fish-oil', brandRe: /\b(?:health\s*kart|hk\s*vitals)\b/i, lineRe: /\bfish\s*oil\b|\bomega[\s-]*3\b/i },
  { id: 'cat-hk-vitals-multivitamin', brandRe: /\b(?:health\s*kart|hk\s*vitals)\b/i, lineRe: /\bmultivitamin\b/i },
  { id: 'cat-kapiva-shilajit-caps', brandRe: /\bkapiva\b/i, lineRe: /\bshilajit\b/i },
  { id: 'cat-now-zma-caps', brandRe: /\bnow(?:\s*sports)?\b/i, lineRe: /\bzma\b/i },
  { id: 'cat-mb-bcaa-pro', brandRe: /\b(?:muscle\s*blaze|mb)\b/i, lineRe: /\bbcaa(?:\s*pro)?\b/i },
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

const EXTRACT_TIMEOUT_MS = 30000;

export function formatExtractErrorMessage(errorCode, rawReason = '', httpStatus = 0) {
  switch (errorCode) {
    case 'no_key':
      return 'Cloud vision key is not configured — reading label on-device instead.';
    case 'invalid_key':
      return 'Cloud vision key was rejected (invalid_key) — reading label on-device instead.';
    case 'api_key_service_blocked':
      return 'Generative Language API is blocked for this key (api_key_service_blocked) — reading label on-device instead.';
    case 'model_not_found':
      return 'Configured vision model was unavailable (model_not_found) — reading label on-device instead.';
    case 'auth_not_configured':
      return 'Account verification setup is offline (503 auth_not_configured) — reading label on-device instead.';
    case 'timeout':
      return 'Vision request timed out after 30s (including automatic retry) — reading label on-device instead.';
    case 'rate_limited':
    case 'quota':
    case 'quota_429':
      return 'Vision API limit reached (429 quota) — reading label on-device instead.';
    case 'bad_json':
      return 'Vision AI returned an unreadable format (bad_json) — reading label on-device instead.';
    case 'schema_failed':
      return 'Vision AI response failed schema verification (schema_failed) — reading label on-device instead.';
    case 'auth_required':
      return 'Session auth token missing or expired — reading label on-device instead.';
    case 'EMAIL_NOT_VERIFIED':
      return 'Email address is not verified yet — reading label on-device instead.';
    case 'server_unreachable':
      return 'Using on-device label reader automatically while cloud Vision is unreachable.';
    default:
      if (httpStatus === 503) {
        return rawReason || 'Cloud Vision unavailable (HTTP 503) — reading label on-device instead.';
      }
      return rawReason || 'Cloud Vision unavailable — reading label on-device instead.';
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
  { name: 'One Science Nutrition', regex: /\bone\s+science\b/i },
  { name: 'Kevin Levrone', regex: /\bkevin\s+levrone\b|\blevrone\b/i },
  { name: 'QNT', regex: /\bqnt\b/i },
  { name: 'Healthfarm', regex: /\bhealth\s*farm\b/i },
  { name: 'Naturaltein', regex: /\bnaturaltein\b/i },
  { name: 'Pintola', regex: /\bpintola\b/i },
  { name: 'Alpino', regex: /\balpino\b/i },
  { name: 'Universal Nutrition', regex: /\buniversal\s+nutrition\b/i },
  { name: 'Animal', regex: /\banimal\s+(?:pak|whey|cuts|pump|fury)\b/i },
  { name: 'Insane Labz', regex: /\binsane\s+labz\b|\bpsychotic\b/i },
  { name: 'Ryse', regex: /\bryse\b/i },
  { name: 'Raw Nutrition', regex: /\braw\s+nutrition\b|\bcbum\b|\bitholate\b/i },
  { name: 'ProSupps', regex: /\bpro\s*supps\b|\bmr\.?\s*hyde\b/i },
  { name: 'GAT Sport', regex: /\bgat\s+sport\b|\bnitraflex\b/i },
  { name: 'Bucked Up', regex: /\bbucked\s+up\b/i },
  { name: 'Gorilla Mind', regex: /\bgorilla\s+(?:mind|mode)\b/i },
  { name: 'Muscle Asylum', regex: /\bmuscle\s+asylum\b/i },
  { name: 'Divine Nutrition', regex: /\bdivine\s+nutrition\b/i },
  { name: "Doctor's Choice", regex: /\bdoctor'?s\s+choice\b/i },
  { name: 'BigFlex', regex: /\bbig\s*flex\b/i },
  { name: 'Carbamide Forte', regex: /\bcarbamide\s+forte\b/i },
  { name: 'Neuherbs', regex: /\bneuherbs\b/i },
  { name: 'Boldfit', regex: /\bboldfit\b/i },
  { name: 'Amul', regex: /\bamul\b/i },
  { name: 'Endura', regex: /\bendura\s+mass\b/i },
  { name: 'Monster Energy', regex: /\bmonster\b/i },
  { name: 'Red Bull', regex: /\bred\s*bull\b/i },
  { name: 'Body Fortress', regex: /\bbody\s*fortress\b/i },
  { name: 'Six Star', regex: /\bsix\s*star\b/i },
  { name: 'Muscle Milk', regex: /\bmuscle\s*milk\b/i },
  { name: 'Liquid I.V.', regex: /\bliquid\s*i\.?v\.?\b/i },
  { name: 'Gatorade', regex: /\bgatorade\b/i },
  { name: 'PRIME', regex: /\bprime\s+hydration\b|\bdrink\s*prime\b/i },
  { name: 'Scivation', regex: /\bscivation\b|\bxtend\b/i },
  { name: 'Quaker', regex: /\bquaker\b/i },
  { name: 'Saffola', regex: /\bsaffola\b/i },
  { name: 'True Elements', regex: /\btrue\s*elements\b/i },
  { name: "Bagrry's", regex: /\bbagrry'?s\b/i },
  { name: 'Yogabar', regex: /\byogabar\b/i },
  { name: 'Disano', regex: /\bdisano\b/i },
  { name: 'Fairlife', regex: /\bfairlife\b|\bcore\s*power\b/i },
  { name: 'NOW Sports', regex: /\bnow\s+sports\b|\bnow\s+foods\b/i },
  { name: 'Kapiva', regex: /\bkapiva\b/i },
  { name: 'Swisse', regex: /\bswisse\b/i },
  { name: 'GNC LiveWell', regex: /\bgnc\s+triple\s+strength\b/i },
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

const KNOWN_PRODUCT_LINE_RE = /\b(gold\s+standard(?:\s+100%)?\s+whey|biozyme\s+(?:performance\s+whey|iso[\s-]*zero|pr[o0])|raw\s+whey\s*80%|fuel\s*one\s+whey(?:\s+protein)?|super\s+gainer\s+xxl|wrath\s*x|iso[\s-]*100|nitro[\s-]*tech(?:\s+100%\s+whey|\s+gold|\s+ripped)?|nitra\s+whey|elite\s+100%\s+whey|super\s+advanced\s+whey(?:\s+protein)?|high\s+protein\s+(?:shake|lassi|buttermilk|oats)|genuine\s+protein\s+shake|core\s+power(?:\s+elite)?|rolled\s+oats|steel[\s-]*cut\s+oats|masala\s+oats|instant\s+oats|overnight\s+oats|super\s+oats|omega[\s-]*3\s+fish\s+oil|fish\s+oil(?:\s+1000\s*mg)?|l[\s-]*carnitine\s+liquid|himalayan\s+shilajit|opti[\s-]*men|mb[\s-]*vite|zma\s+capsules|reload\s+hydration|hydration\s+multiplier|gatorade\s+zero|prime\s+hydration|xtend(?:\s+original)?\s*(?:7g\s*)?bcaa|bcaa\s*pro|hydroxycut(?:\s+hardcore)?|serious\s+mass|c4\s+(?:original|ripped|ultimate|sport)|syntha[\s-]*6|impact\s+whey(?:\s+isolate)?|clear\s+whey\s+isolate|zero\s+carb(?:\s+100%)?\s+(?:whey\s+)?isolate|amp\s+gold(?:\s+100%\s+whey)?|pro\s+performance(?:\s+100%)?\s+whey|crude\s+whey|premium\s+gold\s+whey|muscle\s+mass\s+gainer|isorich\s+whey|performance\s+whey|r1\s+whey\s+blend|essential\s+amino\s+energy|ghost\s+legend|creapure(?:\s+100%)?\s+creatine|micronized\s+creatine\s*(?:monohydrate|powder)?|pure\s+(?:micronized\s+)?creatine|psychotic\s+pre[\s-]*workout|nitraflex|anabolic\s+iso|100%\s+whey\s+(?:isolate|protein|blend|gold)|hydrolyzed\s+whey\s+isolate)\b/i;

function inferCategoryFromText(text) {
  const lower = (text || '').toLowerCase();
  if (/rolled\s*oats|steel[\s-]*cut\s*oats|instant\s*oats|protein\s*oats|masala\s*oats|overnight\s*oats|oat\s*bran|beta[\s-]*glucan|\boats\b/.test(lower)) {
    return 'Oats & Fitness Grains';
  }
  if (/fish\s*oil|omega[\s-]*3|eicosapentaenoic|docosahexaenoic|\bepa\b.*\bdha\b|krill\s*oil/.test(lower)) {
    return 'Fish Oil / Omega-3';
  }
  if (/pre[\s-]*workout|citrulline|beta[\s-]*alanine|caffeine anhydrous|dmaa|dmha/.test(lower)) {
    return 'Pre-Workout';
  }
  if (/mass gainer|weight gainer|serious mass|super mass/.test(lower)) {
    return 'Mass Gainer';
  }
  if (/creatine monohydrate|creapure|micronized creatine/.test(lower)) {
    return 'Creatine';
  }
  if (/bcaa|essential amino|eaa|intra[\s-]*workout|xtend/.test(lower)) {
    return 'BCAA / Intra-Workout';
  }
  if (/fat burner|thermogenic|hydroxycut|synephrine|yohimbine/.test(lower)) {
    return 'Fat Burner';
  }
  if (/multivitamin|opti[\s-]*men|mb[\s-]*vite|daily vitamin|tablet|capsule|softgel|shilajit|ashwagandha|\bzma\b|vitamin d3|glucosamine|biotin|melatonin/.test(lower)) {
    return 'Vitamins, Tablets & Softgels';
  }
  if (/electrolyte|hydration multiplier|reload|gatorade|prime hydration|rehydration/.test(lower)) {
    return 'Electrolytes';
  }
  if (/l[\s-]*carnitine\s*liquid|liquid\s*(?:l[\s-]*)?carnitine|\brtd\b|\b\d+\s*ml\b.*(?:carnitine|bcaa|amino|hydration)/.test(lower)) {
    return 'Liquid / RTD Drinks';
  }
  if (/protein\s*shake|protein\s*lassi|buttermilk|rtd\s*shake|muscle\s*milk|core\s*power|200\s*ml.*protein/.test(lower)) {
    return 'Protein Shake / RTD';
  }
  if (/protein bar|cocoa butter|dates/.test(lower)) {
    return 'Protein Bar';
  }
  if (/energy drink|taurine.*caffeine|carbonated water.*caffeine|red\s*bull|monster|celsius/.test(lower)) {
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
    /ingredient|ingred|supplement|nutrition|serving|prot[e3]?[i1l]?n|proten|sugar|calorie|kcal|mg\b|wh[e3]y|creatin|caffeine|scoop|allergen|warning|contains|bcaa|glutamine|citrulline|taurine|beta[\s-]*alanine|electrolyte|hydration|multivitamin|vitamin|capsule|powder|flavour|flavor|biozyme|isolate|muscleblaze|optimum|gold\s*standard|dymatize|isopure|myprotein|avvatar|nakpro|as[\s-]*it[\s-]*is|nitrotech|nitro[\s-]*tech|syntha|wellcore|bigmuscles|labrada|nutrabay|healthkart|cellucor|beastlife|scitron|rule\s*1|mass\s*gainer|shake|lassi|buttermilk|body\s*fortress|amul|six\s*star|muscle\s*milk|opti[\s-]*men|mb[\s-]*vite|reload|liquid\s*i\.?v\.?|gatorade|prime|xtend|hydroxycut/i.test(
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

export const NON_GYM_PRODUCT_MESSAGE =
  'This product does not appear to be related to gym or sports nutrition. Kindly upload an image of a gym-related product to continue.';

const NON_GYM_ITEM_RE =
  /\b(?:potato\s*chips|cream\s*(?:and|&)\s*onion|lay'?s\b|kurkure|doritos|pringles|cheetos|bingo|haldiram|namkeen|bhujia|biscuits|cookie|instant\s*noodles|maggi|ketchup|mayonnaise|tooth\s*paste|shampoo|detergent|dishwash|whisky|whiskey|vodka|rum|gin|tequila|brandy|scotch|bourbon|beer|lager|wine|champagne|blender'?s\s*pride|royal\s*stag|imperial\s*blue|kingfisher|smirnoff|bacardi|absolut|jack\s*daniel|johnnie\s*walker|chivas|coca[\s-]*cola|pepsi|sprite|fanta|thums\s*up)\b/i;

const GYM_PRODUCT_OVERRIDE_RE =
  /\b(?:whey|protein|casein|creatine|pre[\s-]*workout|bcaa|eaa|amino|mass\s*gainer|weight\s*gainer|fat\s*burner|thermogenic|protein\s*bar|protein\s*shake|protein\s*lassi|high\s*protein|rolled\s*oats|steel[\s-]*cut\s*oats|instant\s*oats|masala\s*oats|overnight\s*oats|oat\s*bran|beta[\s-]*glucan|\boats\b|quaker|pintola|saffola|bagrry|alpino|true\s*elements|yogabar|electrolyte|hydration|multivitamin|vitamin|mineral|tablet|capsule|softgel|fish\s*oil|omega[\s-]*3|epa|dha|shilajit|tribulus|zma|glucosamine|chondroitin|collagen|biotin|melatonin|ashwagandha|citrulline|beta[\s-]*alanine|glutamine|carnitine|taurine|cla|hmb|energy\s*drink|monster|red\s*bull|celsius|gatorade|prime\s*hydration|liquid\s*i\.?v\.?|core\s*power|fairlife|rtd\s*shake|muscleblaze|optimum\s*nutrition|dymatize|isopure|myprotein|avvatar|nakpro|muscletech|cellucor|wellcore|body\s*fortress|amul.*protein|supplement\s*facts|biozyme|nitro[\s-]*tech|syntha[\s-]*6)\b/i;

/**
 * Validates whether an extracted item belongs to gym or sports nutrition categories.
 * Rejects clearly out-of-scope consumer items (chips, alcohol, regular sodas, household products)
 * before running WADA screening or scoring.
 */
export function isGymOrSportsNutritionProduct(extracted) {
  if (!extracted) return { valid: false, reason: 'No product information extracted.' };
  if (extracted.isGymSupplement === false) {
    return {
      valid: false,
      reason: extracted.nonGymReason || 'Product identified outside gym & sports nutrition scope.',
    };
  }
  const textPool = [
    extracted.productName,
    extracted.brand,
    extracted.category,
    ...(extracted.frontClaims || []),
    ...(extracted.ingredients || []),
    extracted.rawText,
  ]
    .filter(Boolean)
    .join(' ');

  if (!textPool.trim()) return { valid: true, reason: null };
  if (NON_GYM_ITEM_RE.test(textPool) && !GYM_PRODUCT_OVERRIDE_RE.test(textPool)) {
    return {
      valid: false,
      reason: 'Detected non-gym snack, alcohol, or unrelated consumer product.',
    };
  }
  return { valid: true, reason: null };
}

function toCanonicalNutritionObj(macros = {}, caffeineMg = null) {
  return {
    servingSizeG: macros.servingSizeG ?? null,
    calories: macros.calories ?? null,
    protein_g: macros.proteinG ?? macros.protein_g ?? null,
    carbs_g: macros.carbsG ?? macros.carbs_g ?? null,
    sugar_g: macros.sugarG ?? macros.sugar_g ?? null,
    fat_g: macros.fatG ?? macros.fat_g ?? null,
    caffeine_mg: caffeineMg ?? macros.caffeineMg ?? macros.caffeine_mg ?? null,
    proteinG: macros.proteinG ?? macros.protein_g ?? null,
    carbsG: macros.carbsG ?? macros.carbs_g ?? null,
    sugarG: macros.sugarG ?? macros.sugar_g ?? null,
    fatG: macros.fatG ?? macros.fat_g ?? null,
    caffeineMg: caffeineMg ?? macros.caffeineMg ?? macros.caffeine_mg ?? null,
  };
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

async function readSseExtractStream(res, onServerStage) {
  const reader = res.body?.getReader?.();
  if (!reader) {
    return {
      httpStatus: res.status || 502,
      ok: false,
      errorCode: 'upstream_error',
      fallbackRequired: true,
      reason: 'Streaming response reader unavailable in this browser.',
    };
  }
  const decoder = new TextDecoder();
  let buffer = '';
  let finalPayload = null;

  const dispatchEventBlock = (block) => {
    const lines = block.split(/\r?\n/);
    let eventName = 'message';
    const dataLines = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    let parsed;
    try {
      parsed = JSON.parse(dataLines.join('\n'));
    } catch (_) {
      return;
    }
    if (eventName === 'stage') {
      if (typeof onServerStage === 'function') {
        onServerStage(parsed);
      }
    } else if (eventName === 'result') {
      finalPayload = { httpStatus: 200, ...parsed };
    } else if (eventName === 'fail') {
      finalPayload = {
        httpStatus: Number(parsed?.httpStatus) || 502,
        ...parsed,
      };
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() || '';
    for (const part of parts) {
      if (part.trim()) dispatchEventBlock(part);
    }
  }
  if (buffer.trim()) {
    dispatchEventBlock(buffer);
  }
  if (finalPayload) return finalPayload;

  return {
    httpStatus: res.status || 502,
    ok: false,
    errorCode: 'bad_json',
    fallbackRequired: true,
    reason: 'Extraction stream ended before returning a result.',
  };
}

let staticHostNoApiDetected = false;

async function singleGeminiExtractAttempt(dataUrls, onServerStage = null) {
  if (staticHostNoApiDetected) {
    return {
      httpStatus: 200,
      ok: false,
      errorCode: 'static_host_no_api',
      fallbackRequired: true,
      reason: 'Using fast on-device OCR (no Express backend attached to this static host).',
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EXTRACT_TIMEOUT_MS);
  const scanId = `sc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const useStream = typeof onServerStage === 'function';
  try {
    const token = await getFreshIdToken(false);
    const headers = {
      'Content-Type': 'application/json',
      Accept: useStream ? 'text/event-stream, application/json' : 'application/json',
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch('/api/scan/extract', {
      method: 'POST',
      headers,
      body: JSON.stringify({ images: dataUrls, stream: useStream, scanId }),
      signal: controller.signal,
    });
    const ct = res.headers?.get?.('content-type') || '';
    if (ct.includes('text/event-stream')) {
      return await readSseExtractStream(res, onServerStage);
    }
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
      if (ct.includes('text/html')) {
        staticHostNoApiDetected = true;
        return {
          httpStatus: res.status,
          ok: false,
          errorCode: 'static_host_no_api',
          fallbackRequired: true,
          reason: 'Using fast on-device OCR (static frontend deployment).',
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

const RETRYABLE_EXTRACT_CODES = new Set([
  'timeout',
  'bad_json',
  'schema_failed',
  'server_unreachable',
  'upstream_error',
]);
const NON_RETRYABLE_EXTRACT_CODES = new Set([
  'no_key',
  'invalid_key',
  'auth_not_configured',
  'auth_required',
  'EMAIL_NOT_VERIFIED',
  'payload_too_large',
  'quota',
  'quota_429',
  'rate_limited',
  'static_host_no_api',
]);

export async function callGeminiExtractionEndpoint(dataUrls, onServerStage = null) {
  const first = await singleGeminiExtractAttempt(dataUrls, onServerStage);
  if (first.ok) return first;

  // Avoid a duplicate 30s hang when the Express route already exhausted its internal retry on timeout
  if (first.serverRetried && first.errorCode === 'timeout') {
    return first;
  }

  const isRetryable5xx =
    Number(first.httpStatus) >= 500 && !NON_RETRYABLE_EXTRACT_CODES.has(first.errorCode);
  // Automatic 1x retry for transient timeouts / bad_json / schema_failed / 5xx / network blips
  if (RETRYABLE_EXTRACT_CODES.has(first.errorCode) || isRetryable5xx) {
    const second = await singleGeminiExtractAttempt(dataUrls, onServerStage);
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
  onStageChange = null,
} = {}) {
  const emitLocalStage = (stage, message) => {
    if (typeof onStageChange === 'function') onStageChange(stage, message);
  };
  const typedName = cleanProductHint(userTypedProductName ?? manualProductName);
  // Keep original full-res sources ONLY for local OCR fallback and thumbnails (max 4 photos)
  const imageSources = Array.isArray(files) ? files.filter(Boolean).slice(0, 4) : [];

  let preparedExtract = { images: [], stats: null };
  if (imageSources.length > 0) {
    emitLocalStage('Capturing', 'Preparing and optimizing label photo(s)...');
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
      category: off.category || meta.category || null,
      frontClaims: meta.frontClaims,
      ingredients: parsed.ingredients.map((i) => i.raw),
      proprietaryBlends: parsed.proprietaryBlends,
      nutritionPer100g: off.macros || null,
      nutritionPerServing: toCanonicalNutritionObj(off.macros || {}, meta.caffeine_mg ?? off.macros?.caffeineMg),
      servingSize: off.macros?.servingSizeG ? `${off.macros.servingSizeG}g` : null,
      protein_g: off.macros?.proteinG ?? null,
      carbs_g: off.macros?.carbsG ?? null,
      sugar_g: off.macros?.sugarG ?? null,
      fat_g: off.macros?.fatG ?? null,
      caffeine_mg: meta.caffeine_mg ?? off.macros?.caffeineMg ?? null,
      allergens: meta.allergens,
      warnings: meta.warnings,
      rawText: textToParse,
      fieldConfidence: { productName: resolvedName ? 90 : 0, ingredients: 85, nutrition: 80, overall: 85 },
      engineUsed: off.source === 'barcode_catalog' ? 'barcode:supplement_registry' : 'barcode:openfoodfacts',
      fallbackReason: null,
      barcodeDetected: barcode,
      catalogMatchUsed: off.source === 'barcode_catalog',
      catalogBanner:
        off.source === 'barcode_catalog'
          ? 'Identified via verified barcode registry — upload back panel photo to confirm batch'
          : null,
      catalogReference: null,
      ocrMeta: {
        confidence: 88,
        engine: off.source === 'barcode_catalog' ? 'barcode:supplement_registry' : 'barcode:openfoodfacts',
      },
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

    const hasNutritionManual =
      macros.servingSizeG != null ||
      macros.proteinG != null ||
      macros.sugarG != null ||
      macros.calories != null;
    const manualMissingParts = [];
    if (nonLabel) {
      manualMissingParts.push('product label photos');
    } else {
      if (scannedIngredients.length === 0) manualMissingParts.push('ingredients panel');
      if (!hasNutritionManual) manualMissingParts.push('nutrition table');
      if (!(meta.productName || matchedCatalog) && !(meta.brand || matchedCatalog?.brand)) {
        manualMissingParts.push('front label');
      }
    }

    const extracted = {
      isProductLabel: !nonLabel,
      photoType: [cls.type === 'ingredients_panel' ? 'ingredients' : cls.type === 'nutrition_table' ? 'nutrition' : cls.type],
      photoTypes: [cls.type],
      missingParts: manualMissingParts,
      missingBackPanel: isFrontOnlyManual && scannedIngredients.length === 0,
      productName: meta.productName || (matchedCatalog ? `${matchedCatalog.brand} ${matchedCatalog.name}` : null),
      nameSource: meta.productName ? meta.nameSource : matchedCatalog ? 'Read from label' : 'Unknown',
      brand: meta.brand || matchedCatalog?.brand || null,
      category: meta.category || matchedCatalog?.category || null,
      frontClaims: meta.frontClaims,
      ingredients: scannedIngredients,
      proprietaryBlends: hasScannedIng ? parsed.proprietaryBlends : [],
      nutritionPer100g: null,
      nutritionPerServing: toCanonicalNutritionObj(macros, meta.caffeine_mg),
      nutritionRows: [],
      servingSize: macros.servingSizeG != null ? `${macros.servingSizeG}g` : null,
      servingsPerContainer: null,
      calories_kcal: macros.calories ?? null,
      protein_g: macros.proteinG ?? null,
      carbs_g: macros.carbsG ?? null,
      sugar_g: macros.sugarG ?? null,
      fat_g: macros.fatG ?? null,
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
  let discoveredModelsList = [];
  try {
    const geminiRes = await callGeminiExtractionEndpoint(requestImages, (evt) => {
      if (evt?.stage) {
        emitLocalStage(evt.stage, evt.message || '');
      }
    });
    if (Array.isArray(geminiRes?.availableModels) && geminiRes.availableModels.length > 0) {
      discoveredModelsList = geminiRes.availableModels;
    }
    if (geminiRes.errorCode === 'payload_too_large' || geminiRes.httpStatus === 413) {
      const largeErr = new Error(geminiRes.reason || PAYLOAD_TOO_LARGE_MSG);
      largeErr.code = 'PAYLOAD_TOO_LARGE';
      throw largeErr;
    }
    if (geminiRes.ok && geminiRes.data) {
      const g = geminiRes.data;
      const gPhotoTypes =
        Array.isArray(g.photoTypes) && g.photoTypes.length > 0
          ? g.photoTypes
          : Array.isArray(g.photoType)
          ? g.photoType.map((t) =>
              t === 'ingredients' ? 'ingredients_panel' : t === 'nutrition' ? 'nutrition_table' : t
            )
          : [];
      const hasBackInGemini =
        gPhotoTypes.length === 0 ||
        gPhotoTypes.some(
          (t) =>
            t === 'ingredients_panel' ||
            t === 'nutrition_table' ||
            t === 'ingredients' ||
            t === 'nutrition'
        );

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
        const brandPrefix =
          g.brand && !cleanGeminiName.toLowerCase().includes(g.brand.toLowerCase())
            ? `${g.brand} ${cleanGeminiName}`
            : cleanGeminiName;
        resolvedName =
          g.flavor && !brandPrefix.toLowerCase().includes(g.flavor.toLowerCase())
            ? `${brandPrefix} (${g.flavor})`
            : brandPrefix;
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

      const computedMissingParts = Array.isArray(g.missingParts) && g.missingParts.length > 0
        ? [...g.missingParts]
        : [
            ...(safeIngredients.length === 0 ? ['ingredients panel'] : []),
            ...(proteinG == null && calories == null && servingSz == null ? ['nutrition table'] : []),
            ...(!resolvedName && !(g.brand || fallbackMeta.brand) ? ['front label'] : []),
          ];

      const extracted = {
        ...g,
        photoType: Array.isArray(g.photoType) ? g.photoType : gPhotoTypes,
        photoTypes: gPhotoTypes,
        missingParts: computedMissingParts,
        missingBackPanel,
        productName: resolvedName,
        nameSource,
        brand: g.brand || fallbackMeta.brand || matchedCatalog?.brand || null,
        category: g.category || fallbackMeta.category || matchedCatalog?.category || null,
        frontClaims: g.frontClaims?.length ? g.frontClaims : fallbackMeta.frontClaims,
        ingredients: safeIngredients,
        proprietaryBlends: hasBackInGemini ? g.proprietaryBlends || [] : [],
        nutritionPerServing: hasBackInGemini && gNut?.hasAnyNutrition ? gNut.numeric : g.nutritionPerServing,
        nutritionRows: hasBackInGemini && Array.isArray(g.nutritionRows) ? g.nutritionRows : [],
        servingSize: servingSz,
        servingsPerContainer: hasBackInGemini ? g.servingsPerContainer ?? null : null,
        calories_kcal: calories,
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
        chosenModel: geminiRes.chosenModel || geminiRes.modelUsed || String(geminiRes.engine || '').replace(/^gemini:/i, '') || null,
        availableModels: geminiRes.availableModels || discoveredModelsList,
        timingMs: geminiRes.timingMs ?? null,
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
          chosenModel: geminiRes.chosenModel || geminiRes.modelUsed || null,
          availableModels: geminiRes.availableModels || discoveredModelsList,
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
  emitLocalStage('Reading', 'Reading label locally via offline OCR...');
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

    // 2nd-pass high-zoom crop only when pass 1 missed ingredients AND missed product/brand identity
    const hasPass1Identity = Boolean(
      matchFrontLabelCatalog(imgText) || extractMetadataFromText(imgText, typedName, imgLines).brand
    );
    if (!activeCrop && !fastMode && ocrRes?.regionBBox && !hasPass1Identity) {
      const pass1Parsed = parseLabelAndMatch(imgText);
      if (pass1Parsed.recognizedCount < 2 && imgConf < 68) {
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

  const computedMissingParts = [];
  if (nonLabel) {
    computedMissingParts.push('product label photos');
  } else {
    if (finalIngredients.length === 0) computedMissingParts.push('ingredients panel');
    if (!hasAnyNutrition) computedMissingParts.push('nutrition table');
    if (!resolvedName && !(offBrand || meta.brand || matchedCatalog?.brand)) {
      computedMissingParts.push('front label');
    }
  }

  const extracted = {
    isProductLabel: !nonLabel,
    photoType: photoTypes.map((t) =>
      t === 'ingredients_panel' ? 'ingredients' : t === 'nutrition_table' ? 'nutrition' : t
    ),
    photoTypes,
    missingParts: computedMissingParts,
    missingBackPanel,
    productName: resolvedName,
    nameSource,
    brand: offBrand || meta.brand || matchedCatalog?.brand || null,
    category: meta.category || matchedCatalog?.category || null,
    frontClaims: meta.frontClaims,
    ingredients: finalIngredients,
    proprietaryBlends: finalPropBlends,
    nutritionPer100g: null,
    nutritionPerServing: hasAnyNutrition ? toCanonicalNutritionObj(macros, meta.caffeine_mg) : null,
    nutritionRows: [],
    servingSize: macros.servingSizeG != null ? `${macros.servingSizeG}g` : null,
    servingsPerContainer: null,
    calories_kcal: macros.calories ?? null,
    protein_g: macros.proteinG ?? null,
    carbs_g: macros.carbsG ?? null,
    sugar_g: macros.sugarG ?? null,
    fat_g: macros.fatG ?? null,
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
 * Resolves verified formulation data (ingredients + nutrition) when the user scans ONLY a front-of-pack product photo.
 * Priority: (1) local Verified Supplement Catalog match -> (2) backend /api/scan/lookup-product (Open Food Facts -> Gemini ref).
 * Explicitly tags referenceSource / catalogBanner so transparency is preserved and batch verification via back photo remains one tap away.
 */
export async function resolveFrontProductFormulation(extracted) {
  if (!extracted || extracted.isProductLabel === false) return extracted;
  const ingClean = (extracted.ingredients || []).filter((s) => String(s || '').trim());
  const currentNut = normalizeNutritionSnapshot(extracted);
  const parsedCurrent = ingClean.length > 0 ? parseLabelAndMatch(ingClean.join(', ')) : { recognizedCount: 0, totalCount: 0 };
  const isPureSingleReady =
    ingClean.length >= 1 &&
    ingClean.length <= 2 &&
    parsedCurrent.recognizedCount === ingClean.length &&
    currentNut.hasAnyNutrition &&
    /creatine|glutamine|citrulline|beta.?alanine|carnitine|taurine|whey\s+protein\s+isolate/i.test(ingClean[0] || '');

  const alreadyComplete =
    !extracted.missingBackPanel &&
    ((parsedCurrent.recognizedCount >= 3 && currentNut.hasAnyNutrition) || isPureSingleReady);
  if (alreadyComplete) return extracted;

  const catalogQueryText = [extracted.brand, extracted.productName, extracted.rawText]
    .filter(Boolean)
    .join(' ');
  const ref =
    extracted.catalogReference ||
    (catalogQueryText.trim()
      ? matchFrontLabelCatalog(catalogQueryText, extracted.brand)
      : null);

  if (ref?.ingredientsText) {
    const parsedRef = parseLabelAndMatch(ref.ingredientsText);
    const macrosRef = extractMacrosFromOCR(ref.ingredientsText);
    const metaRef = extractMetadataFromText(ref.ingredientsText, extracted.productName);
    const ingList = parsedRef.ingredients.map((i) => i.raw);
    const proteinVal = macrosRef.proteinG ?? ref.proteinG ?? null;
    const sugarVal = macrosRef.sugarG ?? ref.sugarG ?? null;
    const calVal = macrosRef.calories ?? ref.calories ?? null;
    const servVal = macrosRef.servingSizeG ?? ref.servingSizeG ?? null;
    const carbsVal = macrosRef.carbsG ?? ref.carbsG ?? null;
    const fatVal = macrosRef.fatG ?? ref.fatG ?? null;
    const conf = computeExtractionConfidence({
      recognizedCount: parsedRef.recognizedCount,
      totalCount: parsedRef.totalCount || ingList.length,
      protein_g: proteinVal,
      sugar_g: sugarVal,
      servingSize: servVal,
      calories: calVal,
      carbs_g: carbsVal,
      fat_g: fatVal,
    });
    return {
      ...extracted,
      missingBackPanel: false,
      missingParts: [],
      catalogMatchUsed: true,
      referenceSource: 'catalog',
      catalogBanner: `Matched formulation from Verified Catalog (${ref.brand} ${ref.name}) — add back label photo to verify your batch`,
      ingredients: ingList,
      proprietaryBlends: parsedRef.proprietaryBlends,
      nutritionPerServing: {
        servingSizeG: servVal,
        protein_g: proteinVal,
        sugar_g: sugarVal,
        calories: calVal,
        carbs_g: carbsVal,
        fat_g: fatVal,
      },
      servingSize: servVal != null ? `${servVal}g` : null,
      calories_kcal: calVal,
      protein_g: proteinVal,
      sugar_g: sugarVal,
      allergens: extracted.allergens?.length ? extracted.allergens : metaRef.allergens,
      warnings: extracted.warnings?.length ? extracted.warnings : metaRef.warnings,
      rawText: extracted.rawText || ref.ingredientsText,
      fieldConfidence: {
        ...(extracted.fieldConfidence || {}),
        ingredients: conf,
        nutrition: proteinVal != null || calVal != null ? 88 : 0,
        overall: conf,
      },
      ocrMeta: {
        ...(extracted.ocrMeta || {}),
        confidence: conf,
      },
    };
  }

  // Skip backend lookup immediately if this static deployment has no Express backend
  if (staticHostNoApiDetected) {
    return extracted;
  }

  // Fallback for ALL other commercial products: backend Open Food Facts + Gemini manufacturer lookup
  if (!extracted.productName && !extracted.brand) return extracted;
  try {
    const token = await getFreshIdToken(false);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch('/api/scan/lookup-product', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        productName: extracted.productName,
        brand: extracted.brand,
        category: extracted.category,
        flavor: extracted.flavor,
        frontClaims: extracted.frontClaims || [],
      }),
    });
    if (!res.ok) {
      return {
        ...extracted,
        lookupFailureReason: `Product reference lookup returned HTTP ${res.status}`,
      };
    }
    const json = await res.json();
    if (json?.ok && json?.data && Array.isArray(json.data.ingredients) && json.data.ingredients.length >= 1) {
      const d = json.data;
      const gNut = normalizeNutritionSnapshot(d);
      const parsedLookup = parseLabelAndMatch(d.ingredients.join(', '));
      const conf = Math.max(
        76,
        computeExtractionConfidence({
          recognizedCount: parsedLookup.recognizedCount,
          totalCount: parsedLookup.totalCount || d.ingredients.length,
          protein_g: gNut.numeric.protein_g,
          sugar_g: gNut.numeric.sugar_g,
          servingSize: gNut.display.servingSize !== 'Unknown' ? gNut.display.servingSize : null,
          calories: gNut.numeric.calories,
          carbs_g: gNut.numeric.carbs_g,
          fat_g: gNut.numeric.fat_g,
          caffeine_mg: d.caffeine_mg,
        })
      );
      return {
        ...extracted,
        productName: extracted.productName || cleanProductHint(d.productName) || null,
        nameSource: extracted.productName ? (extracted.nameSource || 'Read from label') : (cleanProductHint(d.productName) ? 'Read from label' : (extracted.nameSource || 'Unknown')),
        brand: extracted.brand || d.brand || null,
        category: extracted.category || d.category || null,
        missingBackPanel: false,
        missingParts: [],
        catalogMatchUsed: true,
        referenceSource: json.source || 'product_lookup',
        catalogBanner: `Matched standard formulation via ${
          json.source === 'openfoodfacts' ? 'Open Food Facts' : 'Product Reference Lookup'
        } — add back label photo to verify your batch`,
        ingredients: d.ingredients,
        proprietaryBlends: d.proprietaryBlends || [],
        nutritionPerServing: gNut.hasAnyNutrition ? gNut.numeric : d.nutritionPerServing,
        nutritionRows: d.nutritionRows || [],
        servingSize: gNut.display.servingSize !== 'Unknown' ? gNut.display.servingSize : d.servingSize,
        servingsPerContainer: d.servingsPerContainer ?? null,
        calories_kcal: gNut.numeric.calories,
        protein_g: gNut.numeric.protein_g,
        sugar_g: gNut.numeric.sugar_g,
        caffeine_mg: d.caffeine_mg ?? gNut.numeric.caffeine_mg ?? null,
        allergens: d.allergens?.length ? d.allergens : extracted.allergens || [],
        warnings: d.warnings?.length ? d.warnings : extracted.warnings || [],
        rawText: d.rawText || d.ingredients.join(', '),
        fieldConfidence: {
          ...(extracted.fieldConfidence || {}),
          ingredients: conf,
          nutrition: gNut.hasAnyNutrition ? 86 : 0,
          overall: conf,
        },
        ocrMeta: {
          ...(extracted.ocrMeta || {}),
          confidence: conf,
        },
      };
    }
    if (json?.reason) {
      return {
        ...extracted,
        lookupFailureReason: json.reason,
      };
    }
  } catch (err) {
    return {
      ...extracted,
      lookupFailureReason: err?.message || 'Product reference lookup unreachable.',
    };
  }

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

  const mergedShortTypes = mergedTypes.map((t) =>
    t === 'ingredients_panel' ? 'ingredients' : t === 'nutrition_table' ? 'nutrition' : t
  );
  const mergedMissing = (backExtracted?.missingParts || []).filter(
    (p) => !/front/i.test(p)
  );

  return {
    ...backExtracted,
    isProductLabel: true,
    photoType: mergedShortTypes,
    photoTypes: mergedTypes,
    missingParts: mergedMissing,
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

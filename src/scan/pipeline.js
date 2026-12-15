import {
  extractProductData,
  resolveFrontProductFormulation,
  isGymOrSportsNutritionProduct,
  NON_GYM_PRODUCT_MESSAGE,
} from './extractor.js';
import { normalizeExtractedIngredients } from './normalizer.js';
import { analyzeNormalizedProduct } from './analyzer.js';
import { normalizeResult, normalizeNutritionSnapshot } from './resultSchema.js';

export const PIPELINE_STAGES = [
  { id: 'Capturing', label: 'Capturing' },
  { id: 'Reading', label: 'Reading' },
  { id: 'Matching', label: 'Matching' },
  { id: 'Analyzing', label: 'Analyzing' },
  { id: 'Scoring', label: 'Scoring' },
];

/**
 * Step 1 of interactive scan: Capture -> Read (Gemini / Tesseract fallback) -> Match dictionary.
 * Pauses before analysis so the user can review and edit extracted fields if desired.
 */
export async function extractAndMatchPipeline({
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
  const notify = (stage, message) => {
    if (typeof onStageChange === 'function') onStageChange(stage, message);
  };

  notify('Capturing', 'Preparing label images & checking local scan cache...');
  const extracted = await extractProductData({
    files,
    cropRect,
    barcode,
    manualText,
    userTypedProductName,
    manualProductName,
    fastMode,
    skipCache,
    onStageChange,
  });

  notify('Matching', 'Normalizing ingredients against 300+ supplement dictionary entries...');
  const normalized = normalizeExtractedIngredients(
    extracted.ingredients || [],
    extracted.proprietaryBlends || []
  );

  return { extracted, normalized };
}

/**
 * Step 2 of interactive scan: Re-match edited fields -> Deterministic Stage 4 Rules -> Score & Swaps.
 */
export async function scoreReviewedExtraction({
  extracted,
  healthProfile = {},
  useMLService = true,
  onStageChange = null,
} = {}) {
  const notify = (stage, message) => {
    if (typeof onStageChange === 'function') onStageChange(stage, message);
  };

  notify('Matching', 'Normalizing reviewed ingredient list...');
  const normalized = normalizeExtractedIngredients(
    extracted?.ingredients || [],
    extracted?.proprietaryBlends || []
  );

  notify('Analyzing', 'Checking banned substances, combinations, claim mismatches & health profile...');
  notify('Scoring', 'Computing deterministic purity score & Smart Swaps...');
  const analyzed = await analyzeNormalizedProduct({
    extracted,
    normalized,
    healthProfile,
    useMLService,
  });
  return normalizeResult(analyzed);
}

/**
 * Converts a Demo Product Library item into a strict label extraction payload (zero hardcoded scores)
 * so it flows through the exact same normalization, rule checks, ML scoring, history & PDF path as real scans.
 */
export function demoProductToExtraction(demoProduct) {
  const nut = demoProduct?.nutritionPerServing || {};
  const ingList = Array.isArray(demoProduct?.ingredients) ? demoProduct.ingredients : [];
  const rawLines = [
    `${demoProduct.brand || ''} ${demoProduct.name || ''}`.trim(),
    `Serving Size: ${demoProduct.servingSize || 'Unknown'}`,
    `Calories: ${nut.calories ?? 'Unknown'} kcal | Protein: ${nut.protein_g ?? 'Unknown'}g | Carbs: ${nut.carbs_g ?? 'Unknown'}g | Sugars: ${nut.sugar_g ?? 'Unknown'}g | Fat: ${nut.fat_g ?? 'Unknown'}g`,
    `Ingredients: ${ingList.join(', ')}`,
  ];
  if (Array.isArray(demoProduct?.proprietaryBlends) && demoProduct.proprietaryBlends.length > 0) {
    rawLines.push(
      `Proprietary Blends: ${demoProduct.proprietaryBlends
        .map((b) => `${b.name}${b.totalAmount ? ` (${b.totalAmount})` : ' (Hidden)'}: ${(b.components || []).join(', ')}`)
        .join('; ')}`
    );
  }
  return {
    isProductLabel: true,
    photoTypes: ['front', 'ingredients_panel', 'nutrition_table'],
    missingBackPanel: false,
    source: 'demo',
    isDemoSample: true,
    demoProductId: demoProduct.id,
    priceINR: demoProduct.price ?? null,
    productName: `${demoProduct.brand} ${demoProduct.name}`.trim(),
    nameSource: 'Demo sample',
    brand: demoProduct.brand || null,
    flavor: demoProduct.flavor || null,
    category: demoProduct.category || 'Supplement',
    frontClaims: Array.isArray(demoProduct.frontClaims) ? demoProduct.frontClaims : [],
    ingredients: ingList,
    proprietaryBlends: Array.isArray(demoProduct.proprietaryBlends) ? demoProduct.proprietaryBlends : [],
    nutritionPerServing: {
      calories: nut.calories ?? null,
      protein_g: nut.protein_g ?? null,
      carbs_g: nut.carbs_g ?? null,
      sugar_g: nut.sugar_g ?? null,
      fat_g: nut.fat_g ?? null,
      caffeine_mg: nut.caffeine_mg ?? null,
      servingSizeG: parseFloat(demoProduct.servingSize) || null,
    },
    servingSize: demoProduct.servingSize || null,
    protein_g: nut.protein_g ?? null,
    sugar_g: nut.sugar_g ?? null,
    caffeine_mg: nut.caffeine_mg ?? null,
    allergens: Array.isArray(demoProduct.allergens) ? demoProduct.allergens : [],
    warnings: [],
    rawText: rawLines.join('\n'),
    fieldConfidence: { productName: 100, ingredients: 98, nutrition: 98, overall: 98 },
    engineUsed: 'demo-library',
    ocrMeta: { confidence: 98, engine: 'demo-library', isDemoSample: true },
  };
}

/**
 * Full 5-stage analysis pipeline for a Demo Product Library item.
 */
export async function runDemoProductScan(
  demoProduct,
  { healthProfile = {}, useMLService = true, onStageChange = null } = {}
) {
  const notify = (stage, message) => {
    if (typeof onStageChange === 'function') onStageChange(stage, message);
  };
  notify('Capturing', `Loading sample label for ${demoProduct.brand} ${demoProduct.name}...`);
  notify('Reading', 'Reading demo product ingredients & nutrition facts...');
  const extracted = demoProductToExtraction(demoProduct);
  return scoreReviewedExtraction({
    extracted,
    healthProfile,
    useMLService,
    onStageChange,
  });
}

/**
 * Full 5-stage end-to-end scan pipeline (used by live scans & automated test suite).
 */
export async function runFullScanPipeline(params = {}) {
  const { extracted, normalized } = await extractAndMatchPipeline(params);
  const notify = (stage, message) => {
    if (typeof params.onStageChange === 'function') params.onStageChange(stage, message);
  };

  notify('Analyzing', 'Checking banned substances, combinations, claim mismatches & health profile...');
  notify('Scoring', 'Computing deterministic purity score & Smart Swaps...');

  const analyzed = await analyzeNormalizedProduct({
    extracted,
    normalized,
    healthProfile: params.healthProfile || {},
    useMLService: params.useMLService ?? true,
  });
  return normalizeResult(analyzed);
}

/**
 * Shared direct scan flow (used by Compare photo uploads & automated workflows):
 * extracts label/photo, validates gym-product scope, resolves front-only formulation if needed,
 * and scores with live ML /spiking + /score.
 */
export async function analyzeUploadedLabelDirect({
  files = [],
  barcode = null,
  manualText = '',
  userTypedProductName = null,
  healthProfile = {},
  onStageChange = null,
} = {}) {
  const notify = (stage, message) => {
    if (typeof onStageChange === 'function') onStageChange(stage, message);
  };

  const { extracted, normalized } = await extractAndMatchPipeline({
    files,
    barcode,
    manualText,
    userTypedProductName,
    onStageChange: notify,
  });

  const gymCheck = isGymOrSportsNutritionProduct(extracted);
  if (!gymCheck.valid) {
    const err = new Error(NON_GYM_PRODUCT_MESSAGE);
    err.code = 'NON_GYM_PRODUCT';
    throw err;
  }

  const recognizedCount = Number(normalized?.recognizedCount || 0);
  const hasIngredients = (extracted?.ingredients || []).some((s) => String(s || '').trim());
  const hasBannedToken = (normalized?.items || []).some((i) => i.baseStatus === 'banned_wada');
  const hasCatalogMatch = Boolean(
    extracted?.catalogMatchUsed && extracted?.catalogReference?.ingredientsText
  );
  const hasFrontIdentity = Boolean(
    extracted?.missingBackPanel ||
      extracted?.productName ||
      extracted?.brand ||
      (extracted?.category && extracted.category !== 'Unknown') ||
      hasCatalogMatch
  );
  const isNonLabel = extracted?.isProductLabel === false && !hasCatalogMatch && recognizedCount === 0;
  if (isNonLabel || (!hasBannedToken && !hasIngredients && !hasFrontIdentity)) {
    const err = new Error(
      "We couldn't read this label clearly. Try better light and get closer to the ingredients."
    );
    err.code = 'UNREADABLE_LABEL';
    throw err;
  }

  const nutCheck = normalizeNutritionSnapshot(extracted || {});
  const needsFormulationLookup =
    extracted?.isProductLabel !== false &&
    Boolean(extracted?.productName || extracted?.brand || hasCatalogMatch) &&
    (extracted?.missingBackPanel ||
      recognizedCount === 0 ||
      (recognizedCount < 3 && !nutCheck.hasAnyNutrition));

  const scoringExtraction = needsFormulationLookup
    ? await resolveFrontProductFormulation(extracted)
    : extracted;

  return scoreReviewedExtraction({
    extracted: scoringExtraction,
    healthProfile,
    useMLService: true,
    onStageChange: notify,
  });
}

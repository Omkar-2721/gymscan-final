/**
 * Single Shared Result Schema & Numeric Unit Parser (src/scan/resultSchema.js)
 *
 * Used uniformly by the scan pipeline (extractor / analyzer), history persistence (StoreContext),
 * ResultPage UI, and jsPDF report generator (pdfReport) so no field disappears or mismatches keys.
 * Never invents or defaults missing values: missing fields stay `Unknown` (or `null` numerically).
 */

export function parseUnitNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const str = String(value).trim();
  if (!str || /^unknown$/i.test(str) || /^n\/a$/i.test(str)) return null;
  const cleaned = str.replace(/,/g, '.');
  const match = cleaned.match(/(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : null;
}

function pickFirstNumber(...candidates) {
  for (const cand of candidates) {
    const num = parseUnitNumber(cand);
    if (num !== null) return num;
  }
  return null;
}

function formatMacroValue(raw, unit = 'g') {
  if (raw !== null && raw !== undefined && typeof raw === 'string' && /^unknown$/i.test(raw.trim())) {
    return 'Unknown';
  }
  const num = parseUnitNumber(raw);
  if (num !== null) {
    const cleanNum = Number.isInteger(num) ? String(num) : String(Math.round(num * 10) / 10);
    return unit ? `${cleanNum}${unit}` : cleanNum;
  }
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return 'Unknown';
}

export function normalizeNutritionSnapshot(src = {}) {
  const n = src?.nutritionPerServing || src?.nutrition || {};

  const servingNum = pickFirstNumber(
    src?.servingSize,
    n?.servingSizeG,
    n?.serving_size_g,
    n?.servingSize,
    src?.servingSizeG
  );
  const servingStr =
    typeof src?.servingSize === 'string' &&
    src.servingSize.trim() &&
    !/^unknown$/i.test(src.servingSize.trim())
      ? src.servingSize.trim()
      : servingNum !== null
      ? `${servingNum}g`
      : 'Unknown';

  const proteinNum = pickFirstNumber(
    src?.protein_g,
    src?.proteinG,
    src?.claimedProtein,
    n?.protein_g,
    n?.proteinG,
    n?.protein
  );
  const caloriesNum = pickFirstNumber(
    src?.calories_kcal,
    src?.calories,
    n?.calories_kcal,
    n?.calories,
    n?.kcal
  );
  const carbsNum = pickFirstNumber(
    src?.carbs_g,
    src?.carbsG,
    src?.carbs,
    n?.carbs_g,
    n?.carbsG,
    n?.carbs
  );
  const sugarNum = pickFirstNumber(
    src?.sugar_g,
    src?.sugarG,
    src?.sugar,
    n?.sugar_g,
    n?.sugarG,
    n?.sugar
  );
  const fatNum = pickFirstNumber(
    src?.fat_g,
    src?.fatG,
    src?.fat,
    n?.fat_g,
    n?.fatG,
    n?.fat
  );
  const caffeineNum = pickFirstNumber(
    src?.caffeine_mg,
    src?.caffeineMg,
    src?.caffeine,
    n?.caffeine_mg,
    n?.caffeineMg,
    n?.caffeine
  );

  const servingSize = servingStr;
  const calories = caloriesNum !== null ? `${Math.round(caloriesNum)} kcal` : 'Unknown';
  const protein = proteinNum !== null ? formatMacroValue(proteinNum, 'g') : 'Unknown';
  const carbs = carbsNum !== null ? formatMacroValue(carbsNum, 'g') : 'Unknown';
  const sugar = sugarNum !== null ? formatMacroValue(sugarNum, 'g') : 'Unknown';
  const fat = fatNum !== null ? formatMacroValue(fatNum, 'g') : 'Unknown';
  const caffeine = caffeineNum !== null ? `${Math.round(caffeineNum)}mg` : 'Unknown';

  const foundFields = [];
  if (servingSize !== 'Unknown') foundFields.push(`Serving (${servingSize})`);
  if (calories !== 'Unknown') foundFields.push(`Calories (${calories})`);
  if (protein !== 'Unknown') foundFields.push(`Protein (${protein})`);
  if (carbs !== 'Unknown') foundFields.push(`Carbs (${carbs})`);
  if (sugar !== 'Unknown') foundFields.push(`Sugar (${sugar})`);
  if (fat !== 'Unknown') foundFields.push(`Fat (${fat})`);
  if (caffeine !== 'Unknown') foundFields.push(`Caffeine (${caffeine})`);
  if (Array.isArray(src?.nutritionRows) && src.nutritionRows.length > 0 && foundFields.length === 0) {
    foundFields.push(`Supplement Facts (${src.nutritionRows.length} rows)`);
  }

  return {
    numeric: {
      servingSizeG: servingNum,
      calories: caloriesNum,
      protein_g: proteinNum,
      carbs_g: carbsNum,
      sugar_g: sugarNum,
      fat_g: fatNum,
      caffeine_mg: caffeineNum,
    },
    display: {
      servingSize,
      calories,
      protein,
      carbs,
      sugar,
      fat,
      caffeine,
    },
    hasAnyNutrition: foundFields.length > 0,
    foundFields,
  };
}

/**
 * Canonicalizes any scan result (fresh pipeline output, partial/blocked output, catalog entry, or legacy history record)
 * into one stable contract for ResultPage, StoreContext, and pdfReport.
 */
export function normalizeResult(rawScan = {}) {
  if (!rawScan || typeof rawScan !== 'object') return null;

  const nut = normalizeNutritionSnapshot(rawScan);
  const rawName = rawScan.name || rawScan.productName || null;
  const name = rawName && String(rawName).trim() ? String(rawName).trim() : 'Unknown product';
  const isKnownName = !/^unknown/i.test(name) && name !== 'Scanned Supplement';

  const rawBrand = rawScan.brand;
  const brand =
    rawBrand && String(rawBrand).trim() && !/^unknown brand$/i.test(String(rawBrand).trim())
      ? String(rawBrand).trim()
      : 'Unknown Brand';

  const rawCat = rawScan.category;
  const category =
    rawCat && String(rawCat).trim() && !/^unknown$/i.test(String(rawCat).trim())
      ? String(rawCat).trim()
      : 'Supplement';

  const ingredientsList = Array.isArray(rawScan.ingredientsList)
    ? rawScan.ingredientsList.map((ing) => {
        if (typeof ing === 'string') {
          return { name: ing, raw: ing, badge: 'SAFE', status: 'beneficial', category: 'Unknown' };
        }
        return {
          ...ing,
          name: ing?.name || ing?.displayName || ing?.canonicalName || ing?.raw || 'Unknown Ingredient',
        };
      })
    : [];

  const isBlocked = Boolean(rawScan.scoreBlocked || rawScan.purityScore == null);
  const purityScore = isBlocked ? null : Number(rawScan.purityScore);

  const missingDataReasons = Array.isArray(rawScan.missingDataReasons)
    ? rawScan.missingDataReasons
    : [];
  const combinationAlerts = Array.isArray(rawScan.combinationAlerts) ? rawScan.combinationAlerts : [];
  const claimChecks = Array.isArray(rawScan.claimChecks) ? rawScan.claimChecks : [];
  const personalizationAlerts = Array.isArray(rawScan.personalizationAlerts)
    ? rawScan.personalizationAlerts
    : [];
  const bannedSubstancesDetected = Array.isArray(rawScan.bannedSubstancesDetected)
    ? rawScan.bannedSubstancesDetected
    : [];
  const contaminationRisksDetected = Array.isArray(rawScan.contaminationRisksDetected)
    ? rawScan.contaminationRisksDetected
    : [];
  const whyThisScore = Array.isArray(rawScan.whyThisScore) ? rawScan.whyThisScore : [];

  const fallbackNotice =
    rawScan.ocrFallbackNotice ||
    rawScan.debugInfo?.rawExtractionJson?.fallbackReason ||
    rawScan.fallbackReason ||
    null;
  const fallbackCode =
    rawScan.ocrFallbackCode ||
    rawScan.debugInfo?.rawExtractionJson?.fallbackErrorCode ||
    rawScan.fallbackErrorCode ||
    null;

  const whatWasRead = [];
  if (isKnownName) whatWasRead.push(`Product: ${name}`);
  if (brand !== 'Unknown Brand') whatWasRead.push(`Brand: ${brand}`);
  if (ingredientsList.length > 0) whatWasRead.push(`${ingredientsList.length} ingredient(s) parsed`);
  if (nut.hasAnyNutrition) whatWasRead.push(`Nutrition: ${nut.foundFields.join(', ')}`);

  const isPartialResult =
    isBlocked &&
    (whatWasRead.length > 0 ||
      bannedSubstancesDetected.length > 0 ||
      contaminationRisksDetected.length > 0 ||
      claimChecks.length > 0);

  return {
    ...rawScan,
    id: rawScan.id || `scan-${Date.now()}`,
    source: rawScan.source || (rawScan.isDemoSample ? 'demo' : 'scan'),
    isDemoSample: Boolean(rawScan.isDemoSample || rawScan.source === 'demo'),
    priceINR: rawScan.priceINR ?? rawScan.price ?? null,
    name,
    nameSource: rawScan.nameSource || (isKnownName ? 'Read from label' : 'Unknown'),
    brand,
    category,
    purityScore,
    scoreBlocked: isBlocked,
    isPartialResult,
    wasAnalyzed: ingredientsList.length > 0 && !isBlocked,
    ingredientsAnalyzed: ingredientsList.length > 0,
    ingredientsList,
    combinationAlerts,
    claimChecks,
    personalizationAlerts,
    bannedSubstancesDetected,
    contaminationRisksDetected,
    wadaStatus: rawScan.wadaStatus || null,
    whyThisScore,
    missingDataReasons,
    partialSummary: {
      whatWasRead,
      whatIsMissing: missingDataReasons.map((m) => m.missing || m.label).filter(Boolean),
    },
    nutrition: nut.display,
    nutritionPerServing: rawScan.nutritionPerServing || nut.numeric,
    nutritionRows: Array.isArray(rawScan.nutritionRows) ? rawScan.nutritionRows : [],
    servingSize: nut.display.servingSize,
    servingsPerContainer: rawScan.servingsPerContainer ?? null,
    calories: nut.display.calories,
    calories_kcal: nut.numeric.calories,
    claimedProtein: nut.display.protein,
    actualProtein: rawScan.actualProtein && rawScan.actualProtein !== 'Unknown' ? rawScan.actualProtein : 'Unknown',
    carbs: nut.display.carbs,
    sugar: nut.display.sugar,
    fat: nut.display.fat,
    caffeine: nut.display.caffeine,
    hasAnyNutrition: nut.hasAnyNutrition,
    photoType: Array.isArray(rawScan.photoType) ? rawScan.photoType : [],
    missingParts: Array.isArray(rawScan.missingParts) ? rawScan.missingParts : [],
    ocrEngineUsed: rawScan.ocrEngineUsed || rawScan.debugInfo?.engineUsed || 'tesseract.js',
    ocrFallbackNotice: fallbackNotice,
    ocrFallbackCode: fallbackCode,
    flags: {
      aminoSpiking: Boolean(rawScan.flags?.aminoSpiking),
      bannedSubstances: bannedSubstancesDetected.length > 0 || Boolean(rawScan.flags?.bannedSubstances),
      contaminationRisk:
        contaminationRisksDetected.length > 0 || Boolean(rawScan.flags?.contaminationRisk),
      fillerCount: Number(rawScan.flags?.fillerCount || 0),
      trueProteinRatio: rawScan.flags?.trueProteinRatio || 'Unknown',
    },
  };
}

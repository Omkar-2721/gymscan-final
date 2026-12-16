import {
  scanTextForBannedAndContamination,
  evaluateWadaCompliance,
  BANNED_LIST_DISCLAIMER,
} from '../data/bannedSubstances.js';
import { RAW_CATALOG_ITEMS } from '../data/supplementCatalog.js';
import { enforcePostScoringRules, getMlBaseUrl } from '../utils/mlService.js';
import { parseLabelAndMatch, extractMacrosFromOCR } from '../utils/ocrEngine.js';
import { getFreshIdToken } from '../lib/apiClient.js';
import { extractMetadataFromText, computeExtractionConfidence } from './extractor.js';
import { normalizeExtractedIngredients } from './normalizer.js';
import { suggestSmartSwaps } from './swaps.js';
import { normalizeNutritionSnapshot, normalizeResult } from './resultSchema.js';

async function getOptionalAuthHeader() {
  if (typeof window === 'undefined') return {};
  try {
    const tok = await getFreshIdToken(false);
    return tok ? { Authorization: `Bearer ${tok}` } : {};
  } catch {
    return {};
  }
}

export const STANDARD_DISCLAIMER =
  'Informational only, not medical advice. ' + BANNED_LIST_DISCLAIMER;

function toStatusBadge(item, bannedHits) {
  if (item.unrecognized) return 'UNRECOGNIZED';
  const nameLower = (item.canonicalName || item.raw || '').toLowerCase();
  if (
    item.baseStatus === 'banned_wada' ||
    bannedHits.some((b) => {
      const bName = (b?.name || b?.substance || '').toLowerCase();
      return bName && (nameLower.includes(bName) || bName.includes(nameLower));
    })
  ) {
    return 'BANNED';
  }
  if (item.baseStatus === 'harmful') return 'AVOID';
  if (item.baseStatus === 'neutral' || item.baseStatus === 'contamination_risk') return 'CAUTION';
  return 'SAFE';
}

function toLegacyStatus(badge) {
  if (badge === 'BANNED' || badge === 'AVOID') return 'danger';
  if (badge === 'CAUTION' || badge === 'UNRECOGNIZED') return 'warning';
  return 'safe';
}

function parseServingGrams(servingSizeStr, extracted) {
  if (extracted?.nutritionPerServing?.servingSizeG != null) {
    return Number(extracted.nutritionPerServing.servingSizeG);
  }
  const m = String(servingSizeStr || '').match(/(\d+(?:\.\d+)?)\s*(?:g|ml)\b/i);
  return m ? parseFloat(m[1]) : null;
}

/**
 * Deterministic Stage 4 Combination Rules (interaction & stacking alerts).
 */
export function evaluateCombinationRules(normalizedItems, extracted) {
  const alerts = [];
  const names = normalizedItems.map((i) => (i.canonicalName || i.raw || '').toLowerCase());
  const rawLower = (extracted?.rawText || '').toLowerCase();
  const hasAny = (re) => names.some((n) => re.test(n)) || re.test(rawLower);

  // Rule 1: Stacked stimulants / excess caffeine (>300mg)
  const stimulantMatches = [
    hasAny(/\bcaffeine\b/),
    hasAny(/\bsy[nm]ephrine|bitter orange/),
    hasAny(/\byohimbine|rauwolscine/),
    hasAny(/\bguarana/),
    hasAny(/\bgreen coffee/),
    hasAny(/\bhigenamine/),
    hasAny(/\bdmaa|dmha|octodrine/),
  ].filter(Boolean).length;

  const cafMg = typeof extracted?.caffeine_mg === 'number' ? extracted.caffeine_mg : null;
  if (stimulantMatches >= 2 || (cafMg != null && cafMg > 300)) {
    alerts.push({
      id: 'STACKED_STIMULANTS',
      severity: 'AVOID',
      title: 'High Stimulant Stacking Risk',
      detail:
        cafMg != null && cafMg > 300
          ? `Excessive caffeine dose (${cafMg}mg/serving) alongside stimulant co-factors increases heart rate and BP strain.`
          : `Multiple sympathomimetic stimulants detected (${stimulantMatches} stimulant sources combined).`,
      penalty: 14,
    });
  }

  // Rule 2: Polysorbate 80 + CMC / Carrageenan gut emulsifier stack
  if (
    hasAny(/polysorbate 80|e433/) &&
    (hasAny(/carboxymethylcellulose|cellulose gum|e466/) || hasAny(/carrageenan|e407/))
  ) {
    alerts.push({
      id: 'GUT_EMULSIFIER_PAIR',
      severity: 'AVOID',
      title: 'Stacked Synthetic Gut Emulsifiers',
      detail:
        'Polysorbate 80 combined with CMC/Carrageenan is linked to microbiome irritation in sensitive individuals.',
      penalty: 10,
    });
  }

  // Rule 3: Artificial sweeteners + glycemic filler (maltodextrin/dextrose/corn syrup)
  if (
    hasAny(/sucralose|acesulfame|aspartame|saccharin/) &&
    hasAny(/maltodextrin|dextrose|corn syrup|glucose syrup/)
  ) {
    alerts.push({
      id: 'HIDDEN_GLYCEMIC_MASK',
      severity: 'CAUTION',
      title: 'Sweetener + High-GI Filler Pairing',
      detail:
        'Uses non-caloric sweetener while pairing with high-glycemic maltodextrin/dextrose that spikes blood sugar.',
      penalty: 8,
    });
  }

  // Rule 4: Stacked diuretics / thermogenics
  const diureticMatches = [
    hasAny(/dandelion/),
    hasAny(/uva ursi/),
    hasAny(/capsicum|capsaicin/),
    hasAny(/yohimbine/),
    hasAny(/synephrine/),
  ].filter(Boolean).length;

  if (diureticMatches >= 2) {
    alerts.push({
      id: 'DIURETIC_FAT_BURNER_STACK',
      severity: 'CAUTION',
      title: 'Multi-Agent Thermogenic / Diuretic Stack',
      detail: 'Combining multiple diuretics and thermogenics raises dehydration and electrolyte risk during intense training.',
      penalty: 10,
    });
  }

  // Rule 5: Free-form cheap aminos / nitrogen fillers in protein powder (works on unseen products too)
  const hasWheyOrProtein = hasAny(/whey|casein|milk protein|protein blend|pea protein|soy protein|mass gainer/);
  const freeFormMatchers = [
    /\bglycine\b/,
    /\btaurine\b/,
    /\bl-alanine|\balanine\b/,
    /\bcreatine\b/,
    /\bglutamine peptides?\b|\bl-glutamine\b/,
    /\b(?:l-)?arginine\b/,
    /\b(?:l-)?proline\b|\b(?:l-)?serine\b/,
    /\bbeta[\s-]*alanine\b|\bbetaine\b|\btrimethylglycine\b/,
    /\bfree[\s-]*form\s+amino|\bnitrogen\s*(?:matrix|blend)|\bamino\s*(?:spiking|matrix)\b/,
  ];
  const freeFormCount = freeFormMatchers.filter((re) => hasAny(re)).length;
  const earlyTop4Filler = names
    .slice(0, 4)
    .some((n) =>
      /\b(?:glycine|taurine|l-alanine|alanine|glutamine peptides?|l-proline|l-serine|free[\s-]*form\s+amino)\b/.test(
        n
      )
    );

  if (hasWheyOrProtein && (freeFormCount >= 2 || earlyTop4Filler)) {
    alerts.push({
      id: 'AMINO_SPIKING_PATTERN',
      severity: 'AVOID',
      title: 'Amino-Spiking Pattern Detected',
      detail:
        'Protein formula lists inexpensive free-form nitrogenous amino fillers (e.g., Glycine, Taurine, Alanine, Glutamine Peptides, or Creatine) that inflate lab protein numbers.',
      penalty: 16,
    });
  }

  return alerts;
}

/**
 * Deterministic Stage 4 Marketing Claim Verification against label truth.
 */
export function verifyMarketingClaims(extracted, normalizedItems) {
  const checks = [];
  const claims = [...(extracted?.frontClaims || [])];
  const titleText = `${extracted?.productName || ''} ${claims.join(' ')}`.toLowerCase();
  const namesLower = normalizedItems.map((i) => (i.canonicalName || i.raw || '').toLowerCase());
  const sugarG = extracted?.sugar_g ?? extracted?.nutritionPerServing?.sugar_g ?? null;
  const proteinG = extracted?.protein_g ?? extracted?.nutritionPerServing?.protein_g ?? null;
  const servingG = parseServingGrams(extracted?.servingSize, extracted);

  if (/sugar\s*free|0g?\s*sugar|zero\s*sugar|no\s*added\s*sugar/i.test(titleText)) {
    const hasHiddenGlycemic = namesLower.some((n) => /maltodextrin|dextrose|corn syrup|fructose|sucrose/.test(n));
    if (hasHiddenGlycemic || (sugarG != null && sugarG > 0.5)) {
      checks.push({
        claim: 'Sugar Free / Zero Sugar',
        verdict: 'MISLEADING',
        explanation:
          sugarG != null && sugarG > 0.5
            ? `Label declares ${sugarG}g sugar per serving despite Sugar-Free front claim.`
            : 'Contains high-GI carbohydrate filler (Maltodextrin/Dextrose) that acts like sugar on blood glucose.',
        penalty: 8,
      });
    } else {
      checks.push({
        claim: 'Sugar Free / Zero Sugar',
        verdict: 'VERIFIED',
        explanation: 'No caloric sugars or glycemic carbohydrate fillers detected in ingredients.',
        penalty: 0,
      });
    }
  }

  if (/100%\s*(?:whey\s*)?(?:protein\s*)?isolate|pure\s*isolate/i.test(titleText)) {
    const hasConcentrateOrFiller = namesLower.some((n) =>
      /concentrate|skim milk|milk powder|soy protein/.test(n)
    );
    const isolateIdx = namesLower.findIndex((n) => /whey protein isolate|hydrolyzed whey/.test(n));
    if (hasConcentrateOrFiller || isolateIdx === -1) {
      checks.push({
        claim: '100% Whey Isolate',
        verdict: 'MISLEADING',
        explanation: hasConcentrateOrFiller
          ? 'Ingredients list Whey Concentrate or lower-grade dairy/soy proteins alongside Isolate.'
          : 'Whey Protein Isolate could not be verified as the sole protein source.',
        penalty: 10,
      });
    } else {
      checks.push({
        claim: '100% Whey Isolate',
        verdict: 'VERIFIED',
        explanation: 'Primary protein listed is Whey Protein Isolate with no Concentrate dilution.',
        penalty: 0,
      });
    }
  }

  if (/\d{2}g\s*(?:pure\s*)?protein/i.test(titleText) || proteinG != null) {
    const hasSpikers = namesLower.some((n) => /\bglycine\b|\btaurine\b|\balanine\b/.test(n));
    const pct = proteinG != null && servingG ? (proteinG / servingG) * 100 : null;
    if (hasSpikers) {
      checks.push({
        claim: proteinG != null ? `${proteinG}g Claimed Protein` : 'High-Protein Claim',
        verdict: 'MISLEADING',
        explanation: 'Free-form spiking amino acids (Glycine/Taurine) may inflate apparent crude protein.',
        penalty: 8,
      });
    } else if (pct != null && pct < 55 && /whey|isolate/i.test(extracted?.category || '')) {
      checks.push({
        claim: `${proteinG}g / ${servingG}g Scoop (${Math.round(pct)}%)`,
        verdict: 'SUSPICIOUS',
        explanation: `Protein density (${Math.round(pct)}%) is low for a whey product (<55% by weight).`,
        penalty: 6,
      });
    } else if (pct != null) {
      checks.push({
        claim: `${proteinG}g Protein (${Math.round(pct)}% density)`,
        verdict: 'VERIFIED',
        explanation: 'Protein density matches expected concentration for intact protein.',
        penalty: 0,
      });
    }
  }

  if ((extracted?.proprietaryBlends?.length || 0) > 0 || /clinically\s*dosed/i.test(titleText)) {
    const hidden = (extracted?.proprietaryBlends || []).some(
      (b) => !b.components || b.components.length > 1
    );
    if (hidden) {
      checks.push({
        claim: /clinically\s*dosed/i.test(titleText) ? 'Clinically Dosed' : 'Ingredient Transparency',
        verdict: 'UNVERIFIED',
        explanation: `Hidden proprietary blend (${extracted.proprietaryBlends.map((b) => b.name).join(', ')}) conceals individual ingredient dosages.`,
        penalty: 8,
      });
    }
  }

  return checks;
}

/**
 * Deterministic Stage 4 Personalization Checks.
 */
export function evaluateHealthProfile(healthProfile = {}, extracted, normalizedItems, bannedDetected) {
  const alerts = [];
  const namesLower = normalizedItems.map((i) => (i.canonicalName || i.raw || '').toLowerCase());
  const rawLower = (extracted?.rawText || '').toLowerCase();
  const allergensLower = (extracted?.allergens || []).map((a) => a.toLowerCase());
  const sugarG = extracted?.sugar_g ?? extracted?.nutritionPerServing?.sugar_g ?? null;

  let scoreCap = 100;
  let extraPenalty = 0;

  if (healthProfile.drug_tested_athlete && (bannedDetected.length > 0 || normalizedItems.some((i) => i.baseStatus === 'contamination_risk'))) {
    alerts.push({
      profileKey: 'drug_tested_athlete',
      severity: 'BANNED',
      title: 'WADA / Tested-Athlete Alert',
      detail: 'Contains high-risk or WADA-prohibited substances. Do NOT use if subject to competition drug testing.',
    });
    scoreCap = Math.min(scoreCap, 20);
  }

  const userAllergies = Array.isArray(healthProfile.allergies) ? healthProfile.allergies : [];
  for (const allergy of userAllergies) {
    const a = String(allergy).toLowerCase().trim();
    if (!a) continue;
    const hitInAllergens = allergensLower.some((al) => al.includes(a));
    const hitInIngredients =
      (a === 'milk' && namesLower.some((n) => /whey|casein|milk|lactose/.test(n))) ||
      (a === 'soy' && namesLower.some((n) => /soy|lecithin|e322/.test(n))) ||
      (a === 'gluten' && namesLower.some((n) => /wheat|gluten|barley|malt/.test(n))) ||
      namesLower.some((n) => n.includes(a)) ||
      rawLower.includes(a);

    if (hitInAllergens || hitInIngredients) {
      alerts.push({
        profileKey: `allergy:${a}`,
        severity: 'AVOID',
        title: `Personal Allergen Match: ${allergy}`,
        detail: `Declared allergen or matching derivative detected for your ${allergy} sensitivity.`,
      });
      extraPenalty += 15;
      scoreCap = Math.min(scoreCap, 35);
    }
  }

  if (healthProfile.vegan) {
    const animalDerived = namesLower.some((n) => /whey|casein|milk|collagen|gelatin|egg|albumin|beef|carmine/.test(n));
    if (animalDerived) {
      alerts.push({
        profileKey: 'vegan',
        severity: 'AVOID',
        title: 'Not Vegan Compatible',
        detail: 'Contains animal/dairy-derived ingredients (e.g., Whey, Casein, Gelatin, or Collagen).',
      });
      extraPenalty += 10;
    }
  }

  if (healthProfile.under_18) {
    const stim = namesLower.some((n) => /caffeine|synephrine|yohimbine|guarana|dmaa|dmha|green coffee/.test(n));
    if (stim || (extracted?.caffeine_mg || 0) > 0 || /pre-workout|fat burner|energy/i.test(extracted?.category || '')) {
      alerts.push({
        profileKey: 'under_18',
        severity: 'AVOID',
        title: 'Under-18 Restriction',
        detail: 'High-stimulant / thermogenic compounds are not recommended for users under 18.',
      });
      extraPenalty += 15;
      scoreCap = Math.min(scoreCap, 45);
    }
  }

  if (healthProfile.kidney_conscious) {
    const strain = namesLower.some((n) => /dandelion|uva ursi|yohimbine|titanium dioxide|phosphoric acid/.test(n));
    if (strain || (extracted?.protein_g || 0) >= 35) {
      alerts.push({
        profileKey: 'kidney_conscious',
        severity: 'CAUTION',
        title: 'Kidney-Conscious Advisory',
        detail: 'Concentrated protein/diuretic load detected — consult a clinician if monitoring renal filtration.',
      });
      extraPenalty += 6;
    }
  }

  if (healthProfile.diabetic) {
    const glycemic = namesLower.some((n) => /maltodextrin|dextrose|corn syrup|fructose|sucrose|sugar/.test(n));
    if (glycemic || (sugarG != null && sugarG > 2.5)) {
      alerts.push({
        profileKey: 'diabetic',
        severity: 'AVOID',
        title: 'Glycemic Impact Alert (Diabetic Profile)',
        detail:
          sugarG != null && sugarG > 2.5
            ? `${sugarG}g sugar + high-GI ingredients per serving may spike blood glucose.`
            : 'High-glycemic carbohydrate fillers (Maltodextrin/Dextrose) detected.',
      });
      extraPenalty += 12;
      scoreCap = Math.min(scoreCap, 42);
    }
  }

  return { alerts, extraPenalty, scoreCap };
}

function buildBlockedResult({
  extracted,
  normalized,
  decoratedItems = [],
  bannedScan = { bannedDetected: [], contaminationDetected: [] },
  combinationAlerts = [],
  claimChecks = [],
  profileEval = { alerts: [] },
  smartSwaps = { triggered: false, items: [] },
  overallConfidence = 0,
  isNonLabel = false,
  missingBackPanel = false,
  missingDataReasons = [],
  verdictOverride = null,
  reasonLabel = null,
  reasonDetail = null,
  extraRules = [],
}) {
  const verdictMsg =
    verdictOverride ||
    (isNonLabel
      ? "This doesn't look like a product label"
      : 'Not enough data');
  const whyList =
    missingDataReasons.length > 0
      ? missingDataReasons.map((m) => ({
          label: m.missing,
          impact: 0,
          detail: m.fix,
        }))
      : [
          {
            label:
              reasonLabel ||
              (isNonLabel ? 'Non-label image detected' : 'Insufficient readable data'),
            impact: 0,
            detail:
              reasonDetail ||
              (isNonLabel
                ? "This doesn't look like a product label."
                : 'Add a clear photo of the ingredients and nutrition panel to get a safety score.'),
          },
        ];

  const nut = normalizeNutritionSnapshot(extracted || {});
  const bannedList = bannedScan?.bannedDetected || [];
  const contamList = bannedScan?.contaminationDetected || [];
  const spikingRule = combinationAlerts.find((a) => a.id === 'AMINO_SPIKING_PATTERN');
  const avoidCount = decoratedItems.filter((i) => i.badge === 'AVOID').length;
  const cautionCount = decoratedItems.filter((i) => i.badge === 'CAUTION').length;
  const wadaStatus = evaluateWadaCompliance({
    ingredients: decoratedItems,
    proprietaryBlends: extracted?.proprietaryBlends || [],
    bannedDetected: bannedList,
    contaminationDetected: contamList,
    missingBackPanel: Boolean(missingBackPanel || extracted?.missingBackPanel),
    catalogMatchUsed: Boolean(extracted?.catalogMatchUsed),
    rawText: extracted?.rawText || '',
  });

  return normalizeResult({
    id: 'scan-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    source: extracted?.source || (extracted?.isDemoSample ? 'demo' : 'scan'),
    isDemoSample: Boolean(extracted?.isDemoSample || extracted?.source === 'demo'),
    priceINR: extracted?.priceINR ?? extracted?.price ?? null,
    name: extracted?.productName || 'Unknown product',
    nameSource: extracted?.nameSource || 'Unknown',
    brand: extracted?.brand || 'Unknown Brand',
    category: extracted?.category || 'Unknown',
    isProductLabel: !isNonLabel,
    photoType: extracted?.photoType || [],
    photoTypes: extracted?.photoTypes || [],
    missingParts: Array.isArray(extracted?.missingParts) ? extracted.missingParts : [],
    missingBackPanel: Boolean(missingBackPanel || extracted?.missingBackPanel),
    servingsPerContainer: extracted?.servingsPerContainer ?? null,
    nutritionRows: Array.isArray(extracted?.nutritionRows) ? extracted.nutritionRows : [],
    wasAnalyzed: false,
    scoreBlocked: true,
    purityScore: null,
    riskLevel: bannedList.length > 0 ? 'danger' : 'warning',
    verdict: verdictMsg,
    missingDataReasons,
    whyThisScore: whyList,
    ingredientsList: decoratedItems,
    combinationAlerts,
    claimChecks,
    personalizationAlerts: profileEval?.alerts || [],
    bannedSubstancesDetected: bannedList,
    contaminationRisksDetected: contamList,
    wadaStatus,
    smartSwaps,
    cleanAlternatives: smartSwaps?.items || [],
    saferAlternatives: smartSwaps?.items || [],
    claimedProtein: nut.display.protein,
    actualProtein: 'Unknown',
    sugar: nut.display.sugar,
    caffeine: nut.display.caffeine,
    calories: nut.display.calories,
    carbs: nut.display.carbs,
    fat: nut.display.fat,
    servingSize: nut.display.servingSize,
    nutritionPerServing: extracted?.nutritionPerServing || (nut.hasAnyNutrition ? nut.numeric : null),
    allergens: extracted?.allergens || [],
    warnings: extracted?.warnings || [],
    rawText: extracted?.rawText || '',
    ocrEngineUsed: extracted?.engineUsed || 'tesseract.js',
    ocrFallbackNotice: extracted?.fallbackReason || null,
    ocrFallbackCode: extracted?.fallbackErrorCode || null,
    catalogMatchUsed: Boolean(extracted?.catalogMatchUsed),
    catalogBanner: extracted?.catalogBanner || null,
    catalogReference: extracted?.catalogReference || null,
    mlPowered: false,
    mlFallback: true,
    ocrMeta: {
      ...(extracted?.ocrMeta || {}),
      confidence: overallConfidence,
      matchRate: normalized?.matchRatePct ?? 0,
    },
    scanDetails: {
      proprietaryBlends: extracted?.proprietaryBlends || [],
      corrections: normalized?.corrections || [],
      frontClaims: extracted?.frontClaims || [],
    },
    debugInfo: {
      rawExtractionJson: extracted,
      engineUsed: extracted?.engineUsed,
      modelUsed: extracted?.modelUsed || null,
      chosenModel: extracted?.chosenModel || extracted?.modelUsed || null,
      availableModels: extracted?.availableModels || [],
      extractionTimingMs: extracted?.timingMs ?? null,
      requestStats: extracted?.requestStats || null,
      fieldConfidence: extracted?.fieldConfidence,
      rulesTriggered: [
        isNonLabel ? 'NON_LABEL_IMAGE' : missingBackPanel ? 'MISSING_BACK_PANEL' : 'NOT_ENOUGH_DATA',
        ...extraRules,
      ],
    },
    flags: {
      aminoSpiking: Boolean(spikingRule),
      bannedSubstances: bannedList.length > 0,
      contaminationRisk: contamList.length > 0,
      fillerCount: avoidCount + cautionCount,
      trueProteinRatio: 'Unknown',
    },
    disclaimer: STANDARD_DISCLAIMER,
  });
}

function finalizeScoredResult({
  extracted,
  normalized,
  decoratedItems,
  bannedScan,
  combinationAlerts,
  claimChecks,
  profileEval,
  enforced,
  baseScore,
  rawWhyThisScore,
  rulesTriggered,
  bannedCount,
  avoidCount,
  cautionCount,
  contamCount,
  mlSpikingProb,
  mlUsed,
  hasFrontSupplementClues,
  recognizedCount,
  overallConfidence,
  proteinG,
  sugarG,
}) {
  if (enforced.scoreBlocked || enforced.score == null) {
    return buildBlockedResult({
      extracted,
      normalized,
      decoratedItems,
      overallConfidence,
      isNonLabel: extracted?.isProductLabel === false,
      missingBackPanel: Boolean(extracted?.missingBackPanel),
      verdictOverride: enforced.verdict,
      reasonLabel: 'Not enough data',
      extraRules: rulesTriggered,
    });
  }

  let finalScore = Math.max(0, Math.min(96, Math.round(enforced.score)));
  finalScore = Math.min(finalScore, profileEval.scoreCap);

  const riskLevel =
    bannedCount > 0 || mlSpikingProb >= 0.65 || finalScore < 50
      ? 'danger'
      : finalScore < 75 || cautionCount > 0 || avoidCount > 0
      ? 'warning'
      : 'safe';

  const verdict =
    bannedCount > 0
      ? 'BANNED / UNSAFE — Do not consume'
      : mlSpikingProb >= 0.65
      ? 'High Amino-Spiking Risk — Low Intact Protein Quality'
      : finalScore >= 80
      ? 'Verified Clean Formula'
      : finalScore >= 60
      ? 'Moderate Purity — Review Flagged Additives'
      : 'Low Purity Score — Safer Alternative Recommended';

  const smartSwaps = suggestSmartSwaps({
    category: extracted?.category || '',
    purityScore: finalScore,
    hasBanned: bannedCount > 0,
    hasSpiking: mlSpikingProb >= 0.65,
    excludeName: extracted?.productName || '',
  });

  const nut = normalizeNutritionSnapshot(extracted || {});
  const wadaStatus = evaluateWadaCompliance({
    ingredients: decoratedItems,
    proprietaryBlends: extracted?.proprietaryBlends || [],
    bannedDetected: bannedScan.bannedDetected,
    contaminationDetected: bannedScan.contaminationDetected,
    missingBackPanel: false,
    catalogMatchUsed: Boolean(extracted?.catalogMatchUsed),
    rawText: extracted?.rawText || '',
  });
  return normalizeResult({
    id: 'scan-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    source: extracted?.source || (extracted?.isDemoSample ? 'demo' : 'scan'),
    isDemoSample: Boolean(extracted?.isDemoSample || extracted?.source === 'demo'),
    priceINR: extracted?.priceINR ?? extracted?.price ?? null,
    name: extracted?.productName || 'Unknown product',
    nameSource: extracted?.nameSource || 'Unknown',
    brand: extracted?.brand || 'Unknown Brand',
    category: extracted?.category || 'Supplement',
    isProductLabel: true,
    photoType: extracted?.photoType || [],
    photoTypes: extracted?.photoTypes || [],
    missingParts: Array.isArray(extracted?.missingParts) ? extracted.missingParts : [],
    missingBackPanel: false,
    servingsPerContainer: extracted?.servingsPerContainer ?? null,
    nutritionRows: Array.isArray(extracted?.nutritionRows) ? extracted.nutritionRows : [],
    wasAnalyzed: true,
    purityScore: finalScore,
    scoreBlocked: false,
    riskLevel,
    verdict,
    whyThisScore: enforced.whyThisScore || rawWhyThisScore,
    ingredientsList: decoratedItems,
    combinationAlerts,
    claimChecks,
    personalizationAlerts: profileEval.alerts,
    bannedSubstancesDetected: bannedScan.bannedDetected,
    contaminationRisksDetected: bannedScan.contaminationDetected,
    wadaStatus,
    smartSwaps,
    cleanAlternatives: smartSwaps.items,
    saferAlternatives: smartSwaps.items,
    claimedProtein: nut.display.protein,
    actualProtein:
      proteinG != null
        ? mlSpikingProb >= 0.65
          ? `~${Math.round(proteinG * 0.62)}g est. intact`
          : `${nut.display.protein} verified`
        : 'Unknown',
    sugar: nut.display.sugar,
    caffeine: nut.display.caffeine,
    calories: nut.display.calories,
    carbs: nut.display.carbs,
    fat: nut.display.fat,
    servingSize: nut.display.servingSize,
    nutritionPerServing: extracted?.nutritionPerServing || (nut.hasAnyNutrition ? nut.numeric : null),
    allergens: extracted?.allergens || [],
    warnings: extracted?.warnings || [],
    rawText: extracted?.rawText || '',
    ocrEngineUsed: extracted?.engineUsed || 'tesseract.js',
    ocrFallbackNotice: extracted?.fallbackReason || null,
    ocrFallbackCode: extracted?.fallbackErrorCode || null,
    catalogMatchUsed: Boolean(extracted?.catalogMatchUsed),
    catalogBanner: extracted?.catalogBanner || null,
    catalogReference: extracted?.catalogReference || null,
    mlPowered: mlUsed,
    mlFallback: !mlUsed,
    ocrMeta: {
      ...(extracted?.ocrMeta || {}),
      confidence: overallConfidence,
      matchRate: normalized?.matchRatePct ?? 0,
    },
    scanDetails: {
      proprietaryBlends: extracted?.proprietaryBlends || [],
      corrections: normalized?.corrections || [],
      frontClaims: extracted?.frontClaims || [],
    },
    debugInfo: {
      rawExtractionJson: extracted,
      engineUsed: extracted?.engineUsed,
      modelUsed: extracted?.modelUsed || null,
      chosenModel: extracted?.chosenModel || extracted?.modelUsed || null,
      availableModels: extracted?.availableModels || [],
      extractionTimingMs: extracted?.timingMs ?? null,
      requestStats: extracted?.requestStats || null,
      fieldConfidence: extracted?.fieldConfidence,
      rulesTriggered,
    },
    flags: {
      aminoSpiking: mlSpikingProb >= 0.65,
      bannedSubstances: bannedCount > 0,
      contaminationRisk: contamCount > 0,
      fillerCount: avoidCount + cautionCount,
      trueProteinRatio: finalScore >= 75 ? '85-95%' : finalScore >= 50 ? '60-74%' : '35-55%',
    },
    disclaimer: STANDARD_DISCLAIMER,
  });
}

/**
 * Computes deterministic synchronous scoring state (single source of truth for offline Scanner, Compare & GymGuard).
 */
export function evaluateDeterministicBaseline({
  extracted,
  normalized,
  healthProfile = {},
} = {}) {
  const items = normalized?.items || [];
  const rawTokens = items.map((i) => i.raw);
  const fullTextBlob = `${extracted?.rawText || ''} ${rawTokens.join(', ')}`;
  const bannedScan = scanTextForBannedAndContamination(fullTextBlob, rawTokens);

  const recognizedCount = normalized?.recognizedCount || 0;
  const totalCount = normalized?.totalCount || 0;
  const unrecognizedCount = normalized?.unrecognizedCount || 0;
  const unrecognizedRatio = normalized?.unrecognizedRatio ?? 1;

  const nutEval = normalizeNutritionSnapshot(extracted || {});
  const sugarG = nutEval.numeric.sugar_g;
  const proteinG = nutEval.numeric.protein_g;
  const servingG = nutEval.numeric.servingSizeG ?? parseServingGrams(extracted?.servingSize, extracted);
  const calories = nutEval.numeric.calories;
  const carbsG = nutEval.numeric.carbs_g;
  const fatG = nutEval.numeric.fat_g;
  const caffeineMg = nutEval.numeric.caffeine_mg;

  const allNutritionUnknown = !nutEval.hasAnyNutrition;

  // Honest extraction confidence from ingredient match rate + nutrition presence (not raw OCR confidence)
  const overallConfidence = computeExtractionConfidence({
    recognizedCount,
    totalCount,
    protein_g: proteinG,
    sugar_g: sugarG,
    servingSize: servingG,
    calories,
    carbs_g: carbsG,
    fat_g: fatG,
    caffeine_mg: caffeineMg,
  });
  const ocrMatchConfFrac = Math.max(0, Math.min(1, overallConfidence / 100));

  const isNonLabel = extracted?.isProductLabel === false;
  const trustedCatalog = Boolean(extracted?.trustedCatalogEntry);
  const missingBackPanel = Boolean(
    extracted?.missingBackPanel ||
      (!isNonLabel &&
        !trustedCatalog &&
        recognizedCount === 0 &&
        allNutritionUnknown &&
        (extracted?.photoTypes?.includes('front') ||
          extracted?.catalogMatchUsed ||
          extracted?.productName ||
          extracted?.brand))
  );

  const isPureSingleActive =
    totalCount >= 1 &&
    totalCount <= 2 &&
    recognizedCount === totalCount &&
    unrecognizedRatio === 0 &&
    !allNutritionUnknown &&
    items.some((it) =>
      /creatine|glutamine|citrulline|beta.?alanine|carnitine|taurine|arginine|whey\s+protein\s+isolate|whey\s+protein\s+concentrate|pea\s+protein|casein|collagen|electrolyte|oat|oatmeal|beta[\s-]*glucan|fish\s*oil|omega|eicosapentaenoic|docosahexaenoic|vitamin|zinc|magnesium|shilajit|ashwagandha|tribulus|glucosamine|biotin|melatonin|bcaa|branched\s*chain|essential\s*amino|leucine|isoleucine|valine|\bcla\b|\bhmb\b/i.test(
        it.canonicalName || it.displayName || ''
      )
    );
  const enoughIngredientsRead = recognizedCount >= 3 || isPureSingleActive;

  const missingDataReasons = [];
  if (isNonLabel) {
    missingDataReasons.push({
      code: 'non_label',
      missing: 'No supplement label was detected in this photo',
      fix: 'Upload a clear photo of the product label or ingredients list.',
    });
  } else if (!trustedCatalog) {
    if (missingBackPanel) {
      missingDataReasons.push({
        code: 'missing_back_panel',
        missing: 'Ingredients list and Nutrition / Supplement Facts panel are missing (front of pack only)',
        fix: 'Add a clear photo of the back Ingredients and Supplement Facts panel to calculate a safety score.',
      });
    } else {
      if (!enoughIngredientsRead) {
        missingDataReasons.push({
          code: 'few_ingredients',
          missing: `Too few real ingredients were read (${recognizedCount} matched; minimum 3 required)`,
          fix: 'Capture the full Ingredients paragraph straight-on in even light without glare.',
        });
      }
      if (totalCount > 0 && unrecognizedRatio > 0.40) {
        missingDataReasons.push({
          code: 'high_unrecognized',
          missing: `${Math.round(unrecognizedRatio * 100)}% of extracted ingredients were unrecognized (limit 40%)`,
          fix: 'Retake or crop closely around the Ingredients text without marketing graphics.',
        });
      }
      if (allNutritionUnknown) {
        missingDataReasons.push({
          code: 'missing_nutrition',
          missing: 'All nutrition fields (serving size, protein, calories, sugar) are Unknown',
          fix: 'Add a photo of the Nutrition / Supplement Facts table.',
        });
      }
    }
  }

  const isInsufficient =
    isNonLabel ||
    (!trustedCatalog &&
      bannedScan.bannedDetected.length === 0 &&
      (missingBackPanel ||
        totalCount === 0 ||
        !enoughIngredientsRead ||
        unrecognizedRatio > 0.40 ||
        allNutritionUnknown));

  const decoratedItems = items.map((it) => {
    const badge = toStatusBadge(it, bannedScan.bannedDetected);
    return {
      ...it,
      name: it.displayName || it.canonicalName || it.raw,
      badge,
      status: toLegacyStatus(badge),
      mlClass: it.unrecognized ? 'unrecognized' : it.baseStatus,
    };
  });

  // Always run deterministic safety rules on whatever data WAS read (even when scoreBlocked is true)
  const hasAnyIngsOrClaims = decoratedItems.length > 0 || (extracted?.frontClaims?.length || 0) > 0;
  const combinationAlerts = hasAnyIngsOrClaims ? evaluateCombinationRules(decoratedItems, extracted) : [];
  const claimChecks = hasAnyIngsOrClaims ? verifyMarketingClaims(extracted, decoratedItems) : [];
  const profileEval = hasAnyIngsOrClaims
    ? evaluateHealthProfile(healthProfile, extracted, decoratedItems, bannedScan.bannedDetected)
    : { alerts: [], scoreCap: 100 };

  if (isInsufficient) {
    const partialSwaps =
      bannedScan.bannedDetected.length > 0 || combinationAlerts.some((a) => a.id === 'AMINO_SPIKING_PATTERN')
        ? suggestSmartSwaps({
            category: extracted?.category || '',
            purityScore: 30,
            hasBanned: bannedScan.bannedDetected.length > 0,
            hasSpiking: combinationAlerts.some((a) => a.id === 'AMINO_SPIKING_PATTERN'),
            excludeName: extracted?.productName || '',
          })
        : { triggered: false, items: [] };

    return {
      blocked: true,
      result: buildBlockedResult({
        extracted,
        normalized,
        decoratedItems,
        bannedScan,
        combinationAlerts,
        claimChecks,
        profileEval,
        smartSwaps: partialSwaps,
        overallConfidence,
        isNonLabel,
        missingBackPanel,
        missingDataReasons,
      }),
    };
  }

  const bannedCount = Math.max(
    bannedScan.bannedDetected.length,
    decoratedItems.filter((i) => i.badge === 'BANNED').length
  );
  const avoidCount = decoratedItems.filter((i) => i.badge === 'AVOID').length;
  const cautionCount = decoratedItems.filter((i) => i.badge === 'CAUTION').length;
  const wadaStatus = evaluateWadaCompliance({
    ingredients: decoratedItems,
    proprietaryBlends: extracted?.proprietaryBlends || [],
    bannedDetected: bannedScan.bannedDetected,
    contaminationDetected: bannedScan.contaminationDetected,
    missingBackPanel: Boolean(missingBackPanel || extracted?.missingBackPanel),
    catalogMatchUsed: Boolean(extracted?.catalogMatchUsed),
    rawText: extracted?.rawText || '',
  });
  const contamCount = bannedScan.contaminationDetected.length;
  const sweetenerCount = decoratedItems.filter((i) =>
    /sucralose|acesulfame|aspartame|saccharin|neotame|maltitol|sorbitol/i.test(i.name)
  ).length;
  const colorCount = decoratedItems.filter((i) =>
    /red 40|allura red|yellow 5|tartrazine|yellow 6|sunset yellow|blue 1|titanium dioxide/i.test(i.name)
  ).length;
  const hasPropBlend = (extracted?.proprietaryBlends?.length || 0) > 0;
  const spikingRule = combinationAlerts.find((a) => a.id === 'AMINO_SPIKING_PATTERN');

  let baseScore = 92;
  const whyThisScore = [];
  const rulesTriggered = [];

  if (bannedCount > 0) {
    whyThisScore.push({
      label: `WADA / Banned substance detected (${bannedCount})`,
      impact: -75,
      detail: bannedScan.bannedDetected.map((b) => b?.name || b?.substance || '').filter(Boolean).join(', '),
    });
    rulesTriggered.push('CAP_BANNED_20');
  }
  if (avoidCount > 0) {
    const p = Math.min(28, avoidCount * 7);
    baseScore -= p;
    whyThisScore.push({ label: `${avoidCount} Avoid-tier filler / additive(s)`, impact: -p });
    rulesTriggered.push('AVOID_INGREDIENTS');
  }
  if (cautionCount > 0) {
    const p = Math.min(14, cautionCount * 3);
    baseScore -= p;
    whyThisScore.push({ label: `${cautionCount} Caution ingredient(s)`, impact: -p });
  }
  if (contamCount > 0) {
    const p = Math.min(18, contamCount * 9);
    baseScore -= p;
    whyThisScore.push({ label: `Contamination risk compound(s) (${contamCount})`, impact: -p });
    rulesTriggered.push('CONTAMINATION_RISK');
  }
  if (unrecognizedCount > 0) {
    const p = Math.min(22, Math.round(unrecognizedRatio * 22 + unrecognizedCount * 1.5));
    baseScore -= p;
    whyThisScore.push({
      label: `${unrecognizedCount} Unrecognized ingredient(s) treated as uncertainty risk`,
      impact: -p,
    });
    rulesTriggered.push('UNRECOGNIZED_PENALTY');
  }

  if (sugarG != null && sugarG > 3) {
    const p = Math.min(18, Math.round((sugarG - 2) * 1.2));
    baseScore -= p;
    whyThisScore.push({ label: `Added/High sugar (${sugarG}g/serving)`, impact: -p });
    rulesTriggered.push('HIGH_SUGAR');
  }
  if (sugarG == null && proteinG == null) {
    baseScore -= 6;
    whyThisScore.push({ label: 'Missing protein/sugar macros ("Unknown" risk deduction)', impact: -6 });
    rulesTriggered.push('MISSING_MACROS');
  }

  for (const combo of combinationAlerts) {
    baseScore -= combo.penalty;
    whyThisScore.push({ label: combo.title, impact: -combo.penalty, detail: combo.detail });
    rulesTriggered.push(combo.id);
  }

  for (const chk of claimChecks) {
    if (chk.penalty > 0) {
      baseScore -= chk.penalty;
      whyThisScore.push({ label: `Claim mismatch: ${chk.claim}`, impact: -chk.penalty, detail: chk.explanation });
      rulesTriggered.push(`CLAIM_${chk.verdict}`);
    }
  }

  if (profileEval.extraPenalty > 0) {
    baseScore -= profileEval.extraPenalty;
    whyThisScore.push({ label: 'Personal health profile conflict(s)', impact: -profileEval.extraPenalty });
    rulesTriggered.push('PERSONAL_PROFILE_CONFLICT');
  }

  const baseSpikingProb = spikingRule ? 0.78 : 0.08;

  const enforcedSync = enforcePostScoringRules(baseScore, {
    bannedCount,
    spikingProb: baseSpikingProb,
    hasPropBlend,
    unrecognizedRatio,
    ocrMatchConfidence: ocrMatchConfFrac,
    recognizedCount,
    enoughIngredientsRead,
    allNutritionUnknown,
    isNonLabel: false,
    trustedCatalogBaseline: trustedCatalog,
    baseWhy: whyThisScore,
  });

  const syncResult = finalizeScoredResult({
    extracted,
    normalized,
    decoratedItems,
    bannedScan,
    combinationAlerts,
    claimChecks,
    profileEval,
    enforced: enforcedSync,
    baseScore,
    rawWhyThisScore: whyThisScore,
    rulesTriggered,
    bannedCount,
    avoidCount,
    cautionCount,
    contamCount,
    mlSpikingProb: baseSpikingProb,
    mlUsed: false,
    hasFrontSupplementClues: false,
    recognizedCount,
    overallConfidence,
    proteinG,
    sugarG,
  });

  return {
    blocked: false,
    result: syncResult,
    ctx: {
      rawBaseScore: baseScore,
      whyThisScore,
      rulesTriggered,
      decoratedItems,
      bannedScan,
      combinationAlerts,
      claimChecks,
      profileEval,
      bannedCount,
      avoidCount,
      cautionCount,
      contamCount,
      sweetenerCount,
      colorCount,
      hasPropBlend,
      baseSpikingProb,
      hasFrontSupplementClues: false,
      recognizedCount,
      overallConfidence,
      ocrMatchConfFrac,
      effectiveRecognizedForGate: recognizedCount,
      effectiveUnrecRatio: unrecognizedRatio,
      enoughIngredientsRead,
      allNutritionUnknown,
      trustedCatalog,
      rawTokens,
      fullTextBlob,
      proteinG,
      sugarG,
      servingG,
    },
  };
}

/**
 * STAGE 4 FULL DETERMINISTIC ANALYSIS (+ optional Python FastAPI ML enrichment).
 */
export async function analyzeNormalizedProduct({
  extracted,
  normalized,
  healthProfile = {},
  useMLService = true,
} = {}) {
  const baseline = evaluateDeterministicBaseline({ extracted, normalized, healthProfile });
  if (baseline.blocked || !baseline.ctx) {
    return baseline.result;
  }

  const c = baseline.ctx;
  let mlUsed = false;
  let mlSpikingProb = c.baseSpikingProb;
  let enrichedBase = c.rawBaseScore;

  if (useMLService && typeof fetch === 'function') {
    try {
      const mlBase = getMlBaseUrl();
      const authHdr = await getOptionalAuthHeader();
      const [spRes, scRes] = await Promise.all([
        fetch(`${mlBase}/spiking`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHdr },
          body: JSON.stringify({
            ingredients: c.rawTokens,
            raw_text: c.fullTextBlob,
            claimed_protein_g: c.proteinG ?? 0,
            serving_size_g: c.servingG ?? 32,
            category: extracted?.category || '',
          }),
          signal: AbortSignal.timeout(8000),
        }),
        fetch(`${mlBase}/score`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHdr },
          body: JSON.stringify({
            harmful_count: c.avoidCount + c.contamCount,
            banned_count: c.bannedCount,
            artificial_sweetener_count: c.sweetenerCount,
            artificial_color_count: c.colorCount,
            sugar_g: c.sugarG ?? 0,
            protein_per_serving_g: c.proteinG ?? 0,
            serving_size_g: c.servingG ?? 30,
            protein_percent: c.proteinG != null && c.servingG ? (c.proteinG / c.servingG) * 100 : 0,
            spiking_risk_probability: mlSpikingProb,
            blend_transparency: c.hasPropBlend
              ? (extracted?.proprietaryBlends || []).some((b) => b?.totalAmount)
                ? 0.45
                : 0.15
              : 1.0,
            unrecognized_ratio: normalized?.unrecognizedRatio ?? 0,
            ocr_match_confidence: c.ocrMatchConfFrac,
            recognized_count: c.recognizedCount,
            is_non_label: false,
          }),
          signal: AbortSignal.timeout(8000),
        }),
      ]);
      if (spRes.ok && scRes.ok) {
        const spData = await spRes.json();
        const scData = await scRes.json();
        mlSpikingProb = Math.max(mlSpikingProb, Number(spData.probability || 0));
        if (typeof scData.score === 'number') {
          enrichedBase = Math.round(c.rawBaseScore * 0.6 + scData.score * 0.4);
          mlUsed = true;
          c.rulesTriggered.push('ML_ENSEMBLE');
        }
      }
    } catch (_) {
      // Offline / deterministic baseline already holds cleanly
    }
  }

  if (!mlUsed) {
    return baseline.result;
  }

  const enforced = enforcePostScoringRules(enrichedBase, {
    bannedCount: c.bannedCount,
    spikingProb: mlSpikingProb,
    hasPropBlend: c.hasPropBlend,
    unrecognizedRatio: c.effectiveUnrecRatio,
    ocrMatchConfidence: c.ocrMatchConfFrac,
    recognizedCount: c.effectiveRecognizedForGate,
    enoughIngredientsRead: c.enoughIngredientsRead,
    allNutritionUnknown: c.allNutritionUnknown,
    isNonLabel: false,
    trustedCatalogBaseline: c.trustedCatalog,
    baseWhy: c.whyThisScore,
  });

  return finalizeScoredResult({
    extracted,
    normalized,
    decoratedItems: c.decoratedItems,
    bannedScan: c.bannedScan,
    combinationAlerts: c.combinationAlerts,
    claimChecks: c.claimChecks,
    profileEval: c.profileEval,
    enforced,
    baseScore: enrichedBase,
    rawWhyThisScore: c.whyThisScore,
    rulesTriggered: c.rulesTriggered,
    bannedCount: c.bannedCount,
    avoidCount: c.avoidCount,
    cautionCount: c.cautionCount,
    contamCount: c.contamCount,
    mlSpikingProb,
    mlUsed: true,
    hasFrontSupplementClues: c.hasFrontSupplementClues,
    recognizedCount: c.recognizedCount,
    overallConfidence: c.overallConfidence,
    proteinG: c.proteinG,
    sugarG: c.sugarG,
  });
}

function buildInputFromRawText(
  rawText,
  preferredName = null,
  preferredBrand = null,
  macroOverrides = null,
  ocrQualityMeta = null,
  { trustedCatalogEntry = false } = {}
) {
  const cleanText = String(rawText || '').trim();
  const parsed = parseLabelAndMatch(cleanText);
  const ocrMacros = extractMacrosFromOCR(cleanText);
  const meta = extractMetadataFromText(cleanText, preferredName);

  const proteinG =
    macroOverrides?.proteinG !== undefined ? macroOverrides.proteinG : ocrMacros.proteinG;
  const sugarG =
    macroOverrides?.sugarG !== undefined ? macroOverrides.sugarG : ocrMacros.sugarG;
  const calories =
    macroOverrides?.calories !== undefined ? macroOverrides.calories : ocrMacros.calories;
  const carbsG =
    macroOverrides?.carbsG !== undefined ? macroOverrides.carbsG : ocrMacros.carbsG;
  const fatG =
    macroOverrides?.fatG !== undefined ? macroOverrides.fatG : ocrMacros.fatG;
  const servingG =
    macroOverrides?.servingSizeG !== undefined
      ? macroOverrides.servingSizeG
      : ocrMacros.servingSizeG;

  const conf = computeExtractionConfidence({
    recognizedCount: parsed.recognizedCount,
    totalCount: parsed.totalCount,
    protein_g: proteinG,
    sugar_g: sugarG,
    servingSize: servingG,
    calories,
    carbs_g: carbsG,
    fat_g: fatG,
    caffeine_mg: meta.caffeine_mg,
  });

  const extracted = {
    isProductLabel: true,
    trustedCatalogEntry,
    productName: meta.productName || preferredName || 'Unknown product',
    nameSource: preferredName ? 'Typed' : meta.nameSource,
    brand: preferredBrand || meta.brand || null,
    category: macroOverrides?.category || meta.category || 'Supplement',
    frontClaims: meta.frontClaims || [],
    ingredients: parsed.ingredients.map((i) => i.raw),
    proprietaryBlends: parsed.proprietaryBlends || [],
    nutritionPerServing: {
      calories,
      protein_g: proteinG,
      carbs_g: carbsG,
      sugar_g: sugarG,
      fat_g: fatG,
      servingSizeG: servingG,
    },
    servingSize: servingG != null ? `${servingG}g` : null,
    protein_g: proteinG,
    sugar_g: sugarG,
    caffeine_mg: meta.caffeine_mg,
    allergens: meta.allergens,
    warnings: meta.warnings,
    rawText: cleanText,
    fieldConfidence: { overall: conf },
    engineUsed: ocrQualityMeta ? 'tesseract.js' : 'deterministic-engine',
    ocrMeta: { confidence: conf },
  };

  const normalized = normalizeExtractedIngredients(
    extracted.ingredients,
    extracted.proprietaryBlends
  );

  return { extracted, normalized };
}

/**
 * Synchronous single-engine analysis from raw label text (used by catalog, Compare, GymGuard & offline tests).
 */
export function analyzeSupplementIngredients(
  rawText,
  preferredName = null,
  preferredBrand = null,
  _fallbackSlot = 'A',
  macroOverrides = null,
  ocrQualityMeta = null,
  healthProfile = {}
) {
  const { extracted, normalized } = buildInputFromRawText(
    rawText,
    preferredName,
    preferredBrand,
    macroOverrides,
    ocrQualityMeta
  );
  return evaluateDeterministicBaseline({ extracted, normalized, healthProfile }).result;
}

/**
 * Async single-engine analysis with Python ML enrichment (used by Scanner & scoring parity suite).
 */
export async function analyzeTextWithMLFallback(
  rawText,
  preferredName = null,
  preferredBrand = null,
  _fallbackSlot = 'A',
  macroOverrides = null,
  ocrQualityMeta = null,
  healthProfile = {}
) {
  const { extracted, normalized } = buildInputFromRawText(
    rawText,
    preferredName,
    preferredBrand,
    macroOverrides,
    ocrQualityMeta
  );
  return analyzeNormalizedProduct({
    extracted,
    normalized,
    healthProfile,
    useMLService: true,
  });
}

let cachedScoredCatalog = null;

export function scoreCatalogItem(item) {
  if (!item) return null;
  const { extracted, normalized } = buildInputFromRawText(
    item.ingredientsText,
    item.name,
    item.brand,
    {
      category: item.category,
      proteinG: item.proteinG,
      servingSizeG: item.servingSizeG,
      sugarG: item.sugarG,
      calories: item.calories,
      carbsG: item.carbsG,
      fatG: item.fatG,
    },
    null,
    { trustedCatalogEntry: true }
  );
  const analyzed = evaluateDeterministicBaseline({ extracted, normalized }).result;
  return {
    ...analyzed,
    id: item.id,
    priceINR: item.priceINR,
    whyBetter: item.whyBetter || analyzed.verdict,
    ingredientsText: item.ingredientsText,
  };
}

export function findScoredCatalogProductById(id) {
  if (!id) return null;
  if (cachedScoredCatalog) {
    return cachedScoredCatalog.find((s) => s.id === id) || null;
  }
  const raw = RAW_CATALOG_ITEMS.find((p) => p.id === id);
  return raw ? scoreCatalogItem(raw) : null;
}

export function getInitialScoredCatalogSample(count = 2) {
  if (cachedScoredCatalog) return cachedScoredCatalog.slice(0, count);
  return RAW_CATALOG_ITEMS.slice(0, count).map(scoreCatalogItem);
}

/**
 * Scores every product in src/data/supplementCatalog.js using the exact same single engine
 * as Scanner, Compare, and GymGuard so numbers are 100% identical across the entire app.
 */
export function getScoredSupplementCatalog() {
  if (cachedScoredCatalog) return cachedScoredCatalog;
  cachedScoredCatalog = RAW_CATALOG_ITEMS.map(scoreCatalogItem);
  return cachedScoredCatalog;
}

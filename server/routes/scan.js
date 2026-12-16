import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { getFirebaseAdmin } from '../firebaseAdmin.js';
import {
  requireAuth,
  createRateLimiter,
  isDevSkipAuthEnabled,
} from '../middleware/requireAuth.js';

// Tolerant numeric parser for Gemini outputs that occasionally attach units ("24 g", "120 kcal")
function parseNumericUnit(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const s = String(val).trim();
  if (!s || /^unknown$/i.test(s) || /^n\/a$/i.test(s)) return null;
  const m = s.replace(/,/g, '.').match(/(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

const flexNullableNumber = z.preprocess(parseNumericUnit, z.number().nullable().optional());

// Strict Zod schema validating Gemini extracted JSON (LLM reads text ONLY, never judges safety)
const NutritionSnapshotSchema = z
  .object({
    calories: flexNullableNumber,
    protein_g: flexNullableNumber,
    carbs_g: flexNullableNumber,
    sugar_g: flexNullableNumber,
    fat_g: flexNullableNumber,
  })
  .nullable()
  .optional();

const nullSafeStrArray = z
  .array(z.string())
  .nullable()
  .optional()
  .transform((v) => (Array.isArray(v) ? v : []));

const PhotoTypeEnum = z.enum([
  'front',
  'ingredients',
  'nutrition',
  'ingredients_panel',
  'nutrition_table',
  'other',
]);

function toCanonicalPhotoType(t) {
  if (t === 'ingredients') return 'ingredients_panel';
  if (t === 'nutrition') return 'nutrition_table';
  return t || 'other';
}

function toShortPhotoType(t) {
  if (t === 'ingredients_panel') return 'ingredients';
  if (t === 'nutrition_table') return 'nutrition';
  return t || 'other';
}

const flexStringOrNumber = z
  .union([z.string(), z.number()])
  .nullable()
  .optional()
  .transform((v) => {
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    return s || null;
  });

const NutritionRowSchema = z.object({
  nutrient: z.string().optional().default('Nutrient'),
  amount: flexNullableNumber.default(null),
  unit: z.string().nullable().optional().default(null),
  basis: z
    .string()
    .nullable()
    .optional()
    .transform((v) => {
      const s = String(v || '').toLowerCase().trim();
      if (s.includes('100')) return 'per_100g';
      if (s === 'unknown' || s === 'n/a') return 'unknown';
      return 'per_serving';
    }),
});

export const ExtractedLabelSchema = z
  .object({
    isProductLabel: z.boolean().nullable().optional().transform((v) => v ?? true),
    isGymSupplement: z.boolean().nullable().optional().transform((v) => v ?? true),
    nonGymReason: z.string().nullable().optional().default(null),
    photoType: z
      .union([z.array(PhotoTypeEnum), PhotoTypeEnum])
      .nullable()
      .optional(),
    photoTypes: z
      .array(PhotoTypeEnum)
      .nullable()
      .optional(),
    missingParts: nullSafeStrArray,
    productName: z.string().nullable().default(null),
    brand: z.string().nullable().default(null),
    flavor: z.string().nullable().default(null),
    size: z.string().nullable().default(null),
    category: z.string().nullable().default(null),
    frontClaims: nullSafeStrArray,
    ingredients: nullSafeStrArray,
    proprietaryBlends: z
      .array(
        z.object({
          name: z.string().optional().default('Proprietary Blend'),
          totalAmount: flexStringOrNumber,
          components: nullSafeStrArray,
        })
      )
      .nullable()
      .optional()
      .transform((v) => (Array.isArray(v) ? v : [])),
    nutritionPer100g: NutritionSnapshotSchema.default(null),
    nutritionPerServing: NutritionSnapshotSchema.default(null),
    nutritionRows: z
      .array(NutritionRowSchema)
      .nullable()
      .optional()
      .transform((v) => (Array.isArray(v) ? v : [])),
    servingSize: flexStringOrNumber,
    servingsPerContainer: flexNullableNumber.default(null),
    calories_kcal: flexNullableNumber.default(null),
    protein_g: flexNullableNumber.default(null),
    carbs_g: flexNullableNumber.default(null),
    sugar_g: flexNullableNumber.default(null),
    fat_g: flexNullableNumber.default(null),
    caffeine_mg: flexNullableNumber.default(null),
    allergens: nullSafeStrArray,
    warnings: nullSafeStrArray,
    rawText: z.string().nullable().optional().default(null),
    fieldConfidence: z
      .record(z.string(), z.any())
      .nullable()
      .optional()
      .transform((v) => {
        if (!v || typeof v !== 'object') return {};
        const out = {};
        for (const [k, val] of Object.entries(v)) {
          const n = parseNumericUnit(val);
          if (n !== null) out[k] = n;
        }
        return out;
      }),
  })
  .transform((obj) => {
    const rawList = Array.isArray(obj.photoType)
      ? obj.photoType
      : typeof obj.photoType === 'string'
      ? [obj.photoType]
      : Array.isArray(obj.photoTypes)
      ? obj.photoTypes
      : [];
    const normalizedPhotoType = rawList.map(toShortPhotoType);
    const canonicalPhotoTypes = rawList.map(toCanonicalPhotoType);
    const derivedNut = {
      ...(obj.nutritionPerServing || {}),
      ...(obj.calories_kcal != null ? { calories: obj.calories_kcal } : {}),
      ...(obj.protein_g != null ? { protein_g: obj.protein_g } : {}),
      ...(obj.carbs_g != null ? { carbs_g: obj.carbs_g } : {}),
      ...(obj.sugar_g != null ? { sugar_g: obj.sugar_g } : {}),
      ...(obj.fat_g != null ? { fat_g: obj.fat_g } : {}),
    };
    const caloriesVal = obj.calories_kcal ?? obj.nutritionPerServing?.calories ?? null;
    return {
      ...obj,
      photoType: normalizedPhotoType,
      photoTypes: canonicalPhotoTypes,
      calories_kcal: caloriesVal,
      nutritionPerServing: Object.keys(derivedNut).length > 0 ? derivedNut : obj.nutritionPerServing,
    };
  });

const GEMINI_RESPONSE_JSON_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isProductLabel: {
      type: Type.BOOLEAN,
      description: 'True if any uploaded photo shows a food/supplement package, nutrition facts, or ingredient label; false for unrelated scenes like selfies, landscapes, or random objects.',
    },
    isGymSupplement: {
      type: Type.BOOLEAN,
      description: 'True if the product is any gym, fitness, or sports nutrition product or clean bodybuilding staple: protein powders, whey/casein/plant protein, protein shakes/smoothies/RTD liquid drinks, liquid L-carnitine/amino drinks, all types of oats (rolled oats, steel-cut oats, instant oats, high-protein oats, masala oats, overnight oats), mass gainers, pre-workouts, creatine, BCAA/EAA, fat burners, protein bars, fitness energy drinks, electrolytes, AND fitness tablets/capsules/softgels (fish oil, omega-3, multivitamins, vitamin D3/K2, ZMA, ashwagandha, shilajit, tribulus, glucosamine, collagen, biotin). False ONLY for non-gym consumer junk like potato chips, alcohol, beer, whiskey, soda cola, cosmetics, or cleaning soap.',
    },
    nonGymReason: {
      type: Type.STRING,
      nullable: true,
      description: 'Short category label when isGymSupplement is false (e.g. "Potato chips snack" or "Alcoholic beverage").',
    },
    photoType: {
      type: Type.ARRAY,
      items: {
        type: Type.STRING,
        enum: ['front', 'ingredients', 'nutrition', 'other'],
      },
      description: 'Per-image classification in upload order: front, ingredients, nutrition, or other.',
    },
    missingParts: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'List of missing label parts needed for full verification, e.g. ["ingredients panel", "nutrition table"] or ["front label"]. Empty [] if complete.',
    },
    productName: { type: Type.STRING, nullable: true },
    brand: { type: Type.STRING, nullable: true },
    flavor: { type: Type.STRING, nullable: true },
    size: { type: Type.STRING, nullable: true },
    category: {
      type: Type.STRING,
      nullable: true,
      description: 'e.g. Whey Isolate, Whey Blend, Mass Gainer, Creatine, Pre-Workout, BCAA / Intra-Workout, Protein Bar, Oats & Fitness Grains, Liquid / RTD Drinks, Protein Shake / RTD, Fish Oil / Omega-3, Vitamins, Tablets & Softgels, Fat Burner, Energy Drink, Electrolytes, or null',
    },
    frontClaims: { type: Type.ARRAY, items: { type: Type.STRING } },
    ingredients: { type: Type.ARRAY, items: { type: Type.STRING } },
    proprietaryBlends: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          totalAmount: { type: Type.STRING, nullable: true },
          components: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['name', 'components'],
      },
    },
    nutritionPer100g: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        calories: { type: Type.NUMBER, nullable: true },
        protein_g: { type: Type.NUMBER, nullable: true },
        carbs_g: { type: Type.NUMBER, nullable: true },
        sugar_g: { type: Type.NUMBER, nullable: true },
        fat_g: { type: Type.NUMBER, nullable: true },
      },
    },
    nutritionPerServing: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        calories: { type: Type.NUMBER, nullable: true },
        protein_g: { type: Type.NUMBER, nullable: true },
        carbs_g: { type: Type.NUMBER, nullable: true },
        sugar_g: { type: Type.NUMBER, nullable: true },
        fat_g: { type: Type.NUMBER, nullable: true },
      },
    },
    nutritionRows: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          nutrient: { type: Type.STRING },
          amount: { type: Type.NUMBER, nullable: true },
          unit: { type: Type.STRING, nullable: true },
          basis: { type: Type.STRING, nullable: true },
        },
        required: ['nutrient'],
      },
    },
    servingSize: { type: Type.STRING, nullable: true },
    servingsPerContainer: { type: Type.NUMBER, nullable: true },
    calories_kcal: { type: Type.NUMBER, nullable: true },
    protein_g: { type: Type.NUMBER, nullable: true },
    carbs_g: { type: Type.NUMBER, nullable: true },
    sugar_g: { type: Type.NUMBER, nullable: true },
    fat_g: { type: Type.NUMBER, nullable: true },
    caffeine_mg: { type: Type.NUMBER, nullable: true },
    allergens: { type: Type.ARRAY, items: { type: Type.STRING } },
    warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
    rawText: { type: Type.STRING, nullable: true },
    fieldConfidence: {
      type: Type.OBJECT,
      properties: {
        productName: { type: Type.NUMBER },
        ingredients: { type: Type.NUMBER },
        nutrition: { type: Type.NUMBER },
        overall: { type: Type.NUMBER },
      },
    },
  },
  required: ['isProductLabel', 'photoType', 'missingParts', 'ingredients'],
};

const EXTRACTION_SYSTEM_PROMPT = `You are a strict visual OCR reader for gym, sports nutrition, and fitness products (protein powders, whey/casein/plant proteins, all types of oats [rolled oats, steel-cut oats, instant oats, high-protein oats, masala oats, overnight oats], liquid fitness drinks [protein shakes, RTD smoothies, L-carnitine liquid, BCAA/EAA liquid, electrolytes, energy drinks], gym tablets/capsules/softgels [fish oil / omega-3, multivitamins, vitamin D3/K2, ZMA, ashwagandha, shilajit, tribulus, glucosamine, fat burner pills, biotin, melatonin], mass gainers, pre-workouts, creatine, BCAAs/EAAs, protein bars).
You receive 1 to 4 photos of the same product. Follow every rule strictly:

0. GYM / SPORTS NUTRITION SCOPE CHECK:
   - Set isGymSupplement=true for ANY sports nutrition, gym supplement, tablet/softgel/capsule, liquid fitness drink, or fitness grain staple (including rolled/steel-cut/instant/protein/masala oats like Quaker/Pintola/MuscleBlaze/Saffola Oats, protein RTD shakes/smoothies like Amul High Protein Shake or Core Power, L-carnitine liquid, fish oil/omega-3 softgels, multivitamin/ZMA/shilajit tablets, electrolytes, fitness energy drinks, protein bars, whey/mass/creatine/BCAA/pre-workouts).
   - Set isGymSupplement=false (and explain in nonGymReason) ONLY if the photo clearly depicts an unrelated NON-gym consumer product such as potato chips/crisps (e.g. Lay's, Doritos), alcoholic beverages (e.g. whiskey, Blender's Pride, beer, wine, vodka), regular sugary cola soft drinks (Coca-Cola, Pepsi, Sprite), household cleaners, or toothpaste/shampoo.

1. Classify EACH uploaded image in order into photoType[]:
   - "front": Front packaging showing brand, product title, flavor, size, or marketing claims.
   - "ingredients": Back or side panel displaying a printed "Ingredients:" / "Other Ingredients:" list.
   - "nutrition": Supplement Facts or Nutrition Facts table showing serving size and nutrient rows.
   - "other": Non-label image (e.g. selfie, desk, gym photo) or blurry unreadable panel.
   (If a single back photo clearly shows BOTH ingredients and the nutrition table, tag it as "ingredients" and include both ingredients and nutrition fields.)

2. Set missingParts[] to tell the user what additional photo(s) are needed:
   - Front-only photo -> missingParts: ["ingredients panel", "nutrition table"]
   - Ingredients without nutrition table -> missingParts: ["nutrition table"]
   - Back-panel-only without front title/brand -> missingParts: ["front label"]
   - Blurry or non-label photo -> missingParts: ["clear front and back label photos"]
   - Front + Ingredients + Nutrition all readable -> missingParts: []

3. FRONT extraction: Read the EXACT full brand, exact product line/SKU name (e.g. "Biozyme Performance Whey" vs "Biozyme Iso-Zero" vs "Raw Whey 80%", "Gold Standard 100% Whey", "Nitro-Tech Ripped", "Nitra Whey", "C4 Original"), flavor, and pack size strictly from the largest prominent title typography.
   - NEVER abbreviate to generic words like "Whey Protein" or "Creatine" if the full SKU name is visible.
   - NEVER put trust badges, protein-per-scoop callouts, or marketing slogans (e.g. "25g Protein", "Clinically Tested", "US Patent", "Lab Tested", "Authentic", "No. 1 Brand") into productName.
   - Put those macro/claim badges into frontClaims[] instead.

4. INGREDIENTS extraction: Read the FULL verbatim ingredient list ONLY when an ingredients or supplement facts panel is visibly printed. NEVER treat front-of-pack product-line words, flavors, or badges (e.g. "Biozyme", "Performance", "Gold Standard", "Rich Chocolate") as ingredients.

5. NUTRITION & SAFETY NOTICES extraction: Read servingSize (e.g. "30 g"), servingsPerContainer (numeric), EVERY printed nutrient row into nutritionRows[] with numeric amount + unit string (e.g. {nutrient:"Protein", amount:24, unit:"g", basis:"per_serving"}), plus numeric top-level fields calories_kcal, protein_g, carbs_g, sugar_g, fat_g, caffeine_mg, and nutritionPerServing/nutritionPer100g. Read allergens ("Contains ...") and printed warnings into allergens[] and warnings[]. Put a clean plain transcription in rawText for debugging.

6. HONESTY: Never judge safety or invent scores. Any field not clearly readable MUST be null (or [] for arrays), never guessed. If images are unrelated to a product label, set isProductLabel=false, photoType=["other"], missingParts=["product label photos"], ingredients=[].

Text Few-Shot Examples:
- Example A (front tub photo showing brand "MuscleBlaze", title "Biozyme Performance Whey", "Rich Chocolate", "2 kg", claims "25g Protein" and "Clinically Tested", with no back label):
  Set isProductLabel=true, photoType=["front"], missingParts=["ingredients panel", "nutrition table"], brand="MuscleBlaze", productName="Biozyme Performance Whey Rich Chocolate 2 kg", flavor="Rich Chocolate", size="2 kg", category="Whey Blend", frontClaims=["25g Protein", "Clinically Tested"], ingredients=[], nutritionRows=[], servingSize=null, servingsPerContainer=null, calories_kcal=null, protein_g=null, sugar_g=null, caffeine_mg=null, rawText="MuscleBlaze Biozyme Performance Whey Rich Chocolate 2 kg 25g Protein".
- Example B (back panel photo showing "Supplement Facts", "Serving Size: 30 g", "Servings Per Container: 33", "Calories 115 kcal", "Protein 27 g", "Total Sugars 0 g", "Ingredients: Whey Protein Isolate (Milk), Cocoa Powder, Sunflower Lecithin, Stevia Leaf Extract", "Contains: Milk", "Warning: Not for medicinal use", with no front title printed):
  Set isProductLabel=true, photoType=["nutrition"], missingParts=["front label"], brand=null, productName=null, flavor=null, size=null, frontClaims=[], ingredients=["Whey Protein Isolate (Milk)", "Cocoa Powder", "Sunflower Lecithin", "Stevia Leaf Extract"], servingSize="30 g", servingsPerContainer=33, calories_kcal=115, protein_g=27, sugar_g=0, caffeine_mg=null, nutritionRows=[{"nutrient":"Calories","amount":115,"unit":"kcal","basis":"per_serving"},{"nutrient":"Protein","amount":27,"unit":"g","basis":"per_serving"},{"nutrient":"Total Sugars","amount":0,"unit":"g","basis":"per_serving"}], allergens=["Milk"], warnings=["Not for medicinal use"], rawText="Supplement Facts Serving Size 30g Servings Per Container 33 Calories 115 kcal Protein 27g Total Sugars 0g Ingredients Whey Protein Isolate Milk Cocoa Powder Sunflower Lecithin Stevia Leaf Extract Contains Milk".`;

function parseDataUrlToPart(input) {
  const str = String(input || '').trim();
  const m = str.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (m) {
    return {
      inlineData: {
        mimeType: m[1] === 'image/jpg' ? 'image/jpeg' : m[1],
        data: m[2],
      },
    };
  }
  return {
    inlineData: {
      mimeType: 'image/jpeg',
      data: str.replace(/^.*base64,/, ''),
    },
  };
}

const EXTRACT_SERVER_TIMEOUT_MS = 30000;
const FALLBACK_GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const PAYLOAD_TOO_LARGE_MESSAGE = 'Photos are too large, please retake or upload smaller photos';

/**
 * Parses Gemini output tolerantly: strips markdown fences and extracts the first balanced JSON object.
 */
export function parseTolerantGeminiJson(rawText) {
  let s = String(rawText || '').trim();
  if (!s) throw new Error('Empty JSON output');
  // Strip ```json ... ``` or ``` ... ``` fences
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(s);
  } catch (_) {
    const startIdx = s.indexOf('{');
    if (startIdx === -1) throw new Error('No JSON object delimiter found');
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIdx; i < s.length; i++) {
      const ch = s[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === '{') depth += 1;
        else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            return JSON.parse(s.slice(startIdx, i + 1));
          }
        }
      }
    }
    const endIdx = s.lastIndexOf('}');
    if (endIdx > startIdx) {
      return JSON.parse(s.slice(startIdx, endIdx + 1));
    }
    throw new Error('Malformed JSON object');
  }
}

let geminiLiveCheck = {
  checked: false,
  liveReady: false,
  status: 'unknown',
  resolvedModel: null,
  availableModels: [],
  detail: null,
  lastTestResult: null,
};

const scanProgressStore = new Map();
function recordScanProgress(scanId, patch) {
  if (!scanId) return;
  const prev = scanProgressStore.get(scanId) || {};
  scanProgressStore.set(scanId, { ...prev, ...patch, updatedAt: Date.now() });
  if (scanProgressStore.size > 60) {
    const oldestKey = scanProgressStore.keys().next().value;
    if (oldestKey) scanProgressStore.delete(oldestKey);
  }
}

export function cleanEnvValue(raw) {
  let s = String(raw || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

export function getGeminiConfig() {
  // Accept both AQ.* (new AI Studio format) and AIza* keys without prefix validation; trim spaces & quotes
  const apiKey = cleanEnvValue(process.env.GEMINI_API_KEY);
  const envModel = cleanEnvValue(process.env.GEMINI_MODEL);
  const model = geminiLiveCheck.resolvedModel || envModel || null;
  const configured = Boolean(apiKey && !apiKey.includes('your_gemini_api_key_here'));
  return { configured, apiKey, model, envModel: envModel || null };
}

const retiredGeminiModels = new Set();

export function buildGeminiModelOrder(requestedModel, discoveredModels = []) {
  const discoveredList = Array.isArray(discoveredModels) ? discoveredModels.filter(Boolean) : [];
  const hasList = discoveredList.length > 0;
  // Filter out image-generation / TTS-only models from Flash fallback candidates
  const flashListed = discoveredList.filter(
    (m) => /flash/i.test(m) && !/(?:-image|-tts|live)/i.test(m)
  );
  const envInList =
    requestedModel && (!hasList || discoveredList.includes(requestedModel))
      ? requestedModel
      : null;

  const preferredFastDefaults = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'].filter(
    (m) => !hasList || discoveredList.includes(m)
  );

  const ordered = [
    envInList,
    ...preferredFastDefaults,
    ...flashListed,
  ].filter((m) => m && !retiredGeminiModels.has(m));

  // If every candidate was marked retired earlier, clear the cache and try defaults again
  if (ordered.length === 0) {
    retiredGeminiModels.clear();
    return Array.from(
      new Set([envInList, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash', ...flashListed].filter(Boolean))
    );
  }
  return Array.from(new Set(ordered));
}

async function discoverAvailableGenerateModels(ai, apiKey, abortSignal) {
  // 1. Prefer @google/genai SDK ai.models.list() (sends key as x-goog-api-key header, supporting AQ. keys)
  if (typeof ai?.models?.list === 'function') {
    try {
      const pager = await ai.models.list({ config: { pageSize: 100 } });
      const usable = [];
      for await (const m of pager) {
        const actions = m?.supportedActions || m?.supportedGenerationMethods || [];
        const supportsGenerate =
          !Array.isArray(actions) ||
          actions.length === 0 ||
          actions.includes('generateContent');
        if (supportsGenerate && m?.name) {
          usable.push(String(m.name).replace(/^models\//, ''));
        }
      }
      return { ok: true, status: 200, models: usable, error: null };
    } catch (sdkErr) {
      return { ok: false, status: Number(sdkErr?.status || 0), models: [], error: sdkErr };
    }
  }

  // 2. Fallback REST GET /v1beta/models with x-goog-api-key header (never query param)
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey },
      signal: abortSignal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        models: [],
        error: Object.assign(new Error(errText || `HTTP ${res.status}`), { status: res.status }),
      };
    }
    const json = await res.json().catch(() => ({}));
    const list = Array.isArray(json?.models) ? json.models : [];
    const usable = list
      .filter((m) => {
        const actions = m?.supportedGenerationMethods || m?.supportedActions || [];
        return Array.isArray(actions) && actions.includes('generateContent');
      })
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter(Boolean);
    return { ok: true, status: res.status, models: usable, error: null };
  } catch (fetchErr) {
    return { ok: false, status: 0, models: [], error: fetchErr };
  }
}

function classifyGeminiError(err) {
  const msg = String(err?.message || '');
  const status = Number(err?.status || err?.statusCode || 0);

  if (err?.name === 'AbortError' || /abort|timeout|timed out/i.test(msg)) {
    return {
      httpStatus: 504,
      errorCode: 'timeout',
      reason: 'Gemini Vision timed out after 30s — falling back to offline OCR.',
    };
  }
  if (/quota|resource_exhausted|exceeded your current quota|billing/i.test(msg)) {
    return {
      httpStatus: 429,
      errorCode: 'quota_429',
      reason: 'Gemini API quota exceeded (429) — check your Google AI Studio quota.',
    };
  }
  if (status === 429 || /rate.?limit|too many requests|\b429\b/i.test(msg)) {
    return {
      httpStatus: 429,
      errorCode: 'quota_429',
      reason: 'Gemini API quota/rate limit reached (429) — wait a moment and try again.',
    };
  }
  if (
    status === 404 ||
    /not_found|no longer available|models\/.*not found/i.test(msg)
  ) {
    return {
      httpStatus: 502,
      errorCode: 'model_not_found',
      reason: `Configured Gemini model was unavailable (404 NOT_FOUND). Recommended: gemini-3.5-flash-lite.`,
    };
  }
  if (
    /API_KEY_SERVICE_BLOCKED|SERVICE_DISABLED|has not been used in project|requests to this api .* are blocked|is disabled/i.test(
      msg
    )
  ) {
    return {
      httpStatus: 403,
      errorCode: 'api_key_service_blocked',
      reason:
        'Generative Language API is blocked or disabled for this key/project (api_key_service_blocked). Enable generativelanguage.googleapis.com or check API restrictions in AI Studio.',
    };
  }
  if (
    status === 401 ||
    status === 403 ||
    /api.?key.*invalid|API_KEY_INVALID|unauthenticated|permission_denied/i.test(msg)
  ) {
    return {
      httpStatus: 503,
      errorCode: 'invalid_key',
      reason: 'GEMINI_API_KEY in server/.env was rejected or unauthorized (invalid_key). Verify the full key in server/.env.',
    };
  }
  return {
    httpStatus: 502,
    errorCode: 'upstream_error',
    reason: `Gemini Vision request failed (${msg || 'network error'}) — falling back to offline OCR.`,
  };
}

function buildGenerateContentConfig(modelName, abortSignal, { jsonSchema = true } = {}) {
  const cfg = { abortSignal };
  if (jsonSchema) {
    cfg.responseMimeType = 'application/json';
    cfg.responseSchema = GEMINI_RESPONSE_JSON_SCHEMA;
  }
  if (/^gemini-3/i.test(modelName)) {
    // Gemini 3.x enables thinking by default; keep latency low (LOW is supported by 3.8 Flash & 3.5 Flash-Lite)
    cfg.thinkingConfig = { thinkingLevel: 'LOW' };
  } else {
    cfg.temperature = 0.1;
    if (/2\.5-flash-lite/i.test(modelName)) {
      cfg.thinkingConfig = { thinkingBudget: 0 };
    }
  }
  return cfg;
}

async function generateWithModelFallback({
  ai,
  requestedModel,
  discoveredModels = [],
  parts,
  parentSignal = null,
  perModelTimeoutMs = 13000,
  jsonSchema = true,
}) {
  const candidates = buildGeminiModelOrder(requestedModel, discoveredModels).slice(0, 5);
  let lastErr = null;
  let lastTriedModel = candidates[0] || requestedModel || null;

  for (const candidate of candidates) {
    if (parentSignal?.aborted) {
      const abortErr = new Error('Client disconnected before Gemini extraction finished');
      abortErr.name = 'AbortError';
      abortErr.modelTried = lastTriedModel;
      throw abortErr;
    }

    lastTriedModel = candidate;
    // Always create a FRESH AbortController per candidate so one slow model never pre-aborts the next candidate
    const callCtrl = new AbortController();
    const onParentAbort = () => callCtrl.abort(parentSignal.reason || new Error('Parent aborted'));
    if (parentSignal) {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
    const timer = setTimeout(
      () => callCtrl.abort(Object.assign(new Error(`Model ${candidate} timed out after ${perModelTimeoutMs}ms`), { name: 'AbortError' })),
      perModelTimeoutMs
    );

    try {
      const response = await ai.models.generateContent({
        model: candidate,
        contents: [{ role: 'user', parts }],
        config: buildGenerateContentConfig(candidate, callCtrl.signal, { jsonSchema }),
      });
      // Cache working choice and stop retrying 404/slow models on subsequent scans
      geminiLiveCheck.resolvedModel = candidate;
      return { response, usedModel: candidate };
    } catch (err) {
      if (parentSignal?.aborted) {
        err.modelTried = candidate;
        throw err;
      }
      err.modelTried = candidate;
      lastErr = err;
      const cls = classifyGeminiError(err);
      if (cls.errorCode === 'model_not_found') {
        retiredGeminiModels.add(candidate);
        console.warn(`[GymScan Vision] Model ${candidate} returned 404; trying next Flash model...`);
        continue;
      }
      if (cls.errorCode === 'timeout' || (cls.errorCode === 'upstream_error' && cls.httpStatus >= 500)) {
        console.warn(`[GymScan Vision] Model ${candidate} failed (${cls.errorCode}); trying next Flash model...`);
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    }
  }

  if (lastErr) lastErr.modelTried = lastTriedModel;
  throw lastErr;
}

/**
 * Runs a small live text prompt against Gemini (with models-list discovery and fresh per-model timeout).
 */
export async function runGeminiSmokeTest({ aiFactory = null } = {}) {
  const startedAt = Date.now();
  const cfg = getGeminiConfig();
  if (!cfg.configured) {
    const out = {
      ok: false,
      model: null,
      latencyMs: Date.now() - startedAt,
      errorCode: 'no_key',
      reason: 'GEMINI_API_KEY not set in server/.env',
      availableModels: [],
      checkedAt: new Date().toISOString(),
    };
    geminiLiveCheck = {
      checked: true,
      liveReady: false,
      status: 'no_key',
      resolvedModel: null,
      availableModels: [],
      detail: out.reason,
      lastTestResult: out,
    };
    return out;
  }

  const createAi =
    typeof aiFactory === 'function'
      ? aiFactory
      : (apiKey) => new GoogleGenAI({ apiKey });
  const ai = createAi(cfg.apiKey);

  const listCtrl = new AbortController();
  const listTimer = setTimeout(() => listCtrl.abort(), 6000);
  let availableModels = [];
  try {
    const listed = await discoverAvailableGenerateModels(ai, cfg.apiKey, listCtrl.signal);
    availableModels = listed.models || [];
    if (availableModels.length > 0) {
      console.info(
        `[API] Gemini models (generateContent, ${availableModels.length}): ${availableModels.join(', ')}`
      );
    } else if (listed.error) {
      const listCls = classifyGeminiError(listed.error);
      console.warn(`[API] Gemini models.list note (${listCls.errorCode}): ${listCls.reason}`);
    }
  } finally {
    clearTimeout(listTimer);
  }

  const candidates = buildGeminiModelOrder(cfg.envModel || cfg.model, availableModels);
  try {
    const { usedModel } = await generateWithModelFallback({
      ai,
      requestedModel: cfg.envModel || cfg.model,
      discoveredModels: availableModels,
      parts: [{ text: 'Reply with OK.' }],
      perModelTimeoutMs: 9000,
      jsonSchema: false,
    });
    const latencyMs = Date.now() - startedAt;
    const out = {
      ok: true,
      model: usedModel,
      latencyMs,
      errorCode: null,
      reason: `Verified live (${usedModel})`,
      availableModels,
      checkedAt: new Date().toISOString(),
    };
    geminiLiveCheck = {
      checked: true,
      liveReady: true,
      status: 'ready',
      resolvedModel: usedModel,
      availableModels,
      detail:
        cfg.envModel && usedModel !== cfg.envModel
          ? `Configured ${cfg.envModel} unavailable; picked ${usedModel}`
          : `Verified live (${usedModel})`,
      lastTestResult: out,
    };
    return out;
  } catch (err) {
    const cls = classifyGeminiError(err);
    const latencyMs = Date.now() - startedAt;
    const out = {
      ok: false,
      model: err?.modelTried || geminiLiveCheck.resolvedModel || candidates[0] || cfg.envModel || null,
      latencyMs,
      errorCode: cls.errorCode,
      reason: cls.reason,
      availableModels,
      checkedAt: new Date().toISOString(),
    };
    geminiLiveCheck = {
      checked: true,
      liveReady: false,
      status: cls.errorCode,
      resolvedModel: null,
      availableModels,
      detail: cls.reason,
      lastTestResult: out,
    };
    return out;
  }
}

export async function validateGeminiAtStartup() {
  await runGeminiSmokeTest();
  return geminiLiveCheck;
}

export function createScanRouter(authMiddleware = requireAuth, options = {}) {
  const router = express.Router();
  const extractRateLimiter = createRateLimiter({ windowMs: 60_000, max: 25, prefix: 'scan_extract' });
  const createAi =
    typeof options.aiFactory === 'function'
      ? options.aiFactory
      : (apiKey) => new GoogleGenAI({ apiKey });

  // Accept up to 30mb payloads on /api/scan, returning friendly 413 if exceeded
  router.use(express.json({ limit: '30mb' }));
  router.use((err, _req, res, next) => {
    if (err?.type === 'entity.too.large' || err?.status === 413) {
      return res.status(413).json({
        ok: false,
        engine: 'gemini',
        errorCode: 'payload_too_large',
        fallbackRequired: false,
        error: PAYLOAD_TOO_LARGE_MESSAGE,
        reason: PAYLOAD_TOO_LARGE_MESSAGE,
      });
    }
    return next(err);
  });

  // GET /api/scan/status
  router.get('/status', (_req, res) => {
    const cfg = getGeminiConfig();
    const { configured: firebaseAdminConfigured } = getFirebaseAdmin();
    res.json({
      geminiConfigured: cfg.configured,
      geminiLiveReady: geminiLiveCheck.checked ? geminiLiveCheck.liveReady : cfg.configured,
      geminiStatus: geminiLiveCheck.checked ? geminiLiveCheck.status : (cfg.configured ? 'unverified' : 'no_key'),
      geminiDetail: geminiLiveCheck.detail,
      geminiTest: geminiLiveCheck.lastTestResult || null,
      availableModels: geminiLiveCheck.availableModels || [],
      firebaseAdminConfigured: Boolean(firebaseAdminConfigured),
      devSkipAuth: isDevSkipAuthEnabled(),
      model: cfg.configured ? (geminiLiveCheck.resolvedModel || cfg.model) : null,
      fallbackEngine: 'tesseract.js',
      limits: {
        jsonLimit: '30mb',
        maxImages: 4,
      },
    });
  });

  // GET /api/scan/gemini-test
  router.get('/gemini-test', async (_req, res) => {
    const result = await runGeminiSmokeTest({ aiFactory: options.aiFactory });
    res.status(200).json(result);
  });

  // GET /api/scan/progress/:scanId (polling fallback alongside SSE)
  router.get('/progress/:scanId', (req, res) => {
    const entry = scanProgressStore.get(String(req.params.scanId || ''));
    if (!entry) return res.status(404).json({ ok: false, error: 'Unknown scanId' });
    return res.json({ ok: true, ...entry });
  });

  // POST /api/scan/lookup-product (Resolves printed manufacturer formulation when only a front photo is uploaded)
  const productLookupCache = new Map();
  router.post('/lookup-product', authMiddleware, extractRateLimiter, async (req, res) => {
    const productName = cleanEnvValue(req.body?.productName);
    const brand = cleanEnvValue(req.body?.brand);
    const category = cleanEnvValue(req.body?.category);
    const flavor = cleanEnvValue(req.body?.flavor);
    const frontClaims = Array.isArray(req.body?.frontClaims) ? req.body.frontClaims.filter(Boolean).slice(0, 8) : [];
    const query = [brand, productName].filter(Boolean).join(' ').trim();
    if (!query || query.length < 2) {
      return res.status(400).json({ ok: false, errorCode: 'invalid_query', error: 'Provide productName or brand to look up.' });
    }

    const cacheKey = `${brand.toLowerCase()}|${productName.toLowerCase()}|${flavor.toLowerCase()}`;
    if (productLookupCache.has(cacheKey)) {
      return res.json(productLookupCache.get(cacheKey));
    }
    const cacheAndReturn = (payload) => {
      if (productLookupCache.size >= 100) {
        const oldest = productLookupCache.keys().next().value;
        if (oldest) productLookupCache.delete(oldest);
      }
      productLookupCache.set(cacheKey, payload);
      return res.json(payload);
    };

    // 1. Prefer Gemini Reference Formulation Lookup first when configured (fast text-only call, covers global + Indian brands)
    const cfg = getGeminiConfig();
    let geminiLookupError = null;
    if (cfg.configured) {
      try {
        const ai = createAi(cfg.apiKey);
        if (
          (!geminiLiveCheck.availableModels || geminiLiveCheck.availableModels.length === 0) &&
          typeof ai?.models?.list === 'function'
        ) {
          const listCtrl = new AbortController();
          const listTimer = setTimeout(() => listCtrl.abort(), 5000);
          try {
            const listed = await discoverAvailableGenerateModels(ai, cfg.apiKey, listCtrl.signal);
            if (listed.ok && listed.models.length > 0) {
              geminiLiveCheck.availableModels = listed.models;
            }
          } finally {
            clearTimeout(listTimer);
          }
        }

        const lookupPrompt = `You are a supplement database lookup tool. Retrieve the standard printed manufacturer Supplement Facts & Ingredients label for this packaged supplement or fitness product:
Brand: ${brand || 'Unknown'}
Product Name: ${productName || 'Unknown'}
Flavor: ${flavor || 'Any standard flavor (e.g. Chocolate or Unflavored)'}
Category: ${category || 'Supplement'}
${frontClaims.length > 0 ? `Front Claims Seen: ${frontClaims.join(', ')}` : ''}

Return strict JSON matching the schema with:
- isProductLabel: true
- photoType: ["front", "ingredients", "nutrition"]
- missingParts: []
- productName, brand, flavor, category
- frontClaims[]
- ingredients[]: full ordered ingredients list printed on the manufacturer's official label (even single-ingredient items like ["Micronized Creatine Monohydrate"])
- proprietaryBlends[]: any blends with amounts/components if present
- servingSize (e.g. "30 g"), servingsPerContainer
- calories_kcal, protein_g, carbs_g, sugar_g, fat_g, caffeine_mg (numeric per serving)
- nutritionPerServing, nutritionRows[]
- allergens[], warnings[], rawText

Rules:
- Do NOT assign safety scores or verdicts.
- Match the EXACT product line/SKU for this brand (for example, distinguish "Iso-Zero" vs "Performance Whey" vs "Raw Whey"; distinguish "Gold Standard Whey" vs "Serious Mass" vs "Amino Energy").
- Return the full official manufacturer ingredients and nutrition per serving (never 0 ingredients for real known supplements). Only return ingredients: [] if the query is complete gibberish.`;

        const gen = await generateWithModelFallback({
          ai,
          requestedModel: geminiLiveCheck.resolvedModel || cfg.envModel || cfg.model,
          discoveredModels: geminiLiveCheck.availableModels || [],
          parts: [{ text: lookupPrompt }],
          perModelTimeoutMs: 20000,
        });
        const parsed = parseTolerantGeminiJson(gen.response?.text || '');
        const validated = ExtractedLabelSchema.safeParse(parsed);
        if (validated.success && validated.data.ingredients.length >= 1) {
          return cacheAndReturn({
            ok: true,
            source: 'gemini_reference',
            modelUsed: gen.usedModel,
            data: validated.data,
          });
        }
        geminiLookupError = validated.success
          ? 'Gemini returned 0 ingredients for this product query.'
          : 'Gemini lookup output failed schema validation.';
      } catch (err) {
        const cls = classifyGeminiError(err);
        geminiLookupError = { errorCode: cls.errorCode, reason: cls.reason };
      }
    }

    // 2. Fallback: Open Food Facts search API (with brand/name relevance check)
    try {
      const offCtrl = new AbortController();
      const offTimer = setTimeout(() => offCtrl.abort(), 4500);
      try {
        const offUrl = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
          query
        )}&search_simple=1&action=process&json=1&page_size=8&fields=product_name,brands,ingredients_text,serving_size,nutriments,allergens`;
        const offRes = await fetch(offUrl, { signal: offCtrl.signal });
        if (offRes.ok) {
          const offJson = await offRes.json().catch(() => ({}));
          const products = Array.isArray(offJson?.products) ? offJson.products : [];
          const qTokens = query.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
          const scoredHits = products
            .filter((p) => String(p?.ingredients_text || '').trim().length >= 8)
            .map((p) => {
              const hay = `${p.brands || ''} ${p.product_name || ''}`.toLowerCase();
              const overlap = qTokens.filter((t) => hay.includes(t)).length;
              return { p, overlap };
            })
            .sort((a, b) => b.overlap - a.overlap);
          const hitScoreObj = scoredHits[0] || null;
          const minRequiredOverlap = qTokens.length >= 2 ? Math.min(2, qTokens.length) : 1;
          const hit = hitScoreObj && hitScoreObj.overlap >= minRequiredOverlap ? hitScoreObj.p : null;
          if (hit) {
            const rawIngs = String(hit.ingredients_text)
              .split(/[,;]+/)
              .map((s) => s.trim())
              .filter((s) => s.length >= 2);
            const nutr = hit.nutriments || {};
            const proteinVal = nutr.proteins_serving ?? nutr.proteins_100g ?? null;
            const sugarVal = nutr.sugars_serving ?? nutr.sugars_100g ?? null;
            const calVal = nutr['energy-kcal_serving'] ?? nutr['energy-kcal_100g'] ?? null;
            const carbsVal = nutr.carbohydrates_serving ?? nutr.carbohydrates_100g ?? null;
            const fatVal = nutr.fat_serving ?? nutr.fat_100g ?? null;
            const parsedOff = ExtractedLabelSchema.safeParse({
              isProductLabel: true,
              photoType: ['front', 'ingredients', 'nutrition'],
              missingParts: [],
              productName: hit.product_name || productName || null,
              brand: hit.brands || brand || null,
              flavor: flavor || null,
              category: category || null,
              ingredients: rawIngs,
              servingSize: hit.serving_size || null,
              calories_kcal: calVal,
              protein_g: proteinVal,
              carbs_g: carbsVal,
              sugar_g: sugarVal,
              fat_g: fatVal,
              allergens: hit.allergens ? String(hit.allergens).split(',').map((a) => a.replace(/^[a-z]{2}:/, '').trim()).filter(Boolean) : [],
              rawText: hit.ingredients_text,
            });
            if (parsedOff.success && parsedOff.data.ingredients.length >= 1) {
              return cacheAndReturn({
                ok: true,
                source: 'openfoodfacts',
                data: parsedOff.data,
              });
            }
          }
        }
      } finally {
        clearTimeout(offTimer);
      }
    } catch (_) {}

    const errCode = typeof geminiLookupError === 'object' ? geminiLookupError?.errorCode : 'lookup_not_found';
    const errReason =
      typeof geminiLookupError === 'object'
        ? geminiLookupError?.reason
        : geminiLookupError || 'No matching formulation found in Open Food Facts or Gemini Reference.';
    return res.json({ ok: false, errorCode: errCode || 'lookup_not_found', reason: errReason });
  });

  // POST /api/scan/extract (Protected: supports both SSE stream and standard JSON)
  router.post('/extract', authMiddleware, extractRateLimiter, async (req, res) => {
    const startedAt = Date.now();
    const wantSse =
      Boolean(req.headers?.accept?.includes('text/event-stream')) ||
      req.body?.stream === true;
    const scanId = req.body?.scanId ? String(req.body.scanId) : null;

    const sendSseEvent = (event, payload) => {
      if (!wantSse || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    const emitStage = (stage, detail, extra = {}) => {
      const elapsedMs = Date.now() - startedAt;
      recordScanProgress(scanId, { stage, detail, elapsedMs, ...extra });
      if (wantSse) sendSseEvent('stage', { stage, detail, elapsedMs, ...extra });
    };

    const failResponse = (status, payload) => {
      recordScanProgress(scanId, { stage: 'failed', done: true, ...payload });
      if (wantSse) {
        sendSseEvent('fail', { httpStatus: status, ...payload });
        return res.end();
      }
      return res.status(status).json(payload);
    };

    const cfg = getGeminiConfig();
    if (!cfg.configured) {
      if (wantSse) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
      }
      return failResponse(503, {
        ok: false,
        engine: 'none',
        errorCode: 'no_key',
        fallbackRequired: true,
        reason: 'GEMINI_API_KEY not set in server/.env — using offline Tesseract.js OCR.',
      });
    }

    const rawImages = Array.isArray(req.body?.images)
      ? req.body.images
      : req.body?.image
      ? [req.body.image]
      : [];

    if (rawImages.length === 0 || rawImages.length > 4) {
      return res.status(400).json({
        ok: false,
        errorCode: 'invalid_request',
        fallbackRequired: false,
        error: 'Provide between 1 and 4 label images.',
      });
    }

    if (wantSse) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
    }

    emitStage('Capturing', 'Photos uploaded to GymScan extraction server...', {
      photoCount: rawImages.length,
    });

    const disconnectCtrl = new AbortController();
    // Use res 'close' (checking writableFinished), NOT req 'close' which fires in Node 18+/26 right after POST body finishes reading.
    res.on?.('close', () => {
      if (!res.writableFinished) disconnectCtrl.abort();
    });

    try {
      const ai = createAi(cfg.apiKey);
      if (
        (!geminiLiveCheck.availableModels || geminiLiveCheck.availableModels.length === 0) &&
        typeof ai?.models?.list === 'function'
      ) {
        const listCtrl = new AbortController();
        const listTimer = setTimeout(() => listCtrl.abort(), 5000);
        try {
          const listed = await discoverAvailableGenerateModels(ai, cfg.apiKey, listCtrl.signal);
          if (listed.ok && listed.models.length > 0) {
            geminiLiveCheck.availableModels = listed.models;
          }
        } finally {
          clearTimeout(listTimer);
        }
      }

      const preferredModel = geminiLiveCheck.resolvedModel || cfg.envModel || cfg.model;
      emitStage('Reading', `Reading label via Gemini Vision (${preferredModel || 'auto-selecting model'})...`, {
        model: preferredModel,
      });

      const parts = [
        { text: EXTRACTION_SYSTEM_PROMPT },
        ...rawImages.map(parseDataUrlToPart),
      ];

      let lastFailure = null;
      let usedModel = preferredModel;
      let validatedData = null;

      // Run up to 2 attempts with fresh per-model timeouts so one stalled model fails over instead of poisoning retries
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const gen = await generateWithModelFallback({
            ai,
            requestedModel: preferredModel,
            discoveredModels: geminiLiveCheck.availableModels || [],
            parts,
            parentSignal: disconnectCtrl.signal,
            perModelTimeoutMs: 14000,
          });
          usedModel = gen.usedModel;

          emitStage('Matching', `Structured label read complete (${usedModel}). Parsing ingredients...`, {
            modelUsed: usedModel,
          });

          const rawJsonText = gen.response?.text || '';
          let parsedJson;
          try {
            parsedJson = parseTolerantGeminiJson(rawJsonText);
          } catch (parseErr) {
            console.warn(`[GymScan Vision] Attempt ${attempt} bad_json (${usedModel}):`, parseErr?.message);
            lastFailure = {
              status: 502,
              errorCode: 'bad_json',
              reason: 'Gemini returned malformed JSON — falling back to offline OCR.',
              serverRetried: attempt >= 2,
            };
            continue;
          }

          const validated = ExtractedLabelSchema.safeParse(parsedJson);
          if (!validated.success) {
            console.warn(`[GymScan Vision] Attempt ${attempt} schema_failed (${usedModel})`);
            lastFailure = {
              status: 502,
              errorCode: 'schema_failed',
              reason: 'Gemini JSON failed schema validation — falling back to offline OCR.',
              serverRetried: attempt >= 2,
            };
            continue;
          }

          validatedData = validated.data;
          break;
        } catch (attemptErr) {
          if (attemptErr?.modelTried) usedModel = attemptErr.modelTried;
          const info = classifyGeminiError(attemptErr);
          const retryable5xx =
            attempt === 1 &&
            !disconnectCtrl.signal.aborted &&
            (info.errorCode === 'timeout' || info.errorCode === 'upstream_error') &&
            info.httpStatus >= 500;
          if (retryable5xx) {
            console.warn(`[GymScan Vision] Retrying with fresh signal after attempt 1 (${info.errorCode})...`);
            continue;
          }
          attemptErr.serverRetried = attempt >= 2;
          throw attemptErr;
        }
      }

      if (!validatedData) {
        const failInfo = lastFailure || {
          status: 502,
          errorCode: 'bad_json',
          reason: 'Gemini returned unreadable JSON.',
          serverRetried: true,
        };
        console.error('[GymScan Vision Extract Error]', failInfo.errorCode, failInfo.reason);
        return failResponse(failInfo.status, {
          ok: false,
          engine: 'gemini',
          errorCode: failInfo.errorCode,
          modelUsed: usedModel,
          serverRetried: Boolean(failInfo.serverRetried),
          fallbackRequired: true,
          reason: failInfo.reason,
        });
      }

      const timingMs = Date.now() - startedAt;
      console.info(`[GymScan Vision] Extraction succeeded using model: ${usedModel} (${timingMs}ms)`);
      const successPayload = {
        ok: true,
        engine: `gemini:${usedModel}`,
        modelUsed: usedModel,
        chosenModel: usedModel,
        availableModels: geminiLiveCheck.availableModels || [],
        timingMs,
        data: validatedData,
      };
      recordScanProgress(scanId, { stage: 'done', done: true, modelUsed: usedModel, timingMs });
      if (wantSse) {
        sendSseEvent('result', successPayload);
        return res.end();
      }
      return res.status(200).json(successPayload);
    } catch (err) {
      const info = classifyGeminiError(err);
      console.error('[GymScan Vision Extract Error]', info.errorCode, err?.message || err);
      return failResponse(info.httpStatus, {
        ok: false,
        engine: 'gemini',
        errorCode: info.errorCode,
        modelUsed: err?.modelTried || geminiLiveCheck.resolvedModel || null,
        serverRetried: Boolean(err?.serverRetried),
        fallbackRequired: true,
        reason: info.reason,
      });
    }
  });

  return router;
}

export default createScanRouter();

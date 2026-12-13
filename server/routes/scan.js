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

export const ExtractedLabelSchema = z.object({
  isProductLabel: z.boolean().nullable().optional().transform((v) => v ?? true),
  photoTypes: z
    .array(z.enum(['front', 'ingredients_panel', 'nutrition_table', 'other']))
    .nullable()
    .optional()
    .transform((v) => (Array.isArray(v) ? v : [])),
  productName: z.string().nullable().default(null),
  brand: z.string().nullable().default(null),
  flavor: z.string().nullable().default(null),
  category: z.string().nullable().default(null),
  frontClaims: nullSafeStrArray,
  ingredients: nullSafeStrArray,
  proprietaryBlends: z
    .array(
      z.object({
        name: z.string(),
        totalAmount: z.string().nullable().default(null),
        components: nullSafeStrArray,
      })
    )
    .nullable()
    .optional()
    .transform((v) => (Array.isArray(v) ? v : [])),
  nutritionPer100g: NutritionSnapshotSchema.default(null),
  nutritionPerServing: NutritionSnapshotSchema.default(null),
  servingSize: z.string().nullable().default(null),
  protein_g: flexNullableNumber.default(null),
  sugar_g: flexNullableNumber.default(null),
  caffeine_mg: flexNullableNumber.default(null),
  allergens: nullSafeStrArray,
  warnings: nullSafeStrArray,
  rawText: z.string().nullable().default(null),
  fieldConfidence: z.record(z.string(), z.number()).nullable().optional().transform((v) => v || {}),
});

const GEMINI_RESPONSE_JSON_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isProductLabel: {
      type: Type.BOOLEAN,
      description: 'True if any uploaded photo shows a food/supplement package, nutrition facts, or ingredient label; false for unrelated scenes like selfies, landscapes, or random objects.',
    },
    photoTypes: {
      type: Type.ARRAY,
      items: {
        type: Type.STRING,
        enum: ['front', 'ingredients_panel', 'nutrition_table', 'other'],
      },
      description: 'Classify each uploaded photo in order as front, ingredients_panel, nutrition_table, or other.',
    },
    productName: { type: Type.STRING, nullable: true },
    brand: { type: Type.STRING, nullable: true },
    flavor: { type: Type.STRING, nullable: true },
    category: {
      type: Type.STRING,
      nullable: true,
      description: 'e.g. Whey Isolate, Whey Blend, Mass Gainer, Creatine, Pre-Workout, BCAA, Protein Bar, Fat Burner, Energy Drink, or null',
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
    servingSize: { type: Type.STRING, nullable: true },
    protein_g: { type: Type.NUMBER, nullable: true },
    sugar_g: { type: Type.NUMBER, nullable: true },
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
  required: ['isProductLabel', 'ingredients'],
};

const EXTRACTION_SYSTEM_PROMPT = `You are a strict visual OCR transcription reader for dietary supplements and packaged fitness products (whey protein, creatine, pre-workout, mass gainers, BCAAs, protein bars, fat burners, energy drinks).
You receive 1 to 4 photos of the SAME product.
Rules:
1. First classify EACH photo in order into photoTypes: "front" (front packaging with brand/product title/flavor/claims), "ingredients_panel" (printed Ingredients / Other Ingredients list), "nutrition_table" (Supplement Facts / Nutrition Facts table), or "other".
2. Read brand, exact productName (including flavor/size if printed), and flavor strictly from the FRONT of the pack when visible. If only a back panel is shown with no brand/title printed, set productName, brand, and flavor to null. NEVER guess from filenames, ingredients, or slogans.
3. Extract ingredients[] ONLY from "ingredients_panel" or "nutrition_table" photos that visibly print an Ingredients or Supplement Facts list. NEVER treat front-of-pack product names, slogans, or words (like "Biozyme", "Performance", "Gold Standard", flavors, or "24g Protein") as ingredients[]. If no ingredients panel photo is present, ingredients MUST be [].
4. Extract nutritionPerServing / servingSize / protein_g / sugar_g / caffeine_mg ONLY when visibly printed on a nutrition/supplement table. Never copy or guess nutrition numbers from product knowledge if no back panel is shown.
5. NEVER judge safety, NEVER assign scores, NEVER guess unreadable values. Any field not clearly visible must be null (or [] for arrays).
6. If none of the images depict a packaged product or nutrition/ingredient label, set isProductLabel=false, photoTypes=["other"], and return empty ingredients.
7. Put confidence values in fieldConfidence on a 0..100 scale.

Example 1 (Front-only tub photo with no Ingredients panel):
{"isProductLabel":true,"photoTypes":["front"],"brand":"MuscleBlaze","productName":"Biozyme Performance Whey Rich Chocolate 2 kg","flavor":"Rich Chocolate","category":"Whey Blend","frontClaims":["Enhanced Absorption Formula","25g Protein"],"ingredients":[],"servingSize":null,"protein_g":null,"sugar_g":null,"caffeine_mg":null,"allergens":[],"warnings":[],"fieldConfidence":{"productName":94,"ingredients":0,"nutrition":0,"overall":35}}

Example 2 (Front + Back):
{"isProductLabel":true,"photoTypes":["front","ingredients_panel"],"brand":"Optimum Nutrition","productName":"Gold Standard 100% Whey Double Rich Chocolate 2 lb","flavor":"Double Rich Chocolate","category":"Whey Blend","frontClaims":["24g Protein","5.5g BCAAs"],"ingredients":["Protein Blend (Whey Protein Isolate, Whey Protein Concentrate, Whey Peptides)","Cocoa","Soy Lecithin","Acesulfame Potassium"],"servingSize":"31g","protein_g":24,"sugar_g":1,"caffeine_mg":null,"allergens":["Milk","Soy"],"warnings":[],"fieldConfidence":{"productName":94,"ingredients":95,"nutrition":92,"overall":94}}

Example 3 (Back-only Ingredients crop with no title printed):
{"isProductLabel":true,"photoTypes":["ingredients_panel"],"brand":null,"productName":null,"flavor":null,"category":"Whey Isolate","frontClaims":[],"ingredients":["Whey Protein Isolate","Sunflower Lecithin","Xanthan Gum"],"servingSize":"30g","protein_g":27,"sugar_g":0.5,"caffeine_mg":null,"allergens":["Milk"],"warnings":[],"fieldConfidence":{"productName":0,"ingredients":93,"nutrition":90,"overall":85}}`;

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

const EXTRACT_SERVER_TIMEOUT_MS = 28000;
const FALLBACK_GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const PAYLOAD_TOO_LARGE_MESSAGE = 'Photos are too large, please retake or upload smaller photos';

let geminiLiveCheck = {
  checked: false,
  liveReady: false,
  status: 'unknown',
  resolvedModel: null,
  detail: null,
};

export function getGeminiConfig() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const envModel = (process.env.GEMINI_MODEL || '').trim();
  const model = envModel || FALLBACK_GEMINI_MODELS[0];
  const configured = Boolean(apiKey && !apiKey.includes('your_gemini_api_key_here'));
  return { configured, apiKey, model, envModel: envModel || null };
}

export function buildGeminiModelOrder(requestedModel) {
  return Array.from(
    new Set([requestedModel, 'gemini-3.8-flash', 'gemini-3.5-flash-lite'].filter(Boolean))
  );
}

function classifyGeminiError(err) {
  const msg = String(err?.message || '');
  const status = Number(err?.status || err?.statusCode || 0);

  if (err?.name === 'AbortError' || /abort|timeout|timed out/i.test(msg)) {
    return {
      httpStatus: 504,
      errorCode: 'timeout',
      reason: 'Gemini Vision timed out — falling back to offline OCR.',
    };
  }
  if (/quota|resource_exhausted|exceeded your current quota|billing/i.test(msg)) {
    return {
      httpStatus: 429,
      errorCode: 'quota',
      reason: 'Gemini API quota exhausted — check your Google AI Studio quota.',
    };
  }
  if (status === 429 || /rate.?limit|too many requests|\b429\b/i.test(msg)) {
    return {
      httpStatus: 429,
      errorCode: 'rate_limited',
      reason: 'Gemini API rate limit reached — wait a moment and try again.',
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
    status === 401 ||
    status === 403 ||
    /api.?key.*invalid|API_KEY_INVALID|unauthenticated|permission_denied/i.test(msg)
  ) {
    return {
      httpStatus: 503,
      errorCode: 'invalid_key',
      reason: 'GEMINI_API_KEY in server/.env is invalid or unauthorized (must be a Google AI Studio AIza... key).',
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
  // Gemini 3.x+ models disallow deprecated sampling parameters such as temperature
  if (!/^gemini-3/i.test(modelName)) {
    cfg.temperature = 0.1;
  }
  return cfg;
}

async function generateWithModelFallback({ ai, requestedModel, parts, abortSignal }) {
  const candidates = buildGeminiModelOrder(requestedModel);
  let lastErr = null;
  for (const candidate of candidates) {
    try {
      const response = await ai.models.generateContent({
        model: candidate,
        contents: [{ role: 'user', parts }],
        config: buildGenerateContentConfig(candidate, abortSignal, { jsonSchema: true }),
      });
      return { response, usedModel: candidate };
    } catch (err) {
      lastErr = err;
      const cls = classifyGeminiError(err);
      // Automatically try replacement Flash-Lite models if the configured model was retired/404
      if (cls.errorCode === 'model_not_found') {
        console.warn(`[GymScan Vision] Model ${candidate} returned 404; trying next Flash model...`);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

/**
 * Sends a tiny startup ping against Gemini (never logs API keys) to validate
 * key authenticity, model availability, and quota at server boot.
 */
export async function validateGeminiAtStartup() {
  const cfg = getGeminiConfig();
  if (!cfg.configured) {
    geminiLiveCheck = {
      checked: true,
      liveReady: false,
      status: 'no_key',
      resolvedModel: null,
      detail: 'GEMINI_API_KEY not set in server/.env',
    };
    return geminiLiveCheck;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const ai = new GoogleGenAI({ apiKey: cfg.apiKey });
    const candidates = buildGeminiModelOrder(cfg.envModel || cfg.model);
    for (const candidate of candidates) {
      try {
        await ai.models.generateContent({
          model: candidate,
          contents: [{ role: 'user', parts: [{ text: 'OK' }] }],
          config: { maxOutputTokens: 2, abortSignal: controller.signal },
        });
        geminiLiveCheck = {
          checked: true,
          liveReady: true,
          status: 'ready',
          resolvedModel: candidate,
          detail:
            candidate !== cfg.model
              ? `Configured ${cfg.model} unavailable; verified ${candidate}`
              : `Verified live (${candidate})`,
        };
        return geminiLiveCheck;
      } catch (err) {
        const cls = classifyGeminiError(err);
        if (cls.errorCode === 'model_not_found') continue;
        geminiLiveCheck = {
          checked: true,
          liveReady: false,
          status: cls.errorCode,
          resolvedModel: cfg.model,
          detail: cls.reason,
        };
        return geminiLiveCheck;
      }
    }
    geminiLiveCheck = {
      checked: true,
      liveReady: false,
      status: 'model_not_found',
      resolvedModel: cfg.model,
      detail: `No candidate Gemini Flash model responded (${candidates.join(', ')})`,
    };
    return geminiLiveCheck;
  } finally {
    clearTimeout(timer);
  }
}

export function createScanRouter(authMiddleware = requireAuth) {
  const router = express.Router();
  const extractRateLimiter = createRateLimiter({ windowMs: 60_000, max: 25, prefix: 'scan_extract' });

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
      firebaseAdminConfigured: Boolean(firebaseAdminConfigured),
      devSkipAuth: isDevSkipAuthEnabled(),
      model: cfg.configured ? (geminiLiveCheck.resolvedModel || cfg.model) : null,
      fallbackEngine: 'tesseract.js',
    });
  });

  // POST /api/scan/extract (Protected: requires verified Firebase user or local DEV_SKIP_AUTH=true)
  router.post('/extract', authMiddleware, extractRateLimiter, async (req, res) => {
    const cfg = getGeminiConfig();
    if (!cfg.configured) {
      return res.status(503).json({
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

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EXTRACT_SERVER_TIMEOUT_MS);

    try {
      const ai = new GoogleGenAI({ apiKey: cfg.apiKey });
      const parts = [
        { text: EXTRACTION_SYSTEM_PROMPT },
        ...rawImages.map(parseDataUrlToPart),
      ];

      const { response, usedModel } = await generateWithModelFallback({
        ai,
        requestedModel: cfg.model,
        parts,
        abortSignal: controller.signal,
      });

      const rawJsonText = response?.text || '';
      let parsedJson;
      try {
        parsedJson = JSON.parse(rawJsonText);
      } catch (_) {
        return res.status(502).json({
          ok: false,
          engine: 'gemini',
          errorCode: 'bad_json',
          fallbackRequired: true,
          reason: 'Gemini returned malformed JSON — falling back to Tesseract.js OCR.',
        });
      }

      const validated = ExtractedLabelSchema.safeParse(parsedJson);
      if (!validated.success) {
        return res.status(502).json({
          ok: false,
          engine: 'gemini',
          errorCode: 'bad_json',
          fallbackRequired: true,
          reason: 'Gemini JSON failed schema validation — falling back to Tesseract.js OCR.',
        });
      }

      console.info(`[GymScan Vision] Extraction succeeded using model: ${usedModel}`);
      return res.status(200).json({
        ok: true,
        engine: `gemini:${usedModel}`,
        modelUsed: usedModel,
        data: validated.data,
      });
    } catch (err) {
      const info = classifyGeminiError(err);
      console.error('[GymScan Vision Extract Error]', info.errorCode, err?.message || err);
      return res.status(info.httpStatus).json({
        ok: false,
        engine: 'gemini',
        errorCode: info.errorCode,
        fallbackRequired: true,
        reason: info.reason,
      });
    } finally {
      clearTimeout(timer);
    }
  });

  return router;
}

export default createScanRouter();

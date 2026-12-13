# GymScan Result & PDF Missing-Data Diagnosis Report

Date: 2026-12-14  
Scope: End-to-end data flow from `/api/scan/extract` -> `src/scan/extractor.js` -> `src/scan/normalizer.js` -> `src/scan/analyzer.js` -> `src/scan/pipeline.js` -> `src/context/StoreContext.jsx` -> `src/pages/ResultPage.jsx` -> `src/utils/pdfReport.js`

---

## 1. Stage-by-Stage Runtime Trace (Before Fix)

Running `diagnose_step1_stages.mjs` against `test-images/01_whey_isolate.png` (printed heading `APEX PURE ISOLATE WHEY`, `Nutrition Facts`, `Serving Size: 30g`, `Calories: 115 kcal`, `Protein: 27g`, `Sugar: 0g`, and 5 ingredients) plus a partial label simulation (`Nitro Mass 3000`, 2 matched + 2 unrecognized ingredients = 50% unrecognized, `{ calories: 140, proteinG: 24, carbsG: 6, sugarG: 2, fatG: 1.5, servingSizeG: 35 }`, `frontClaims: ['Sugar Free', '24g Protein']`):

### Stage (a): Raw `/api/scan/extract` Response
- **Active host server (`http://localhost:5000/api/scan/extract`)**: Returned **`502 Bad Gateway`**:
  ```json
  {"ok":false,"engine":"gemini","errorCode":"upstream_error","fallbackRequired":true,"reason":"Gemini Vision request failed ({\"error\":{\"code\":503,\"message\":\"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.\",\"status\":\"UNAVAILABLE\"}}) — falling back to offline OCR."}
  ```
- **Updated workspace Express (`127.0.0.1:5018`, no API key set)**: Returned **`503`**:
  ```json
  {"ok":false,"engine":"none","errorCode":"no_key","fallbackRequired":true,"reason":"GEMINI_API_KEY not set in server/.env — using offline Tesseract.js OCR."}
  ```
- Because Gemini was unavailable/failing on `/api/scan/extract`, scans fell back to **Tesseract.js OCR**.

### Stage (b): Extraction & Normalization (`01_whey_isolate.png`)
```json
{
  "productName": null,
  "brand": null,
  "category": "Whey Isolate",
  "servingSize": "30g",
  "protein_g": 27,
  "sugar_g": 0,
  "caffeine_mg": null,
  "nutritionPerServing": { "servingSizeG": 30, "proteinG": 27, "sugarG": 0, "carbsG": null, "fatG": null, "calories": 115 },
  "extractedIngredientsCount": 5,
  "normalizedRecognizedCount": 5,
  "normalizedTotalCount": 5
}
```
Notice `productName` was `null` even though OCR extracted `"APEX PURE ISOLATE WHEY"` cleanly at 94% confidence.

### Stage (c): `scoreReviewedExtraction` Output
- For `01_whey_isolate.png`: `name: "Unknown product"`, `carbs: "Unknown"`, `fat: "Unknown"`, `caffeine: "Unknown"`.
- For partial scan (`Nitro Mass 3000`, `scoreBlocked: true`, 50% unrecognized, `carbsG: 6`, `fatG: 1.5`):
  ```json
  {
    "name": "Nitro Mass 3000",
    "scoreBlocked": true,
    "purityScore": null,
    "verdict": "Not enough data",
    "calories": "140 kcal",
    "claimedProtein": "24g",
    "carbs": "Unknown",
    "fat": "Unknown",
    "sugar": "2g",
    "ingredientsListCount": 4,
    "combinationAlertsCount": 0,
    "claimChecksCount": 0,
    "personalizationAlertsCount": 0,
    "smartSwapsCount": 0
  }
  ```

### Stage (d) & (e): History Storage (`StoreContext`) -> `ResultPage.jsx`
- `compactScanRecord()` in `src/context/StoreContext.jsx:10-29` deletes `debugInfo.rawExtractionJson` before saving to `localStorage`, returning `debugRawExtractionJsonAfterHistorySave: "STRIPPED_UNDEFINED"`.
- Consequently `ResultPage.jsx:1075` (`scan.debugInfo?.rawExtractionJson?.fallbackReason`) receives `undefined` on refresh and loses the Gemini fallback reason/error code.

### Stage (f): PDF Generator (`generateScanReportPdfBytes`) on Partial Blocked Scan
- Inflating compressed PDF streams revealed:
  - `Contains "Ingredients": true`
  - `Contains "Nutrition": true` (`24g`, `140 kcal` present, `6g` carbs / `1.5g` fat lost to `"Unknown"`)
  - **`Contains "Combination": false`** (dropped when blocked)
  - **`Contains "Claim": false`** (dropped when blocked)
  - **`Contains "Profile": false`** (dropped when blocked)

---

## 2. Exact Root Causes Identified (File & Line)

1. **`"Not enough data"` Wipes All Analytical Sections (`src/scan/analyzer.js:407-486`, `src/pages/ResultPage.jsx:133, 920`, `src/utils/pdfReport.js:324, 669, 699, 723, 745`)**
   - `buildBlockedResult()` in `src/scan/analyzer.js:424-483` hardcodes `combinationAlerts: []`, `claimChecks: []`, `personalizationAlerts: []`, `bannedSubstancesDetected: []`, `contaminationRisksDetected: []`, `smartSwaps: { triggered: false, items: [] }`, `actualProtein: 'Unknown'`, and `flags: { ... false }` whenever `scoreBlocked` is true — discarding valid ingredient/claim/profile/banned findings already parsed from the label.
   - `ResultPage.jsx:133` computes `const wasAnalyzed = !isBlocked && (scan.ingredientsList?.length || 0) > 0;`, which hides `Why This Score` (`line 920`), and `pdfReport.js:324` (`wasAnalyzed = !vMeta.isBlocked && ings.length > 0`) hides `Combination Risks` (`669`), `Claim vs. Reality` (`699`), `Personal Profile Warnings` (`723`), and `Why This Score` (`745`) on partial scans.

2. **Nutrition Field-Name Mismatch Drops `carbs` & `fat` (`src/scan/analyzer.js:432-447, 580-601, 657-664` vs `src/utils/ocrEngine.js:884-891` & `server/routes/scan.js:12-21`)**
   - `extractMacrosFromOCR()` outputs **camelCase** (`servingSizeG`, `proteinG`, `sugarG`, `carbsG`, `fatG`, `calories`), whereas Gemini Vision outputs **snake_case** (`protein_g`, `carbs_g`, `sugar_g`, `fat_g`) and string formats like `"24 g"` or `"120 kcal"`.
   - `analyzer.js` reads ONLY `nutritionPerServing.carbs_g` and `nutritionPerServing.fat_g` (`441-447`, `594-600`, `662-663`), silently discarding OCR-parsed carbs (`carbsG`) and fat (`fatG`) into `"Unknown"`.
   - Additionally, `server/routes/scan.js:12-21, 56-58` validates numeric macro fields with strict `z.number()`, causing any Gemini response with unit-suffixed strings (`"24 g"`, `"120 kcal"`) to fail schema validation (`bad_json`).
   - `ResultPage.jsx:872-876` also omits `carbs`, `fat`, and `caffeine` when checking whether to show the `Nutrition Snapshot` card.

3. **No Shared Normalized Result Schema (`src/scan/resultSchema.js` missing)**
   - Pipeline (`pipeline.js` / `analyzer.js`), history persistence (`StoreContext.jsx`), UI (`ResultPage.jsx`), and PDF (`pdfReport.js`) each read ad-hoc property names (`productName` vs `name`, `nutritionPerServing.proteinG` vs `protein_g` vs `claimedProtein`, `caffeine_mg` vs `caffeine`, `ocrFallbackNotice` vs `debugInfo.rawExtractionJson.fallbackReason`), causing missing values when older/partial/compacted records are rendered or exported.

4. **OCR Title Drop (`src/scan/extractor.js:471-526`, `src/utils/ocrEngine.js:51-99`)**
   - `recognizeSingleVariant()` returns `lines` without `bbox` heights (`height: 0`) unless Tesseract block output is enabled, and `extractProductData` Case B didn't forward `ocrLines`. `extractMetadataFromText()` requires `height >= 16` (`extractor.js:481`) or a hardcoded known brand (`extractor.js:521`), causing prominent label titles printed above `Supplement Facts` / `Nutrition Facts` (like `"APEX PURE ISOLATE WHEY"`) to resolve to `productName: null` -> `"Unknown product"`.

5. **Loss of Gemini Fallback Diagnostics on History Reload (`src/context/StoreContext.jsx:16-28`, `src/pages/ResultPage.jsx:1075`)**
   - `compactScanRecord()` strips `debugInfo.rawExtractionJson`, and `ResultPage.jsx` checked `scan.debugInfo?.rawExtractionJson?.fallbackReason` without falling back to `scan.ocrFallbackNotice` / `scan.ocrFallbackCode`, hiding why Gemini fell back after a page refresh.

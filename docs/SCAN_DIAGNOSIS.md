# GymScan Scan Pipeline Diagnosis Report

Date: 2026-12-14
Scope: `package.json`, `vite.config.js`, `server/*`, `src/scan/*`, `src/utils/*`, `src/pages/ScannerPage.jsx`, `src/pages/ResultPage.jsx`, `ml-service/*`

---

## 1. Live Service & Endpoint Probe Findings (`npm run dev:all`)

Executed `npm run dev:all` with endpoint probes against ports `3000` (Vite), `5000` (Express), and `8000` (FastAPI ML Service):

- `GET http://localhost:3000/` -> `200 OK`
- `GET http://localhost:5000/api/health` -> `200 OK`:
  ```json
  {"status":"ok","mode":"test","razorpayConfigured":false,"firebaseAdminConfigured":false,"devSkipAuth":true,"geminiConfigured":true,"geminiModel":"gemini-2.5-flash"}
  ```
- `GET http://localhost:5000/api/scan/status` -> `200 OK`:
  ```json
  {"geminiConfigured":true,"firebaseAdminConfigured":false,"devSkipAuth":true,"model":"gemini-2.5-flash","fallbackEngine":"tesseract.js"}
  ```
- `GET http://127.0.0.1:8000/health` -> `200 OK`:
  ```json
  {"status":"ok","models_loaded":true,"models":{"classifier":true,"spiking":true,"scorer":true},"training_in_progress":false,"easyocr_available":true,"disclaimer":"Informational only, not medical or legal advice."}
  ```
- `GET http://localhost:3000/api/scan/status` (Vite proxy) -> `200 OK`
- `GET http://localhost:3000/api/ml/health` (Vite -> Express -> FastAPI proxy) -> `200 OK`
- `POST http://localhost:3000/api/scan/extract` (via Vite proxy) -> **`502 Bad Gateway`**:
  ```json
  {
    "ok": false,
    "engine": "gemini",
    "errorCode": "upstream_error",
    "fallbackRequired": true,
    "reason": "Gemini Vision request failed ({\"error\":{\"code\":404,\"message\":\"This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite for the latest features and improvements. We recommend you to use the Interactions API (https://aistudio.google.com/docs/get-started).\",\"status\":\"NOT_FOUND\"}}) — falling back to offline OCR."
  }
  ```

---

## 2. Exact Root Causes Identified (File & Line)

### Root Cause 1: Deprecated Default Gemini Model (`gemini-2.5-flash`) + Breaking Sampling Parameter
- **`server/routes/scan.js:177`** & **`server/.env.example:9`**: Default model is hardcoded to `gemini-2.5-flash`. Official Google Gemini API shutdown (effective Dec 1, 2026) returns HTTP **`404 NOT_FOUND`** for `models/gemini-2.5-flash` on newer API keys, forcing every scan onto fallback or returning `upstream_error`.
- **`server/routes/scan.js:285`**: Passes `temperature: 0.1` in `generateContent` config. According to current Gemini 3.5/3.6 docs, `temperature` is deprecated/disallowed on `gemini-3.5-flash-lite` and `gemini-3.6-flash` (returns HTTP 400).
- **`server/routes/scan.js:182-219`**: `classifyGeminiError()` has no `404` / `NOT_FOUND` branch (`model_not_found`) and `POST /api/scan/extract` does not fall back from deprecated `gemini-2.5-flash` to `gemini-3.5-flash-lite` when overridden by `server/.env`.

### Root Cause 2: No Startup Live Gemini Key/Model Verification
- **`server/index.js:364-405`**: `logStartupDiagnostics()` only checks whether `GEMINI_API_KEY` is non-placeholder (`gemini.configured`), without sending a minimal validation request at startup. Invalid tokens (`AQ...`), expired quotas (`429`), or deprecated models (`404`) appear `READY` at startup and fail only when a user scans.

### Root Cause 3: `dev:all` Startup Race & Single-Shot ML Health Check
- **`package.json:14`**: `dev:all` runs `"npm run dev"` instead of `"npm run dev:web-wait"` (`scripts/wait-for-ml.mjs`), so Vite and Express start before FastAPI finishes model initialization/training.
- **`vite.config.js:13`**: Proxies `/api` to `http://localhost:5000`; on Windows IPv4/IPv6 dual-stack hosts, `http://127.0.0.1:5000` avoids `::1` vs `127.0.0.1` resolution mismatches causing intermittent `server_unreachable`.
- **`src/context/StoreContext.jsx:118-126`**: `checkMLHealth()` executes only once on initial mount, so if FastAPI finishes booting a few seconds later, the UI stays stuck showing ML Offline.

### Root Cause 4: Front-Only Catalog Auto-Scoring Emits Scores Without Back Ingredients/Nutrition
- **`src/pages/ScannerPage.jsx:392-425`**: When a front-only photo matches `supplementCatalog.js` (`!hasIngredients && hasCatalogMatch`), `ScannerPage.jsx` injects catalog ingredients and macros and computes a numeric purity score instead of keeping `scoreBlocked: true` (`Not enough data`) with an `Add photo` merge prompt.
- **`src/scan/analyzer.js:701-755`** & **`src/utils/mlService.js:118-140`**: Score blocking allowed `1-2` ingredient labels (`singlePureActiveOk`, `twoIngredientCleanOk`) and did not block when `allNutritionUnknown === true` while `recognizedCount >= 3`.

### Root Cause 5: Barcode "Not Found" Throws Instead of Switching to Label OCR Fallback
- **`src/scan/extractor.js:729-733`** & **`src/pages/ScannerPage.jsx:455-459`**: When Open Food Facts returns `{ found: false, message: 'Product not in database, scanning label instead' }`, `extractProductData` throws an Error and `ScannerPage.jsx` catches it with `FRIENDLY_UNREADABLE_MSG` instead of surfacing `"Product not in database, scanning label instead"` and switching to label OCR capture.

### Root Cause 6: Missing `errorCode` on Some 401 Auth Rejections & Error Handling Gaps
- **`server/middleware/requireAuth.js:108, 135, 139`**: Token validation failures return `401` JSON without `errorCode: 'auth_required'`, unlike line 76.
- **`src/utils/mlService.js:420-450`**: If nutrition values (`proteinVal`, `sugarVal`) are missing/unreadable during fallback/ML scoring, `analyzeWithMLPipeline` only inferred macro proxies instead of blocking unreadable-nutrition scores cleanly via `analyzer.js`.

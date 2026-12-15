# GymScan — Supplement Label OCR, Vision AI & WADA Safety Scanner

AI-powered supplement label auditing web application built with **React 18**, **Vite**, **Tailwind CSS 3**, **Gemini Vision Primary Extraction (`POST /api/scan/extract`)**, **tesseract.js Fallback OCR**, **Node.js + Express** (Razorpay billing & Gemini proxy), and a **Python FastAPI ML Service** (`scikit-learn`, `pandas`, `rapidfuzz`).

---

## 6-Stage Scan Pipeline Architecture

```
[1. CAPTURE]
  Up to 4 product photos (Front / Ingredients / Nutrition / Warnings),
  Live Camera Guide Box, Barcode (Open Food Facts), or Manual Entry
        │
        ▼
[2. EXTRACTION] ──► Cache hit (image hash)? ──► Instant Return
  Primary: Express POST /api/scan/extract (Gemini Vision + Zod schema, reader only)
  Fallback: Client tesseract.js (EXIF fix, CLAHE, Sauvola, Deskew, Section Finder)
  ──► Editable Review Screen (user can fix/verify fields before safety audit)
        │
        ▼
[3. NORMALIZATION]
  Canonical mapping via src/data/ingredientDictionary.js (300+ ingredients, synonyms, E-numbers)
  Unrecognized ingredients flagged transparently and counted as uncertainty risk
        │
        ▼
[4. DETERMINISTIC ANALYSIS (Pure JS/Python Code — ZERO LLM safety guesses)]
  • WADA Banned & Contamination screening (exact + fuzzy >= 0.85, cap <= 20)
  • Combination stacking rules (stimulants > 300mg, emulsifier pairs, glycemic masks, diuretics)
  • Marketing claim vs label reality checks ("Sugar Free", "100% Isolate", "Clinically Dosed")
  • Amino-spiking & proprietary blend penalties (-10 blend, <= 45 spiking cap)
  • Personal Health Profile overrides (Tested Athlete, Vegan, Under 18, Diabetic, Allergies)
  • Python ML /spiking + /score ensemble when online
        │
        ▼
[5. RESULT & SMART SWAPS]
  0–100 Purity Ring + SAFE / CAUTION / AVOID / BANNED badges + Why This Score
  Smart Swap >= 3 cleaner alternatives from src/data/products.json (when < 60 or flagged)
  PDF Download, Print Audit, Compare Mode, History & Favorites
        │
        ▼
[6. RELIABILITY]
  Image-hash localStorage cache, 25 req/min IP rate limits, 5-stage progress bar,
  honest N/A ("Not enough readable data" / "This doesn't look like a product label"),
  and collapsible Debug Panel (engine used, fieldConfidence, triggered rules, raw JSON)
```

---

## Setup & Installation

### 1. Frontend & Express Backend Dependencies
```bash
npm install
npm --prefix server install
```

### 2. Python ML Environment & Model Training
```bash
npm run ml:setup
```
*(Creates `ml-service/.venv`, installs `ml-service/requirements.txt`, and trains `.joblib` models into `ml-service/models/`.)*

### 3. Firebase Authentication Setup (Required for Sign-In, Google Login & API Security)
1. Open [Firebase Console](https://console.firebase.google.com/) and create a project (e.g., `gymscan-app`).
2. Go to **Build -> Authentication -> Sign-in method** and enable:
   - **Email/Password** (enable Email/Password; keep verification required)
   - **Google** (select a project support email and save)
3. Go to **Authentication -> Settings -> Authorized domains** and verify `localhost` (plus your Vercel domain when deployed) is listed.
4. Go to **Project Settings -> Your apps -> Add Web App (`</>`)**, copy the config keys into root `.env` (copy from `.env.example`):
   ```env
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=...
   VITE_FIREBASE_PROJECT_ID=...
   VITE_FIREBASE_STORAGE_BUCKET=...
   VITE_FIREBASE_MESSAGING_SENDER_ID=...
   VITE_FIREBASE_APP_ID=...
   ```
5. Go to **Project Settings -> Service Accounts -> Generate new private key** to get Admin SDK credentials and add them to `server/.env` (**SERVER ONLY**, never commit to Git):
   ```env
   FIREBASE_PROJECT_ID=your-project-id
   FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@your-project-id.iam.gserviceaccount.com
   FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
   ```
6. *(Optional)* In **Build -> Firestore Database**, create a database in production mode if you want server-side Firestore persistence (automatically falls back to `server/data/users.json` per-UID store when Firestore is not initialized).

### 4. Free Gemini API Key & Payment Env (`server/.env`)
Create `server/.env` from `server/.env.example`:
1. Get a free Google AI Studio API key at [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey).
2. Add your secrets to `server/.env` (**NEVER** put API keys in React `src/`):
```env
GEMINI_API_KEY=your_free_gemini_api_key_here
GEMINI_MODEL=gemini-2.5-flash

RAZORPAY_KEY_ID=rzp_test_your_key_id_here
RAZORPAY_KEY_SECRET=your_test_key_secret_here
PORT=5000
CLIENT_ORIGIN=http://localhost:3000
# DEV_SKIP_AUTH=true   # LOCAL DEV ONLY (for testing without Firebase Admin) — NEVER enable in production!
```
*(When `GEMINI_API_KEY` is omitted or fails, GymScan surfaces the exact `errorCode` from `/api/scan/extract` — such as `no_key`, `auth_not_configured`, `timeout`, `rate_limited`, `quota`, or `bad_json` — and shows a visible fallback banner explaining why `tesseract.js` OCR ran.)*

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Scanner chip shows **Vision AI: off (using offline OCR)** / `errorCode: no_key` | `GEMINI_API_KEY` is missing or left as the placeholder value in `server/.env`. | Get a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey), put it in `server/.env`, and restart Express (`npm run dev:all`). |
| `/api/scan/extract` or `/api/ml/*` returns `503` (`errorCode: auth_not_configured`) | Firebase Admin credentials (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` or `GOOGLE_APPLICATION_CREDENTIALS`) are missing in `server/.env`. | Add your Firebase Admin service account credentials to `server/.env`, or set `DEV_SKIP_AUTH=true` in `server/.env` **for local dev only** (never in production). |
| Multi-photo upload falls back with `errorCode: timeout` | Gemini Vision did not respond within the 30-second timeout + 1 automatic retry (slow connection or huge photos). | Wait and retry, or upload fewer / clearer cropped label photos. |
| Fallback alert shows `errorCode: rate_limited` or `quota` (`HTTP 429`) | Express rate limiter (25 requests/min) or Google AI Studio free-tier quota was exceeded. | Wait ~60 seconds for rate limits, or check quota/billing in Google AI Studio; `tesseract.js` OCR continues working offline. |
| Fallback alert shows `errorCode: bad_json` (`HTTP 502`) | Gemini Vision returned malformed or schema-invalid JSON on that frame. | Review the `tesseract.js` fallback fields or retake with better lighting and flat framing. |
| ML Service shows **OFFLINE** on `/api/ml/health` or Express startup | Python FastAPI service is not running on port `8000` or `.joblib` models haven't been built yet. | Run `npm run ml:setup` once, then start everything together using `npm run dev:all`. |
| Result shows **N/A — Not enough readable data** | Image is blurry/glare-heavy, not a supplement label, or fewer than 50% of tokens matched cleanly. | Retake in bright lighting, hold parallel to the Nutrition/Ingredients panel, or crop tightly around the Ingredients box. |

---

## Running the App

```bash
npm run dev:all
```
Launches concurrently:
1. **Python FastAPI ML Service**: `http://127.0.0.1:8000` (`/health`, `/classify`, `/spiking`, `/score`, `/ocr`)
2. **Express API & Payment Server**: `http://localhost:5000` (`/api/scan/extract`, `/api/scan/status`, `/api/payment/*`, `/api/ml/*`)
3. **Vite React Frontend**: `http://localhost:3000`

---

## Automated Tests & Production Build

```bash
npm run test:auth      # Verifies strict email/password validation, unverified 403 gating, 401 guards & spoofing checks
npm run test:scan      # End-to-end 10 PNG+JSON image scan pipeline test suite + score spread check
npm run test:scoring   # Verifies clean, average, sugary, spiked & banned scoring calibration
npm run test:ocr       # Benchmarks multi-variant OCR & fuzzy matching on /test-images
npm run build          # Builds production bundle into dist/
```

## Demo Product Library & Adding Real Products

- **Demo Product Library (`/demo` & Scanner -> `Demo Library` tab)**: Contains 20 fictional supplement formulas (e.g., *IronPeak*, *NorthForge*, *VitaCore*) covering clean whey isolates, plant protein, micellar casein, mass gainers, amino-spiked tubs, stacked stimulants, WADA-prohibited DMAA / SARM compounds, and misleading claim/ingredient pairs. Selecting **Analyze this product** runs the same deterministic + ML analysis pipeline and opens the real Result Page & PDF report (with **Demo sample** badges and a `"Sample data - not a real product"` PDF footer — never hardcoded scores).
- **How to add & evaluate real products from real label photos**:
  1. Open `/scan` and stay on **Upload Photos** (or switch to **Live Camera**).
  2. Upload clear photos of the **Front** label (brand/product title/claims) and **Back Ingredients & Supplement Facts** panel (up to 4 photos; browser `<canvas>` automatically resizes & compresses photos before upload).
  3. Inspect the live analysis on `/result/:id`, save it to **Saved** / **History**, compare two products side-by-side on `/compare`, or click **Download PDF** to export the report.
  4. To add a verified reference SKU to the catalog dictionary for identification or Smart Swap recommendations, add an entry to `src/data/supplementCatalog.js` and `src/data/products.json` matching the label schema (`id`, `name`, `brand`, `category`, `ingredientsText`, `proteinG`, `sugarG`, `servingSizeG`, `calories`).

## Sign-in Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| **"Firebase keys are not set" / Google or Email sign-in fails immediately** | Root `.env` is missing, `import.meta?.env` broke Vite injection, or one of `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` is empty / still set to a `PASTE_..._HERE` placeholder. | Copy `.env.example` to `.env`, paste real Web App values from Firebase Console -> Project Settings -> Your Apps, run `node scripts/check-protected.mjs`, and restart Vite (`Ctrl+C` -> `npm run dev:all`). |
| **`auth/unauthorized-domain` on Google Sign-In** | `localhost` or your deployment domain is not listed under Firebase authorized domains. | Firebase Console -> Authentication -> Settings -> Authorized domains -> add `localhost` and `127.0.0.1` (and your Vercel domain). |
| **Account created, but `/scan` redirects to `/verify-email`** | Email verification is strictly enforced before scanning or calling API endpoints. | Open your inbox (or Spam folder), click the verification link, and click **I've verified** on `/verify-email` (or use **Continue with Google**, which is pre-verified). |
| **API returns `401` / `503 auth_not_configured` after signing in** | `server/.env` is missing Firebase Admin credentials (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) and `DEV_SKIP_AUTH` is not enabled locally. | Copy `server/.env.example` to `server/.env` and set either your Firebase Admin credentials or `DEV_SKIP_AUTH=true` for local development only (never in production). |

See [`docs/DO_NOT_TOUCH.md`](./docs/DO_NOT_TOUCH.md) for protected configuration files and the `import.meta.env` rule enforced automatically by [`scripts/check-protected.mjs`](./scripts/check-protected.mjs).

---

> **Disclaimer:** Informational only, not medical or legal advice. Check the official WADA Prohibited List and your sport's anti-doping body.

# Reference Scan Flow & PDF Report Notes (`scansafe.co.in`)

> **Scope:** Study notes from inspecting the uploaded `scansafe.co.in` archives (`scansafe.co.in.zip`, `scansafe.co.in_(1).zip`), screen recording (`ScanSafe_-_AI_Food_&_Ingredient_Scanner_-_Google_Chrome_2026-11-26_23-05-08.mp4`), and UI screenshots. Used strictly for layout and UX inspiration; GymScan uses its own branding, domain rules, components, and original copywriting.

---

## 1. Landing Showcase (`/` — `scansafe.co.in/index.html`)
- **Top Navigation Bar:** Sticky frosted bar (`h-16`) with brand logo/mark left, workspace links center, language selector + pill `Sign In` button right.
- **Centered Hero + AR Product Phone Stage:** Centered hero headline with emerald/teal gradient accent, 4 compact trust pills, primary/secondary CTA buttons, and an obsidian smartphone mockup showing a studio product image with animated green scan laser, overlaid `DETECTED INGREDIENTS`, `SAFE` / `CAUTION` / `AVOID` AR badges, live score bar, and `"Share Breakdown"` button synced with 4 numbered workflow cards (`01`–`04`).
- **Feature Grid & Assistant Preview:** 2×2 dark bento cards with semantic corner gradients (`rose`, `amber`, `emerald`, `sky`) followed by an autonomous assistant workflow container with 4 stage tiles and preset search chips.

## 2. Workspace & Capture Flow (`/scan` — `scan.html` & `page-5006904650a46b53.js`)
- **Workspace Tabs:** Top sub-navigation across `Scanner`, `Compare Mode`, and account/history views, with a plan & credit indicator chip.
- **Capture & Profile Controls:** Drag-and-drop image upload zone, live camera frame capture with framing hint (`"Align ingredients label inside frame"`), manual EAN/UPC barcode lookup with fallback notice (`"Barcode unreadable or missing? Scan label photo instead"`), and optional dietary/allergen profile toggles.
- **Direct Auto-Analyze UX (No Pre-Result Blocker):** After upload/camera capture, the scanner transitions cleanly through loading telemetry (`Analyzing Product Label` -> `Evaluating risks`) straight into the Result view rather than pausing indefinitely on an intermediate form unless text is unreadable (`"We couldn't read this label clearly"` -> manual edit option).

## 3. Result Page Layout (Observed in Reference Screen Recording `00:00–00:06`)
- **Panel Confidence & Basis Bar:** Top telemetry bar indicating `Ingredients Panel` status, `Nutrition Panel` status, and a `per_serving` / `per_100g` toggle.
- **Product Summary Header Card:**
  - Circular **Composite Score Gauge** on the left (e.g., `80/100` in emerald, amber, or red ring).
  - Brand label above product title, semantic verdict pill, inline `Export PDF` trigger, right-aligned product thumbnail, and one-sentence summary.
  - Action bar directly underneath: `Save`, `Suggest Corrections` / `Edit`, `Share Breakdown`, `Scan Another`.
- **Ingredient Assay Rows:** Stacked full-width rows numbered (`01`, `02`, ...) showing ingredient name, high-contrast semantic pill (`SAFE`, `CAUTION`, `AVOID`), and concise plain-language reason.
- **Nutrition Facts Block:** Crisp two-column table supporting `Per Serving` and `Per 100g` scaling (showing `"Unknown"` when unprinted on the pack instead of hallucinating zeroes).

## 4. Printable / Downloadable PDF Report (Observed at `00:07–00:11`)
- **Action Header Bar:** Clean white sheet UI (`bg-white text-slate-900`) with top confirmation header and prominent PDF/Print export controls.
- **Report Header Band:** Document title (`CLINICAL INGREDIENTS AUDIT REPORT`), platform subtitle, timestamp/ID, and top-right brand mark.
- **Dual Metadata Cards:** Side-by-side summary cards separating **Subject/Scan Session Profile** (account, timestamp, scan engine) and **Product Overview** (product name, brand, category).
- **Diagnostic Score Banner:** Large circular score ring + overall safety status badge + one-sentence verdict summary.
- **Full Ingredients Breakdown & Reason Table:** Clean scannable ingredient breakdown with color-coded safety pills (`SAFE` / `CAUTION` / `AVOID` / `BANNED`), additive/risk callout boxes, scoring point impact (`Why This Score`), nutrition panel, and disclaimers.

## 5. Side-by-Side Compare (`/compare` Screenshots `media_1788014451562`, `media_1788014451592`, `media_1788014692276–300`)
- Health profile selection toggles at the top, dual upload/camera slots (`Product A` vs `Product B`) plus preset samples, `"Compare These Products"` CTA, winner summary banner with Share button, side-by-side numeric scores (`Score / Safety Level`), multi-row Nutrition Comparison table, and Final Verdict card.

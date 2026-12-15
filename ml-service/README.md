# GymScan Python ML Service (`/ml-service`)

FastAPI microservice providing real Machine Learning inference for supplement label analysis:
1. **Ingredient Classification Model** (`/classify`) — `beneficial`, `neutral`, `harmful`, `banned_wada`
2. **Amino-Spiking Risk Detector** (`/spiking`) — `low`, `medium`, `high`
3. **Purity / Health Score Regressor** (`/score`) — `0–100` score + SHAP-style top contributing features
4. **Optional EasyOCR Text Extractor** (`/ocr`) — Server-side OCR selectable from the scanner UI

---

## 1. Datasets

### `/ml-service/data/ingredients.csv` (543 raw rows -> 522 unique normalized compounds + `banned.csv`)
- **Columns:** `ingredient, class, notes`
- **Classes:** `beneficial`, `neutral`, `harmful`, `banned_wada`
- **Coverage:** Whey/casein/plant proteins, RTD dairy shake bases (`gellan gum`, `lactase`), electrolytes (`trisodium citrate`, `magnesium malate`), fat burners, multivitamin micronutrients (`K1`, `K2 MK-7`, `selenomethionine`), natural/artificial sweeteners (`E951`, `E955`, `E950`), synthetic azo dyes (`Red 40`, `Yellow 5`, `Blue 1`), amino-spiking diluents (`glycine`, `taurine`, `alanine`), and **2026 WADA Prohibited List** categories (`S0` non-approved peptides like `BPC-157`/`DNP`, `S1` SARMs/anabolics, `S2` peptides/GH secretagogues `CJC-1295`/`TB-500`/`AOD-9604`, `S3` beta-2 agonists, `S4` metabolic modulators `Meldonium`/`Trimetazidine`/`BAM15`/`GW-501516`, `S5` diuretics, `S6` stimulants `DMAA`/`DMHA`/`Oxilofrine`/`BMPEA`, `S7` `Tramadol`, `S8` `THC` vs explicit `CBD isolate` exception). WADA 2026 Monitoring Program stimulants (`Synephrine`) are labeled as `harmful` (caution) rather than false hard bans.
- **Important Competition Disclaimer:** The `banned_wada` list is informational only and **must be re-checked against the official current WADA Prohibited List before athletic competition**.

### `/ml-service/data/spiking.csv` (2,400 synthetic rows)
- **Features:** `min_spiking_position`, `mean_spiking_position`, `free_amino_count`, `has_proprietary_blend`, `claimed_protein_g`, `expected_protein_g`, `protein_gap_g`
- **Target:** `is_spiked` (`0` / `1`)
- **Synthetic Generation Methodology:** Synthesized across 8 archetypes: clean intact whey isolates (`22%`), clean RTD dairy protein shakes (`12%`), non-protein creatine/electrolyte/pre-workout formulas (`16%`), single-spiker early amino formulas (`12%`), mildly spiked blends (`11%`), heavily nitrogen-spiked powders (`12%`), gainer/plant spiked blends (`8%`), and proprietary-blend-masked formulas (`7%`).

### `/ml-service/data/scores.csv` (3,000 synthetic rows)
- **Features (11):** `harmful_count`, `banned_count`, `artificial_sweetener_count`, `artificial_color_count`, `sugar_g`, `protein_per_serving_g`, `protein_percent`, `spiking_risk_probability`, `blend_transparency`, `unrecognized_ratio`, `ocr_match_confidence`
- **Target:** `score` (`0` to `100`)
- **Labeling Caveat:** Target scores are generated using **domain-expert nutritional rules plus Gaussian noise** (`sigma = 0.85`). In production, replace with laboratory HPLC/Kjeldahl assay scores.

---

## 2. Preprocessing & Model Architecture

- **Preprocessing (`/ml-service/preprocessing.py`):** Lowercasing, OCR character confusion cleanup (`0->o`, `1->l`, `5->s`), punctuation stripping, and E-number / chemical synonym expansion (`e951 -> aspartame`, `e955 -> sucralose`, `wpi -> whey protein isolate`, `1,3-dimethylamylamine -> dmaa`, etc.).
- **Ingredient Classifier:** `TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5))` + `LogisticRegression` (compared against calibrated `LinearSVC`), paired with **RapidFuzz** fuzzy matching (`WRatio >= 86%`) at inference time to tolerate OCR typos.
- **Amino-Spiking Detector:** `RandomForestClassifier(n_estimators=220, max_depth=8)`.
- **Purity Score Regressor:** Compares `LinearRegression`, `RandomForestRegressor`, `ExtraTreesRegressor`, and `GradientBoostingRegressor` via **5-fold Cross-Validation**, selecting the model with the lowest CV RMSE and reporting `MAE`, `RMSE`, and `R²`.

---

## 3. Setup, Retraining & Running

### Setup (Virtual Environment)
```bash
cd ml-service
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
source .venv/bin/activate

pip install -r requirements.txt
```

### Generate Datasets, Train Models & Build Evaluation Charts
```bash
python generate_datasets.py
python train.py
python evaluate_charts.py
```

### Run FastAPI Service (Dockerfile-free)
```bash
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```
Or from the project root, start **Frontend + Express Payment Backend + FastAPI ML Service** all together:
```bash
npm run dev:all
```

---

## 4. Recorded Training & Evaluation Metrics

### Ingredient Classification Model (`LogisticRegression` + TF-IDF Word + Char 3–5 N-grams)
- **Dataset:** 543 raw rows (`522` unique normalized compounds after synonym/OCR normalization + `banned.csv`; `417` train / `105` holdout test)
- **5-Fold Stratified CV:** Accuracy = `0.7070`, Macro F1 = `0.7018` (`+/- 0.0210`)
- **Holdout Test Accuracy:** `69.52%` (`0.6952`, Macro Precision: `0.6903`, Macro Recall: `0.6882`, Macro F1: `0.6869`)
- **Confusion Matrix (`[beneficial, neutral, harmful, banned_wada]`):**
  - `beneficial`: `[21, 3, 2, 3]` (`F1 = 0.71`)
  - `neutral`: `[5, 12, 4, 2]` (`F1 = 0.57`)
  - `harmful`: `[2, 2, 18, 4]` (`F1 = 0.71`)
  - `banned_wada`: `[2, 2, 1, 22]` (`F1 = 0.76`)
- **Inference Boost:** Combined with `RapidFuzz` (`WRatio >= 86%`) canonical recovery for OCR typos on known supplement compounds.

### Amino-Spiking Risk Detector (`RandomForestClassifier`)
- **Dataset:** 2,400 synthetic rows (`spiking.csv`) across 8 archetypes (including single-spiker & unseen product patterns)
- **5-Fold Stratified CV & Holdout Test Metrics:** Accuracy = `1.0000`, Precision = `1.0000`, Recall = `1.0000`, F1 = `1.0000`, ROC-AUC = `1.0000`
- **Top Feature Importances:** `protein_gap_g` (`0.4199`), `min_spiking_position` (`0.1666`), `mean_spiking_position` (`0.1411`), `free_amino_count` (`0.0925`), `expected_protein_g` (`0.0901`), `claimed_protein_g` (`0.0868`)

### Purity / Health Score Regression (`scores.csv`, 3,000 rows, 11 features)
| Model | 5-Fold CV MAE | 5-Fold CV RMSE | 5-Fold CV R² | Test MAE | Test RMSE | Test R² |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `LinearRegression` | 4.9461 | 6.6363 | 0.9352 | 4.6621 | 5.9668 | 0.9480 |
| `RandomForestRegressor` | 1.4298 | 2.2332 | 0.9920 | 1.2900 | 1.6987 | 0.9958 |
| **`ExtraTreesRegressor` (Selected)** | **1.1495** | **1.5189** | **0.9966** | **1.1316** | **1.4558** | **0.9969** |
| `GradientBoostingRegressor` | 1.1187 | 1.7758 | 0.9943 | 1.0153 | 1.3247 | 0.9974 |

- **Balanced Feature Importances (no single proxy dominance):** `harmful_count` (`0.3736`), `spiking_risk_probability` (`0.2355`), `banned_count` (`0.1543`), `artificial_color_count` (`0.1091`), `blend_transparency` (`0.0599`), `protein_per_serving_g` (`0.0226`), `sugar_g` (`0.0179`), `protein_percent` (`0.0125`).

---

## 5. Evaluation Artifacts (`/ml-service/artifacts/`)
Running `python evaluate_charts.py` saves:
- `confusion_matrix.png`
- `spiking_feature_importance.png`
- `score_feature_importance.png`
- `score_predicted_vs_actual.png`
- `metrics.json`


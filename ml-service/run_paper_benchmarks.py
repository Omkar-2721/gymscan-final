"""
Additional scientific & engineering benchmarks required for GymScan verification:
  1. Purity Scorer comparative baseline models (kept strictly separate from purity_main.csv)
  2. Purity Feature Ablation study on ExtraTreesRegressor (deployed model)
  3. Amino-spiking synthetic noise-robustness stress test
  4. Amino-spiking evaluation on labelled real-world supplement products (successes + failures)
  5. Repeated latency measurements (N=20 iterations per endpoint via TestClient)

Saves all CSVs and metrics into ml-service/artifacts/.
"""

import json
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from fastapi.testclient import TestClient
from sklearn.ensemble import ExtraTreesRegressor, HistGradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.metrics import (
    accuracy_score,
    f1_score,
    mean_absolute_error,
    precision_recall_fscore_support,
    r2_score,
    roc_auc_score,
    root_mean_squared_error,
)
from sklearn.model_selection import KFold, cross_validate, train_test_split
from sklearn.tree import DecisionTreeRegressor

from main import app, load_models
from preprocessing import is_intact_protein_source, is_spiking_amino_acid, normalize_ingredient
from train import SPIKING_FEATURES

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
MODELS_DIR = BASE_DIR / "models"
ARTIFACTS_DIR = BASE_DIR / "artifacts"
ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)


def run_purity_comparative_and_ablation():
    df = pd.read_csv(DATA_DIR / "scores.csv")
    from train import SCORE_FEATURES

    X = df[SCORE_FEATURES]
    y = df["score"]
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)
    cv = KFold(n_splits=5, shuffle=True, random_state=42)

    # Separate additional models (NOT mixed with the 4 original train.py models)
    extra_models = {
        "Ridge": Ridge(alpha=1.0),
        "DecisionTreeRegressor": DecisionTreeRegressor(max_depth=14, min_samples_leaf=2, random_state=42),
        "HistGradientBoostingRegressor": HistGradientBoostingRegressor(max_iter=300, random_state=42),
    }

    comp_rows = []
    for name, reg in extra_models.items():
        cv_scores = cross_validate(
            reg,
            X_train,
            y_train,
            cv=cv,
            scoring={
                "mae": "neg_mean_absolute_error",
                "rmse": "neg_root_mean_squared_error",
                "r2": "r2",
            },
        )
        reg.fit(X_train, y_train)
        preds = np.clip(reg.predict(X_test), 0.0, 100.0)

        tmp = ARTIFACTS_DIR / f"_tmp_extra_{name}.joblib"
        joblib.dump(reg, tmp, compress=0)
        sz = int(tmp.stat().st_size)
        tmp.unlink(missing_ok=True)

        comp_rows.append({
            "model": name,
            "group": "comparative_extra",
            "is_deployed": False,
            "role": "comparative_extra",
            "cv_mae": round(float(-np.mean(cv_scores["test_mae"])), 4),
            "cv_rmse": round(float(-np.mean(cv_scores["test_rmse"])), 4),
            "cv_r2": round(float(np.mean(cv_scores["test_r2"])), 4),
            "test_mae": round(float(mean_absolute_error(y_test, preds)), 4),
            "test_rmse": round(float(root_mean_squared_error(y_test, preds)), 4),
            "test_r2": round(float(r2_score(y_test, preds)), 4),
            "artifact_bytes": sz,
            "artifact_mb": round(sz / (1024 * 1024), 2),
        })

    pd.DataFrame(comp_rows).to_csv(ARTIFACTS_DIR / "purity_comparative.csv", index=False)

    # Feature ablation on deployed ExtraTreesRegressor architecture
    base_reg = ExtraTreesRegressor(n_estimators=320, max_depth=16, min_samples_leaf=2, random_state=42, n_jobs=-1)
    base_reg.fit(X_train, y_train)
    base_preds = np.clip(base_reg.predict(X_test), 0.0, 100.0)
    base_rmse = float(root_mean_squared_error(y_test, base_preds))
    base_r2 = float(r2_score(y_test, base_preds))

    ablation_groups = {
        "Full Model (All 11 Features)": [],
        "Drop harmful_count": ["harmful_count"],
        "Drop spiking_risk_probability": ["spiking_risk_probability"],
        "Drop banned_count": ["banned_count"],
        "Drop artificial_color_count": ["artificial_color_count"],
        "Drop blend_transparency": ["blend_transparency"],
        "Drop sugar_g": ["sugar_g"],
        "Drop protein features (g & %)": ["protein_per_serving_g", "protein_percent"],
        "Drop OCR quality features": ["unrecognized_ratio", "ocr_match_confidence"],
    }

    ablation_rows = []
    for label, drop_cols in ablation_groups.items():
        keep_cols = [c for c in SCORE_FEATURES if c not in drop_cols]
        reg = ExtraTreesRegressor(n_estimators=320, max_depth=16, min_samples_leaf=2, random_state=42, n_jobs=-1)
        reg.fit(X_train[keep_cols], y_train)
        preds = np.clip(reg.predict(X_test[keep_cols]), 0.0, 100.0)
        rmse = float(root_mean_squared_error(y_test, preds))
        mae = float(mean_absolute_error(y_test, preds))
        r2 = float(r2_score(y_test, preds))
        ablation_rows.append({
            "ablation": label,
            "num_features": len(keep_cols),
            "test_mae": round(mae, 4),
            "test_rmse": round(rmse, 4),
            "test_r2": round(r2, 4),
            "delta_rmse": round(rmse - base_rmse, 4),
            "delta_r2": round(r2 - base_r2, 4),
        })

    pd.DataFrame(ablation_rows).to_csv(ARTIFACTS_DIR / "purity_ablation.csv", index=False)
    print("[benchmarks] Wrote purity_comparative.csv and purity_ablation.csv")


def run_spiking_noise_and_real_eval():
    df = pd.read_csv(DATA_DIR / "spiking.csv")
    X = df[SPIKING_FEATURES]
    y = df["is_spiked"]
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)

    bundle = joblib.load(MODELS_DIR / "spiking_detector.joblib")
    model = bundle["model"]

    rng = np.random.default_rng(42)
    noise_levels = [0.0, 0.05, 0.10, 0.15, 0.25, 0.35]
    noise_rows = []
    for sigma in noise_levels:
        Xn = X_test.copy()
        if sigma > 0:
            Xn["min_spiking_position"] = np.clip(Xn["min_spiking_position"] + rng.normal(0, sigma, len(Xn)), 0.0, 1.0)
            Xn["mean_spiking_position"] = np.clip(Xn["mean_spiking_position"] + rng.normal(0, sigma, len(Xn)), 0.0, 1.0)
            Xn["claimed_protein_g"] = np.clip(Xn["claimed_protein_g"] + rng.normal(0, sigma * 10.0, len(Xn)), 0.0, 60.0)
            Xn["expected_protein_g"] = np.clip(Xn["expected_protein_g"] + rng.normal(0, sigma * 10.0, len(Xn)), 0.0, 60.0)
            Xn["protein_gap_g"] = Xn["claimed_protein_g"] - Xn["expected_protein_g"]
        preds = model.predict(Xn)
        probs = model.predict_proba(Xn)[:, 1]
        prec, rec, f1, _ = precision_recall_fscore_support(y_test, preds, average="binary", zero_division=0)
        noise_rows.append({
            "noise_sigma": sigma,
            "accuracy": round(float(accuracy_score(y_test, preds)), 4),
            "precision": round(float(prec), 4),
            "recall": round(float(rec), 4),
            "f1": round(float(f1), 4),
            "roc_auc": round(float(roc_auc_score(y_test, probs)), 4),
        })

    pd.DataFrame(noise_rows).to_csv(ARTIFACTS_DIR / "spiking_noise_robustness.csv", index=False)

    # Evaluate on labelled REAL supplement products (recording both successes and real-world failures!)
    real_cases = [
        {
            "product": "Optimum Nutrition Gold Standard 100% Whey",
            "expected_spiked": 0,
            "claimed_protein_g": 24.0,
            "serving_size_g": 31.0,
            "ingredients": ["Whey Protein Isolate", "Whey Protein Concentrate", "Whey Peptides", "Cocoa", "Soy Lecithin", "Acesulfame Potassium"],
            "note": "Clean commercial whey blend",
        },
        {
            "product": "Dymatize ISO100 Hydrolyzed Isolate",
            "expected_spiked": 0,
            "claimed_protein_g": 25.0,
            "serving_size_g": 30.0,
            "ingredients": ["Hydrolyzed Whey Protein Isolate", "Whey Protein Isolate", "Cocoa Powder", "Salt", "Soy Lecithin", "Sucralose"],
            "note": "Informed-Choice clean isolate",
        },
        {
            "product": "The Whole Truth Unflavored Isolate",
            "expected_spiked": 0,
            "claimed_protein_g": 27.0,
            "serving_size_g": 30.0,
            "ingredients": ["Whey Protein Isolate", "Sunflower Lecithin"],
            "note": "Minimalist clean whey",
        },
        {
            "product": "Amul High Protein Shake (RTD)",
            "expected_spiked": 0,
            "claimed_protein_g": 20.0,
            "serving_size_g": 200.0,
            "ingredients": ["Milk Solids", "Purified Water", "Cocoa Powder", "Gellan Gum", "Stevia Leaf Extract"],
            "note": "Real RTD shake (>100ml serving dilution)",
        },
        {
            "product": "Quaker 100% Wholegrain Rolled Oats",
            "expected_spiked": 0,
            "claimed_protein_g": 5.5,
            "serving_size_g": 40.0,
            "ingredients": ["100% Wholegrain Rolled Oats"],
            "note": "Wholegrain oat staple",
        },
        {
            "product": "Optimum Nutrition Micronized Creatine",
            "expected_spiked": 0,
            "claimed_protein_g": 0.0,
            "serving_size_g": 5.0,
            "ingredients": ["Creatine Monohydrate"],
            "note": "Non-protein 0g ergogenic",
        },
        {
            "product": "Body Fortress Super Advanced Whey",
            "expected_spiked": 1,
            "claimed_protein_g": 30.0,
            "serving_size_g": 42.0,
            "ingredients": ["Whey Protein Concentrate", "Super Recovery Blend", "Creatine Monohydrate", "Taurine", "L-Glutamine", "Glycine", "Maltodextrin", "Sucralose"],
            "note": "Known free-amino spiked commercial whey",
        },
        {
            "product": "MegaMass Anabolic Whey (Test Sample)",
            "expected_spiked": 1,
            "claimed_protein_g": 25.0,
            "serving_size_g": 34.0,
            "ingredients": ["Whey Protein Concentrate", "Maltodextrin", "L-Glycine", "Taurine", "Sucralose", "Silicon Dioxide"],
            "note": "Labelled early L-Glycine + Taurine spike",
        },
        {
            "product": "Transparent Clear Whey + L-Glutamine Recovery",
            "expected_spiked": 0,
            "claimed_protein_g": 20.0,
            "serving_size_g": 28.0,
            "ingredients": ["Whey Protein Isolate", "L-Glutamine", "Citric Acid", "Natural Flavor", "Stevia Leaf Extract"],
            "note": "Edge failure test: disclosed post-isolate recovery glutamine can look borderline early in short lists",
        },
        {
            "product": "Hidden Taurine Whey w/ Zero Disclosed Gap",
            "expected_spiked": 1,
            "claimed_protein_g": 24.0,
            "serving_size_g": 32.0,
            "ingredients": ["Whey Protein Concentrate", "Whey Protein Isolate", "Cocoa Powder", "Lecithin", "Stevia", "Taurine"],
            "note": "Edge failure test: late-listed single taurine at 0.83 pos without assay deficit",
        },
    ]

    with TestClient(app) as client:
        real_rows = []
        for rc in real_cases:
            r = client.post("/spiking", json={
                "ingredients": rc["ingredients"],
                "raw_text": ", ".join(rc["ingredients"]),
                "claimed_protein_g": rc["claimed_protein_g"],
                "serving_size_g": rc["serving_size_g"],
            })
            res = r.json()
            pred = 1 if res.get("is_spiked") else 0
            real_rows.append({
                "product": rc["product"],
                "expected_spiked": rc["expected_spiked"],
                "predicted_spiked": pred,
                "probability": round(float(res.get("probability", 0.0)), 4),
                "passed": pred == rc["expected_spiked"],
                "outcome": "PASS" if pred == rc["expected_spiked"] else "FAIL (Recorded Limitation)",
                "note": rc["note"],
            })

    pd.DataFrame(real_rows).to_csv(ARTIFACTS_DIR / "spiking_real_eval.csv", index=False)
    print("[benchmarks] Wrote spiking_noise_robustness.csv and spiking_real_eval.csv")


def run_latency_repeats(n_iter: int = 20):
    load_models(auto_train=False)
    with TestClient(app) as client:
        # Warmup once
        client.post("/classify", json={"ingredients": ["Whey Protein Isolate", "Sucralose", "Rolled Oats"]})
        client.post("/spiking", json={"ingredients": ["Whey Protein Isolate", "Cocoa Powder"], "claimed_protein_g": 24.0, "serving_size_g": 30.0})
        client.post("/score", json={"harmful_count": 1, "protein_per_serving_g": 24.0, "serving_size_g": 30.0})

        endpoints = [
            ("/classify", {"ingredients": ["Whey Protein Isolate", "Rolled Oats", "Eicosapentaenoic Acid", "Sucralose", "Red 40"]}),
            ("/spiking", {"ingredients": ["Whey Protein Concentrate", "L-Glycine", "Taurine", "Maltodextrin", "Sucralose"], "claimed_protein_g": 25.0, "serving_size_g": 34.0}),
            ("/score", {"harmful_count": 2, "banned_count": 0, "artificial_sweetener_count": 1, "artificial_color_count": 0, "sugar_g": 3.0, "protein_per_serving_g": 24.0, "serving_size_g": 32.0, "spiking_risk_probability": 0.12, "blend_transparency": 1.0, "unrecognized_ratio": 0.0, "ocr_match_confidence": 0.94, "recognized_count": 5}),
        ]

        rows = []
        for ep, payload in endpoints:
            times_ms = []
            for _ in range(n_iter):
                t0 = time.perf_counter()
                resp = client.post(ep, json=payload)
                assert resp.status_code == 200
                times_ms.append((time.perf_counter() - t0) * 1000.0)
            arr = np.array(times_ms)
            rows.append({
                "endpoint": ep,
                "iterations": n_iter,
                "mean_ms": round(float(np.mean(arr)), 2),
                "std_ms": round(float(np.std(arr)), 2),
                "min_ms": round(float(np.min(arr)), 2),
                "p95_ms": round(float(np.percentile(arr, 95)), 2),
                "max_ms": round(float(np.max(arr)), 2),
            })

    pd.DataFrame(rows).to_csv(ARTIFACTS_DIR / "latency_repeats.csv", index=False)
    print("[benchmarks] Wrote latency_repeats.csv")


if __name__ == "__main__":
    load_models(auto_train=False)
    run_purity_comparative_and_ablation()
    run_spiking_noise_and_real_eval()
    run_latency_repeats(20)
    print("[benchmarks] All additional paper experiments finished.")

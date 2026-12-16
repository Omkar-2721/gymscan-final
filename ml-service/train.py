"""
Training pipeline for GymScan ML Service.
Trains and evaluates:
  1. Ingredient Classification Model (TF-IDF char n-grams 3-5 + LogisticRegression / LinearSVC)
  2. Amino-Spiking Detection Model (RandomForestClassifier)
  3. Purity / Health Score Regression Model (LinearRegression vs RandomForestRegressor vs GradientBoostingRegressor)

Usage:
  python train.py
"""

import json
from pathlib import Path
import joblib
import numpy as np
import pandas as pd

from sklearn.model_selection import train_test_split, KFold, StratifiedKFold, cross_validate
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.pipeline import Pipeline, FeatureUnion
from sklearn.linear_model import LogisticRegression, LinearRegression
from sklearn.svm import LinearSVC
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import (
    RandomForestClassifier,
    RandomForestRegressor,
    ExtraTreesRegressor,
    GradientBoostingRegressor,
)
from sklearn.metrics import (
    accuracy_score,
    precision_recall_fscore_support,
    confusion_matrix,
    classification_report,
    mean_absolute_error,
    root_mean_squared_error,
    r2_score,
    roc_auc_score,
)

from preprocessing import normalize_ingredient
from generate_datasets import build_ingredients_dataset, build_spiking_dataset, build_scores_dataset

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
MODELS_DIR = BASE_DIR / "models"
ARTIFACTS_DIR = BASE_DIR / "artifacts"

MODELS_DIR.mkdir(parents=True, exist_ok=True)
ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

CLASS_ORDER = ["beneficial", "neutral", "harmful", "banned_wada"]

SPIKING_FEATURES = [
    "min_spiking_position",
    "mean_spiking_position",
    "free_amino_count",
    "has_proprietary_blend",
    "claimed_protein_g",
    "expected_protein_g",
    "protein_gap_g",
]

SCORE_FEATURES = [
    "harmful_count",
    "banned_count",
    "artificial_sweetener_count",
    "artificial_color_count",
    "sugar_g",
    "protein_per_serving_g",
    "protein_percent",
    "spiking_risk_probability",
    "blend_transparency",
    "unrecognized_ratio",
    "ocr_match_confidence",
]


def ensure_datasets():
    build_ingredients_dataset()

    spiking_path = DATA_DIR / "spiking.csv"
    rebuild_spiking = not spiking_path.exists()
    if not rebuild_spiking:
        try:
            if len(pd.read_csv(spiking_path)) < 2300:
                rebuild_spiking = True
        except Exception:
            rebuild_spiking = True
    if rebuild_spiking:
        build_spiking_dataset(n_rows=2400)

    scores_path = DATA_DIR / "scores.csv"
    rebuild_scores = not scores_path.exists()
    if not rebuild_scores:
        try:
            df_existing = pd.read_csv(scores_path)
            existing_cols = set(df_existing.columns)
            if not set(SCORE_FEATURES).issubset(existing_cols) or len(df_existing) < 3500:
                rebuild_scores = True
        except Exception:
            rebuild_scores = True
    if rebuild_scores:
        build_scores_dataset(n_rows=3600)


def _load_banned_rows():
    banned_path = DATA_DIR / "banned.csv"
    if not banned_path.exists():
        return []
    df_b = pd.read_csv(banned_path, comment="#")
    extra_rows = []
    for _, r in df_b.iterrows():
        cls = "banned_wada" if str(r.get("severity", "")).strip() == "banned" else "harmful"
        note = f"[{r.get('category', 'Risk')}] {r.get('why_problem', '')}".strip()
        names = [str(r.get("name", "")).strip()] + [
            s.strip() for s in str(r.get("synonyms", "")).split("|") if s.strip()
        ]
        for nm in names:
            if nm:
                extra_rows.append({"ingredient": nm, "class": cls, "notes": note})
    return extra_rows


def train_ingredient_classifier():
    print("\n" + "=" * 65)
    print("1. TRAINING INGREDIENT CLASSIFICATION MODEL")
    print("=" * 65)

    df = pd.read_csv(DATA_DIR / "ingredients.csv")
    banned_extra = _load_banned_rows()
    if banned_extra:
        df = pd.concat([df, pd.DataFrame(banned_extra)], ignore_index=True)

    df["normalized"] = df["ingredient"].astype(str).apply(normalize_ingredient)
    df = df[df["normalized"].str.len() > 0].drop_duplicates(subset=["normalized"], keep="last").reset_index(drop=True)

    X = df["normalized"].values
    y = df["class"].values

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    def make_tfidf_features():
        return FeatureUnion([
            ("word", TfidfVectorizer(analyzer="word", ngram_range=(1, 2), sublinear_tf=True, min_df=1)),
            ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True, min_df=1)),
        ])

    candidates = {
        "LogisticRegression": Pipeline([
            ("tfidf", make_tfidf_features()),
            ("clf", LogisticRegression(max_iter=3000, C=8.0, class_weight="balanced", random_state=42)),
        ]),
        "LinearSVM_Calibrated": Pipeline([
            ("tfidf", make_tfidf_features()),
            ("clf", CalibratedClassifierCV(LinearSVC(C=2.5, class_weight="balanced", random_state=42), cv=3)),
        ]),
    }

    best_name = None
    best_pipe = None
    best_cv_f1 = -1.0
    candidate_results = {}

    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    for name, pipe in candidates.items():
        # Strictly run 5-fold Stratified CV on (X_train, y_train) ONLY — never on holdout X_test/y_test
        cv_out = cross_validate(
            pipe,
            X_train,
            y_train,
            cv=skf,
            scoring={"acc": "accuracy", "f1": "f1_macro"},
        )
        cv_acc = float(np.mean(cv_out["test_acc"]))
        cv_f1 = float(np.mean(cv_out["test_f1"]))
        cv_f1_std = float(np.std(cv_out["test_f1"]))

        candidate_results[name] = {
            "cv_accuracy": round(cv_acc, 4),
            "cv_f1_macro": round(cv_f1, 4),
            "cv_f1_std": round(cv_f1_std, 4),
            "probability_calibrated": name == "LinearSVM_Calibrated",
        }
        print(
            f"Candidate [{name}] -> Train-Only 5-Fold CV Acc: {cv_acc:.4f} | "
            f"Train-Only 5-Fold CV Macro-F1: {cv_f1:.4f} (+/-{cv_f1_std:.4f})"
        )
        # Select winning model strictly using mean CV macro-F1
        if cv_f1 > best_cv_f1:
            best_cv_f1 = cv_f1
            best_name = name
            best_pipe = pipe

    # Evaluate the selected winning model ONCE on (X_test, y_test)
    best_pipe.fit(X_train, y_train)
    best_preds = best_pipe.predict(X_test)
    acc = float(accuracy_score(y_test, best_preds))
    prec, rec, f1, _ = precision_recall_fscore_support(y_test, best_preds, average="macro", zero_division=0)
    cm = confusion_matrix(y_test, best_preds, labels=CLASS_ORDER)

    holdout_metrics = {
        **candidate_results[best_name],
        "accuracy": round(acc, 4),
        "precision_macro": round(float(prec), 4),
        "recall_macro": round(float(rec), 4),
        "f1_macro": round(float(f1), 4),
        "selected_via": "train_only_5fold_cv_f1_macro",
    }
    candidate_results[best_name] = holdout_metrics

    print(f"\nSelected Classifier (by Train-Only 5-Fold CV Macro-F1={best_cv_f1:.4f}): {best_name}")
    print(f"Once-Evaluated Holdout Test -> Acc: {acc:.4f} | Prec: {prec:.4f} | Rec: {rec:.4f} | Macro-F1: {f1:.4f}")
    print("\nClassification Report (Once-Evaluated Holdout Test Set):")
    print(classification_report(y_test, best_preds, labels=CLASS_ORDER, zero_division=0))
    print("Confusion Matrix (rows=actual, cols=predicted):", CLASS_ORDER)
    print(cm)

    # Save per-class holdout metrics CSV & candidate CSV
    p_cls, r_cls, f_cls, s_cls = precision_recall_fscore_support(
        y_test, best_preds, labels=CLASS_ORDER, zero_division=0
    )
    per_class_rows = [
        {
            "class": cls_name,
            "precision": round(float(p_cls[idx]), 4),
            "recall": round(float(r_cls[idx]), 4),
            "f1_score": round(float(f_cls[idx]), 4),
            "support": int(s_cls[idx]),
        }
        for idx, cls_name in enumerate(CLASS_ORDER)
    ]
    pd.DataFrame(per_class_rows).to_csv(ARTIFACTS_DIR / "classifier_per_class.csv", index=False)
    pd.DataFrame([{"model": k, **v} for k, v in candidate_results.items()]).to_csv(
        ARTIFACTS_DIR / "classifier_metrics.csv", index=False
    )

    # Retrain winning pipeline on full normalized dataset for maximum production coverage,
    # while reporting holdout test metrics strictly from the single post-CV evaluation above.
    best_pipe.fit(X, y)

    # Canonical dictionary for rapidfuzz OCR typo matching + notes lookup
    catalog = {
        row["normalized"]: {"class": row["class"], "notes": row["notes"], "canonical": row["ingredient"]}
        for _, row in df.iterrows()
    }

    artifact = {
        "pipeline": best_pipe,
        "model_name": best_name,
        "classes": CLASS_ORDER,
        "catalog": catalog,
    }
    joblib.dump(artifact, MODELS_DIR / "ingredient_classifier.joblib")
    print(f"Saved model -> {MODELS_DIR / 'ingredient_classifier.joblib'}")

    return {
        "selected_model": best_name,
        "selected_via": "train_only_5fold_cv_f1_macro",
        "probability_calibrated": bool(best_name == "LinearSVM_Calibrated"),
        "dataset_rows": int(len(df)),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "candidates": candidate_results,
        "holdout_metrics": holdout_metrics,
        "per_class_metrics": per_class_rows,
        "confusion_matrix_labels": CLASS_ORDER,
        "confusion_matrix": cm.tolist(),
    }


def train_spiking_detector():
    print("\n" + "=" * 65)
    print("2. TRAINING AMINO-SPIKING DETECTION MODEL (RandomForest)")
    print("=" * 65)

    df = pd.read_csv(DATA_DIR / "spiking.csv")
    X = df[SPIKING_FEATURES]
    y = df["is_spiked"]

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    rf = RandomForestClassifier(
        n_estimators=220,
        max_depth=8,
        min_samples_leaf=3,
        random_state=42,
    )
    skf_spike = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    cv_spike = cross_validate(rf, X, y, cv=skf_spike, scoring={"acc": "accuracy", "f1": "f1", "auc": "roc_auc"})
    cv_acc = float(np.mean(cv_spike["test_acc"]))
    cv_f1 = float(np.mean(cv_spike["test_f1"]))
    cv_auc = float(np.mean(cv_spike["test_auc"]))

    rf.fit(X_train, y_train)

    preds = rf.predict(X_test)
    probs = rf.predict_proba(X_test)[:, 1]
    acc = float(accuracy_score(y_test, preds))
    prec, rec, f1, _ = precision_recall_fscore_support(y_test, preds, average="binary", zero_division=0)
    auc = float(roc_auc_score(y_test, probs))

    print(
        f"RandomForest Spiking Detector -> 5-Fold CV Acc: {cv_acc:.4f}, F1: {cv_f1:.4f}, AUC: {cv_auc:.4f} | "
        f"Test Acc: {acc:.4f} | Prec: {prec:.4f} | Rec: {rec:.4f} | F1: {f1:.4f} | AUC: {auc:.4f}"
    )

    importances = {feat: round(float(imp), 4) for feat, imp in zip(SPIKING_FEATURES, rf.feature_importances_)}
    print("Feature Importances:", importances)

    # Retrain on full dataset for deployment
    rf.fit(X, y)
    joblib.dump({"model": rf, "features": SPIKING_FEATURES}, MODELS_DIR / "spiking_detector.joblib")
    print(f"Saved model -> {MODELS_DIR / 'spiking_detector.joblib'}")

    return {
        "model": "RandomForestClassifier",
        "dataset_rows": int(len(df)),
        "cv_accuracy": round(cv_acc, 4),
        "cv_f1": round(cv_f1, 4),
        "cv_roc_auc": round(cv_auc, 4),
        "accuracy": round(acc, 4),
        "precision": round(float(prec), 4),
        "recall": round(float(rec), 4),
        "f1": round(float(f1), 4),
        "roc_auc": round(auc, 4),
        "feature_importances": importances,
    }


def train_score_regressor():
    print("\n" + "=" * 65)
    print("3. TRAINING PURITY / HEALTH SCORE REGRESSION MODEL")
    print("=" * 65)

    df = pd.read_csv(DATA_DIR / "scores.csv")
    X = df[SCORE_FEATURES]
    y = df["score"]

    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)
    cv = KFold(n_splits=5, shuffle=True, random_state=42)

    models = {
        "LinearRegression": LinearRegression(),
        "RandomForestRegressor": RandomForestRegressor(
            n_estimators=320, max_depth=14, min_samples_leaf=2, random_state=42, n_jobs=-1
        ),
        "ExtraTreesRegressor": ExtraTreesRegressor(
            n_estimators=320, max_depth=16, min_samples_leaf=2, random_state=42, n_jobs=-1
        ),
        "GradientBoostingRegressor": GradientBoostingRegressor(
            n_estimators=360, learning_rate=0.05, max_depth=5, subsample=0.9, random_state=42
        ),
    }

    comparison = {}
    best_name = None
    best_cv_rmse = float("inf")
    best_model = None
    best_test_preds = None

    for name, reg in models.items():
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
        cv_mae = float(-np.mean(cv_scores["test_mae"]))
        cv_rmse = float(-np.mean(cv_scores["test_rmse"]))
        cv_r2 = float(np.mean(cv_scores["test_r2"]))

        reg.fit(X_train, y_train)
        test_preds = np.clip(reg.predict(X_test), 0.0, 100.0)
        test_mae = float(mean_absolute_error(y_test, test_preds))
        test_rmse = float(root_mean_squared_error(y_test, test_preds))
        test_r2 = float(r2_score(y_test, test_preds))

        # Measure uncompressed artifact size identically across all candidate models
        tmp_model_path = ARTIFACTS_DIR / f"_tmp_{name}.joblib"
        joblib.dump(reg, tmp_model_path, compress=0)
        artifact_bytes = int(tmp_model_path.stat().st_size)
        tmp_model_path.unlink(missing_ok=True)

        comparison[name] = {
            "cv_mae": round(cv_mae, 4),
            "cv_rmse": round(cv_rmse, 4),
            "cv_r2": round(cv_r2, 4),
            "test_mae": round(test_mae, 4),
            "test_rmse": round(test_rmse, 4),
            "test_r2": round(test_r2, 4),
            "artifact_bytes": artifact_bytes,
            "artifact_mb": round(artifact_bytes / (1024 * 1024), 2),
        }

        print(
            f"[{name}] CV -> MAE: {cv_mae:.3f}, RMSE: {cv_rmse:.3f}, R2: {cv_r2:.4f} | "
            f"Test -> MAE: {test_mae:.3f}, RMSE: {test_rmse:.3f}, R2: {test_r2:.4f} | "
            f"Size: {artifact_bytes / (1024 * 1024):.2f} MB"
        )

        if cv_rmse < best_cv_rmse:
            best_cv_rmse = cv_rmse
            best_name = name
            best_model = reg
            best_test_preds = test_preds

    print(f"\nBest Score Regressor by 5-Fold CV RMSE (Deployed): {best_name} (CV RMSE={best_cv_rmse:.3f})")

    # Export purity_main.csv strictly for the 4 original models with Deployed/Ours ONLY on best_name (ExtraTreesRegressor)
    purity_main_rows = [
        {
            "model": m_name,
            "group": "original_train_py",
            "is_deployed": m_name == best_name,
            "role": "ours_deployed" if m_name == best_name else "baseline_comparison",
            **vals,
        }
        for m_name, vals in comparison.items()
    ]
    pd.DataFrame(purity_main_rows).to_csv(ARTIFACTS_DIR / "purity_main.csv", index=False)

    # Fit full model for deployment and save with compress=0 matching comparison sizing
    best_model.fit(X, y)
    feature_means = {col: float(X[col].mean()) for col in SCORE_FEATURES}

    if hasattr(best_model, "feature_importances_"):
        importances = {col: round(float(imp), 4) for col, imp in zip(SCORE_FEATURES, best_model.feature_importances_)}
    else:
        coefs = np.abs(best_model.coef_)
        norm = coefs / (coefs.sum() + 1e-9)
        importances = {col: round(float(val), 4) for col, val in zip(SCORE_FEATURES, norm)}

    scorer_path = MODELS_DIR / "purity_scorer.joblib"
    joblib.dump(
        {
            "model": best_model,
            "model_name": best_name,
            "features": SCORE_FEATURES,
            "feature_means": feature_means,
            "baseline_prediction": float(best_model.predict(pd.DataFrame([feature_means]))[0]),
            "feature_importances": importances,
        },
        scorer_path,
        compress=0,
    )
    deployed_bytes = int(scorer_path.stat().st_size)
    print(f"Saved model -> {scorer_path} ({deployed_bytes} bytes / {deployed_bytes / (1024 * 1024):.2f} MB)")

    # Save holdout actual vs predicted pairs for chart plotting
    eval_df = pd.DataFrame({
        "actual": y_test.values,
        "predicted": np.round(best_test_preds, 2),
    })
    eval_df.to_csv(ARTIFACTS_DIR / "score_predictions_holdout.csv", index=False)

    # Print ASCII score histogram across 0-100 bins
    bins = list(range(0, 101, 10))
    hist_counts, hist_edges = np.histogram(y.values, bins=bins)
    histogram_dict = {}
    print("\nTraining Score Distribution Histogram (scores.csv, n=%d):" % len(y))
    for i in range(len(hist_counts)):
        label = f"{int(hist_edges[i]):02d}-{int(hist_edges[i + 1]):03d}"
        cnt = int(hist_counts[i])
        histogram_dict[label] = cnt
        bar = "#" * max(1, int(round(cnt / max(hist_counts) * 28))) if cnt > 0 else ""
        print(f"  {label}: {cnt:4d} {bar}")

    return {
        "selected_model": best_name,
        "dataset_rows": int(len(df)),
        "comparison": comparison,
        "feature_importances": importances,
        "score_histogram": histogram_dict,
    }


def main():
    ensure_datasets()
    classifier_metrics = train_ingredient_classifier()
    spiking_metrics = train_spiking_detector()
    score_metrics = train_score_regressor()

    summary = {
        "ingredient_classifier": classifier_metrics,
        "spiking_detector": spiking_metrics,
        "purity_scorer": score_metrics,
    }

    metrics_path = ARTIFACTS_DIR / "metrics.json"
    with metrics_path.open("w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)
    print(f"\nAll training complete! Metrics saved to {metrics_path}")


if __name__ == "__main__":
    main()

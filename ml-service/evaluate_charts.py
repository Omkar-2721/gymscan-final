"""
Generate ALL GymScan verification & research paper figures at >= 300 DPI
inside /ml-service/artifacts/ and /ml-service/artifacts/figures_300dpi/:
  1. confusion_matrix.png
  2. classifier_comparison.png
  3. purity_comparison.png
  4. score_feature_importance.png
  5. purity_ablation.png
  6. score_predicted_vs_actual.png
  7. spiking_feature_importance.png
  8. spiking_noise_robustness.png
  9. ocr_before_after.png
 10. architecture_updated.png
 11. app_ui_screenshot.png (300 DPI formatted render of latest ResultPage screenshot)
"""

import json
import shutil
from pathlib import Path
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch
from PIL import Image

BASE_DIR = Path(__file__).resolve().parent
ARTIFACTS_DIR = BASE_DIR / "artifacts"
FIG300_DIR = ARTIFACTS_DIR / "figures_300dpi"
FIG300_DIR.mkdir(parents=True, exist_ok=True)

DPI = 300
plt.rcParams["font.family"] = "DejaVu Sans"


def save_both(fig, filename: str):
    p1 = ARTIFACTS_DIR / filename
    p2 = FIG300_DIR / filename
    fig.savefig(p1, dpi=DPI, bbox_inches="tight", facecolor="white")
    shutil.copyfile(p1, p2)
    plt.close(fig)


def plot_confusion_matrix(metrics: dict):
    ic = metrics["ingredient_classifier"]
    cm = np.array(ic["confusion_matrix"])
    labels = ic["confusion_matrix_labels"]
    acc = ic["holdout_metrics"]["accuracy"]
    f1 = ic["holdout_metrics"]["f1_macro"]

    fig, ax = plt.subplots(figsize=(6.4, 5.2))
    im = ax.imshow(cm, interpolation="nearest", cmap=plt.cm.Reds)
    ax.figure.colorbar(im, ax=ax)
    ax.set(
        xticks=np.arange(len(labels)),
        yticks=np.arange(len(labels)),
        xticklabels=labels,
        yticklabels=labels,
        ylabel="True Class",
        xlabel="Predicted Class",
        title=f"Corrected Ingredient Classifier Holdout Confusion Matrix\n(Selected by Train-Only 5-Fold CV | Acc={acc:.2%}, Macro F1={f1:.2%})",
    )
    plt.setp(ax.get_xticklabels(), rotation=22, ha="right", rotation_mode="anchor")

    thresh = cm.max() / 2.0
    for i in range(cm.shape[0]):
        for j in range(cm.shape[1]):
            ax.text(
                j, i, format(cm[i, j], "d"),
                ha="center", va="center",
                color="white" if cm[i, j] > thresh else "black",
                fontweight="bold",
            )
    fig.tight_layout()
    save_both(fig, "confusion_matrix.png")


def plot_classifier_comparison():
    df = pd.read_csv(ARTIFACTS_DIR / "classifier_metrics.csv")
    fig, ax = plt.subplots(figsize=(6.8, 4.2))
    x = np.arange(len(df))
    w = 0.34
    b1 = ax.bar(x - w/2, df["cv_accuracy"] * 100, w, label="Train-Only 5-Fold CV Acc (%)", color="#0284c7")
    b2 = ax.bar(x + w/2, df["cv_f1_macro"] * 100, w, label="Train-Only 5-Fold CV Macro-F1 (%)", color="#10b981")
    ax.errorbar(x + w/2, df["cv_f1_macro"] * 100, yerr=df["cv_f1_std"] * 100, fmt="none", ecolor="#0f172a", capsize=4, lw=1.1)
    ax.set_xticks(x)
    ax.set_xticklabels(df["model"], fontsize=9.5, fontweight="bold")
    ax.set_ylim(0, 100)
    ax.set_ylabel("Score (%)")
    ax.set_title("Ingredient Classifier Candidate Comparison (Strict Train-Only 5-Fold CV)")
    ax.legend(loc="lower right", fontsize=8.5)
    ax.grid(axis="y", linestyle="--", alpha=0.35)
    for bar in list(b1) + list(b2):
        ax.text(bar.get_x() + bar.get_width()/2, bar.get_height() + 1.2, f"{bar.get_height():.2f}%", ha="center", fontsize=8)
    fig.tight_layout()
    save_both(fig, "classifier_comparison.png")


def plot_purity_comparison():
    df_main = pd.read_csv(ARTIFACTS_DIR / "purity_main.csv")
    extra_path = ARTIFACTS_DIR / "purity_comparative.csv"
    df_extra = pd.read_csv(extra_path) if extra_path.exists() else pd.DataFrame()
    df_all = pd.concat([df_main, df_extra], ignore_index=True)

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10.5, 4.3))
    labels = [
        f"{r['model']} {'[Deployed]' if r['is_deployed'] else ('(Extra)' if r['group']=='comparative_extra' else '')}".strip()
        for _, r in df_all.iterrows()
    ]
    colors = ["#059669" if r["is_deployed"] else ("#64748b" if r["group"] == "original_train_py" else "#94a3b8") for _, r in df_all.iterrows()]

    y_pos = np.arange(len(df_all))
    ax1.barh(y_pos, df_all["cv_rmse"], color=colors, edgecolor="#1e293b", lw=0.6)
    ax1.set_yticks(y_pos)
    ax1.set_yticklabels(labels, fontsize=8.2)
    ax1.invert_yaxis()
    ax1.set_xlabel("5-Fold CV RMSE (Lower is Better)")
    ax1.set_title("Purity Scorer CV Error\n(4 Original vs Comparative Extra)")
    ax1.grid(axis="x", linestyle="--", alpha=0.35)
    for i, v in enumerate(df_all["cv_rmse"]):
        ax1.text(v + 0.12, i, f"{v:.3f}", va="center", fontsize=7.8)

    ax2.barh(y_pos, df_all["artifact_mb"], color=colors, edgecolor="#1e293b", lw=0.6)
    ax2.set_yticks(y_pos)
    ax2.set_yticklabels(["" for _ in labels])
    ax2.invert_yaxis()
    ax2.set_xlabel("Serialized Uncompressed Size (MB)")
    ax2.set_title("Model Artifact Sizes\n(Identical compress=0 Method)")
    ax2.grid(axis="x", linestyle="--", alpha=0.35)
    for i, v in enumerate(df_all["artifact_mb"]):
        ax2.text(v + 0.5, i, f"{v:.2f} MB", va="center", fontsize=7.8)

    fig.tight_layout()
    save_both(fig, "purity_comparison.png")


def plot_feature_importance(importances: dict, title: str, filename: str, color: str):
    items = sorted(importances.items(), key=lambda x: x[1])
    names = [k for k, _ in items]
    vals = [v for _, v in items]

    fig, ax = plt.subplots(figsize=(7.5, 4.8))
    ax.barh(names, vals, color=color, edgecolor="#1f2937", linewidth=0.5)
    ax.set_xlabel("Relative Feature Importance")
    ax.set_title(title)
    ax.grid(axis="x", linestyle="--", alpha=0.4)
    for i, v in enumerate(vals):
        ax.text(v + 0.005, i, f"{v:.4f}", va="center", fontsize=7.8)
    fig.tight_layout()
    save_both(fig, filename)


def plot_purity_ablation():
    p = ARTIFACTS_DIR / "purity_ablation.csv"
    if not p.exists():
        return
    df = pd.read_csv(p)
    fig, ax = plt.subplots(figsize=(7.8, 4.6))
    colors = ["#059669" if d == 0 else ("#dc2626" if d > 1.0 else "#f59e0b") for d in df["delta_rmse"]]
    ax.barh(df["ablation"], df["test_rmse"], color=colors, edgecolor="#1f2937", lw=0.6)
    ax.invert_yaxis()
    ax.set_xlabel("Holdout Test RMSE After Feature Removal")
    ax.set_title("Deployed ExtraTreesRegressor Feature Ablation Study")
    ax.grid(axis="x", linestyle="--", alpha=0.35)
    for i, row in df.iterrows():
        ax.text(row["test_rmse"] + 0.08, i, f"{row['test_rmse']:.2f} (R2={row['test_r2']:.4f})", va="center", fontsize=7.8)
    fig.tight_layout()
    save_both(fig, "purity_ablation.png")


def plot_predicted_vs_actual(metrics: dict):
    df = pd.read_csv(ARTIFACTS_DIR / "score_predictions_holdout.csv")
    best_name = metrics["purity_scorer"]["selected_model"]
    comp = metrics["purity_scorer"]["comparison"][best_name]

    fig, ax = plt.subplots(figsize=(6.5, 5.5))
    ax.scatter(df["actual"], df["predicted"], alpha=0.6, color="#0284c7", edgecolors="white", linewidth=0.3)
    lims = [0, 100]
    ax.plot(lims, lims, "k--", alpha=0.75, label="Ideal y = x")
    ax.set_xlim(lims)
    ax.set_ylim(lims)
    ax.set_xlabel("Actual Purity Score")
    ax.set_ylabel("Predicted Purity Score")
    ax.set_title(
        f"Deployed {best_name}: Holdout Predicted vs Actual\n"
        f"(Test MAE={comp['test_mae']:.2f}, RMSE={comp['test_rmse']:.2f}, R2={comp['test_r2']:.4f})"
    )
    ax.legend()
    ax.grid(True, linestyle="--", alpha=0.35)
    fig.tight_layout()
    save_both(fig, "score_predicted_vs_actual.png")


def plot_spiking_noise_robustness():
    p = ARTIFACTS_DIR / "spiking_noise_robustness.csv"
    if not p.exists():
        return
    df = pd.read_csv(p)
    fig, ax = plt.subplots(figsize=(6.8, 4.2))
    ax.plot(df["noise_sigma"], df["accuracy"] * 100, "o-", lw=2, label="Accuracy (%)", color="#0284c7")
    ax.plot(df["noise_sigma"], df["f1"] * 100, "s--", lw=2, label="F1 Score (%)", color="#10b981")
    ax.plot(df["noise_sigma"], df["roc_auc"] * 100, "^:", lw=2, label="ROC-AUC (%)", color="#f59e0b")
    ax.set_xlabel("Gaussian Perturbation Sigma (Positional & Protein Gap Noise)")
    ax.set_ylabel("Score (%)")
    ax.set_ylim(60, 102)
    ax.set_title("RandomForest Amino-Spiking Detector: Synthetic Noise Robustness\n(Limitation: Evaluated on Synthetic Perturbed Data; See Real Eval CSV)")
    ax.grid(True, linestyle="--", alpha=0.35)
    ax.legend(loc="lower left", fontsize=8.5)
    fig.tight_layout()
    save_both(fig, "spiking_noise_robustness.png")


def plot_ocr_before_after():
    p = ARTIFACTS_DIR / "ocr_benchmark.csv"
    if not p.exists():
        return
    df = pd.read_csv(p)
    fig, ax = plt.subplots(figsize=(7.8, 4.4))
    x = np.arange(len(df))
    w = 0.27
    b1 = ax.bar(x - w, df["legacy_recall"], w, label="Legacy Recall (%)", color="#94a3b8")
    b2 = ax.bar(x, df["upgraded_recall"], w, label="Upgraded Recall (%)", color="#10b981")
    b3 = ax.bar(x + w, df["upgraded_precision"], w, label="Upgraded Precision (%)", color="#0284c7")
    ax.set_xticks(x)
    ax.set_xticklabels(df["sample"], rotation=15, ha="right", fontsize=8.5)
    ax.set_ylim(0, 112)
    ax.set_ylabel("Accuracy (%)")
    ax.set_title("Live OCR Benchmark: Before vs After Preprocessing & Fuzzy Normalization")
    ax.legend(loc="upper right", fontsize=8.2)
    ax.grid(axis="y", linestyle="--", alpha=0.35)
    for bar in list(b1) + list(b2) + list(b3):
        ax.text(bar.get_x() + bar.get_width()/2, bar.get_height() + 1.5, f"{bar.get_height():.1f}", ha="center", fontsize=6.8)
    fig.tight_layout()
    save_both(fig, "ocr_before_after.png")


def plot_updated_architecture():
    fig, ax = plt.subplots(figsize=(11, 4.2))
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 42)
    ax.axis("off")

    def draw_box(x, y, w, h, title, body, fc="#f8fafc", ec="#334155"):
        box = FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.4,rounding_size=1.2", facecolor=fc, edgecolor=ec, lw=1.2)
        ax.add_patch(box)
        ax.text(x + w/2, y + h*0.72, title, ha="center", va="center", fontsize=8.8, fontweight="bold", color="#0f172a")
        ax.text(x + w/2, y + h*0.32, body, ha="center", va="center", fontsize=7.0, color="#334155", linespacing=1.25)

    def arrow(x1, y1, x2, y2):
        ax.annotate("", xy=(x2, y2), xytext=(x1, y1), arrowprops=dict(arrowstyle="-|>", lw=1.3, color="#1e293b"))

    draw_box(1, 11, 17, 20, "1. Client Acquisition", "PC Drag&Drop / Ctrl+V\nLive WebRTC Camera\nEAN/UPC Barcode\nUPI ₹99 & ₹199 QR", fc="#ecfeff", ec="#0e7490")
    arrow(18.6, 21, 22, 21)
    draw_box(22.4, 11, 18, 20, "2. Dual Extraction", "Gemini Vision (30s Retry)\nEdge Tesseract v7 WASM\nDeskew+CLAHE+Sauvola\nOats/Drink/Tablet Scope", fc="#fff7ed", ec="#c2410c")
    arrow(41.0, 21, 44.5, 21)
    draw_box(44.9, 11, 18, 20, "3. ML Inference", "TF-IDF LogReg (/classify)\nRF Spiking (/spiking)\nExtraTrees (/score)\n594 Ings / 3600 Scores", fc="#f0fdf4", ec="#15803d")
    arrow(63.5, 21, 67, 21)
    draw_box(67.4, 11, 16, 20, "4. Safety Rules", "WADA 2026 S0-S9/P1\nNon-Gym Guard\nSufficiency Block\n60/40 Hybrid Cap", fc="#fefce8", ec="#a16207")
    arrow(84.0, 21, 87, 21)
    draw_box(87.4, 11, 11.5, 20, "5. Audit UI", "ResultPage\nCompare A/B\njsPDF + QR\nSmart Swap", fc="#f5f3ff", ec="#6d28d9")

    ax.set_title("Updated GymScan System Architecture (Oats, Liquid Drinks, Tablets, PC Drag&Drop, Dual QR)", fontsize=10, fontweight="bold", pad=6)
    fig.tight_layout()
    save_both(fig, "architecture_updated.png")


def export_ui_screenshot_300dpi():
    # Use verified current application UI screenshot
    candidates = [
        BASE_DIR.parent.parent / "brain/7fb952d0-b8ea-4c1d-bbd9-e963db95cbb7/scratch/paper_assets/ui_result_wada.jpg",
        BASE_DIR.parent.parent / "brain/7fb952d0-b8ea-4c1d-bbd9-e963db95cbb7/.user_uploaded/media_1797348199878_21741871.jpg",
    ]
    src = next((c for c in candidates if c.exists()), None)
    if not src:
        return
    img = Image.open(src).convert("RGB")
    img.save(ARTIFACTS_DIR / "app_ui_screenshot.png", dpi=(DPI, DPI))
    img.save(FIG300_DIR / "app_ui_screenshot.png", dpi=(DPI, DPI))


def main():
    metrics_path = ARTIFACTS_DIR / "metrics.json"
    if not metrics_path.exists():
        raise FileNotFoundError("Run train.py first to generate metrics.json.")

    with metrics_path.open("r", encoding="utf-8") as f:
        metrics = json.load(f)

    plot_confusion_matrix(metrics)
    plot_classifier_comparison()
    plot_purity_comparison()
    plot_feature_importance(
        metrics["spiking_detector"]["feature_importances"],
        "Amino-Spiking RandomForest Feature Importance (300 DPI)",
        "spiking_feature_importance.png",
        color="#f59e0b",
    )
    plot_feature_importance(
        metrics["purity_scorer"]["feature_importances"],
        f"Deployed Purity Score ({metrics['purity_scorer']['selected_model']}) Feature Importance",
        "score_feature_importance.png",
        color="#10b981",
    )
    plot_purity_ablation()
    plot_predicted_vs_actual(metrics)
    plot_spiking_noise_robustness()
    plot_ocr_before_after()
    plot_updated_architecture()
    export_ui_screenshot_300dpi()
    print(f"Generated all 300-DPI evaluation figures in {ARTIFACTS_DIR} and {FIG300_DIR}")


if __name__ == "__main__":
    main()

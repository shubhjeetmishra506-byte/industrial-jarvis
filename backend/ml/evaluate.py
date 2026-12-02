from pathlib import Path
from typing import Any, Dict, Optional


def evaluate_classification_model(
    model: Any,
    x_test: Any,
    y_test: Any,
    plots_dir: Optional[Path] = None,
) -> Dict[str, Any]:
    """Compute held-out classification metrics and optionally plot confusion matrix."""
    from sklearn.metrics import (
        accuracy_score,
        confusion_matrix,
        f1_score,
        precision_score,
        recall_score,
    )

    if len(y_test) == 0 or y_test.nunique() < 2:
        return {
            "status": "skipped",
            "reason": "Held-out test set lacks at least two failure classes.",
        }

    preds = model.predict(x_test)
    cm = confusion_matrix(y_test, preds)

    metrics = {
        "status": "evaluated",
        "test_samples": int(len(y_test)),
        "accuracy": round(float(accuracy_score(y_test, preds)), 4),
        "precision": round(float(precision_score(y_test, preds, zero_division=0)), 4),
        "recall": round(float(recall_score(y_test, preds, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y_test, preds, zero_division=0)), 4),
        "confusion_matrix": cm.tolist(),
    }

    if plots_dir is not None:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        import numpy as np

        plots_path = Path(plots_dir)
        plots_path.mkdir(parents=True, exist_ok=True)
        fig, ax = plt.subplots(figsize=(4.5, 4.0))
        im = ax.imshow(cm, cmap="Blues")
        ax.set_xticks([0, 1])
        ax.set_yticks([0, 1])
        ax.set_xticklabels(["Pred Healthy (0)", "Pred High-Risk (1)"], fontsize=8)
        ax.set_yticklabels(["Actual Healthy (0)", "Actual High-Risk (1)"], fontsize=8)
        for i in range(cm.shape[0]):
            for j in range(cm.shape[1]):
                ax.text(j, i, str(int(cm[i, j])), ha="center", va="center", fontsize=11)
        fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
        ax.set_title("Failure-Risk Confusion Matrix (Test Group)")
        fig.tight_layout()
        cm_file = plots_path / "confusion_matrix.png"
        fig.savefig(cm_file, dpi=140)
        plt.close(fig)
        metrics["confusion_matrix_plot"] = str(cm_file)

    return metrics


def evaluate_rul_regression_model(
    model: Any,
    x_test: Any,
    y_test: Any,
    plots_dir: Optional[Path] = None,
) -> Dict[str, Any]:
    """Compute held-out MAE and RMSE for Remaining Useful Life regression."""
    import numpy as np
    from sklearn.metrics import mean_absolute_error, root_mean_squared_error

    valid_mask = y_test.notna()
    if int(valid_mask.sum()) < 10:
        return {
            "status": "skipped",
            "reason": "Insufficient non-null RUL ground-truth labels in held-out test set.",
        }

    x_eval = x_test.loc[valid_mask]
    y_eval = y_test.loc[valid_mask].astype(float)
    preds = np.clip(model.predict(x_eval), 0.0, None)

    mae = float(mean_absolute_error(y_eval, preds))
    rmse = float(root_mean_squared_error(y_eval, preds))

    metrics: Dict[str, Any] = {
        "status": "evaluated",
        "test_samples": int(len(y_eval)),
        "mae": round(mae, 3),
        "rmse": round(rmse, 3),
    }

    if plots_dir is not None:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt

        plots_path = Path(plots_dir)
        plots_path.mkdir(parents=True, exist_ok=True)

        fig, ax = plt.subplots(figsize=(5.5, 4.2))
        ax.scatter(y_eval, preds, alpha=0.45, s=16, color="#0EA5E9", edgecolors="none")
        max_val = float(max(y_eval.max(), preds.max(), 1.0))
        ax.plot([0, max_val], [0, max_val], "r--", linewidth=1.2, label="Ideal y = x")
        ax.set_xlabel("Actual RUL")
        ax.set_ylabel("Predicted RUL")
        ax.set_title(f"RUL Predicted vs Actual (MAE={mae:.2f}, RMSE={rmse:.2f})")
        ax.legend(fontsize=8)
        ax.grid(alpha=0.25)
        fig.tight_layout()
        scatter_file = plots_path / "rul_predicted_vs_actual.png"
        fig.savefig(scatter_file, dpi=140)
        plt.close(fig)
        metrics["rul_scatter_plot"] = str(scatter_file)

    return metrics


def evaluate_anomaly_detector(model: Any, x_test: Any) -> Dict[str, Any]:
    """Summarize held-out anomaly detection flag rate and score distribution."""
    import numpy as np

    raw_preds = model.predict(x_test)  # -1 = anomaly, 1 = normal
    scores = model.decision_function(x_test)
    anomaly_count = int((raw_preds == -1).sum())
    total = max(1, int(len(raw_preds)))

    return {
        "status": "evaluated",
        "test_samples": total,
        "flagged_anomalies": anomaly_count,
        "anomaly_rate_pct": round(anomaly_count / total * 100.0, 2),
        "score_p05": round(float(np.percentile(scores, 5)), 4),
        "score_median": round(float(np.median(scores)), 4),
    }

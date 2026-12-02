import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.services.maintenance_engine import evaluate_telemetry_health
from ml import ML_PACKAGE_VERSION, MODEL_LIMITATIONS
from ml.datasets import DATASET_FEATURE_MISMATCH_REPORT
from ml.features import ENGINEERED_FEATURE_COLUMNS, engineer_sensor_features
from ml.preprocessing import sanitize_sensor_dataframe


def _trusted_artifact_dir() -> Path:
    base = Path(__file__).resolve().parent.parent
    configured = Path(settings.ML_MODEL_DIR)
    resolved = configured if configured.is_absolute() else (base / configured)
    return resolved.resolve()


@lru_cache(maxsize=1)
def load_active_ml_bundle() -> Optional[Dict[str, Any]]:
    """
    Load the trained scikit-learn bundle strictly from the trusted configured
    ML_MODEL_DIR. Returns None if no trained bundle exists or ML libs are absent.
    """
    bundle_path = _trusted_artifact_dir() / "jarvis_ml_bundle.joblib"
    if not bundle_path.exists():
        return None
    try:
        import joblib  # type: ignore

        return joblib.load(bundle_path)
    except Exception:
        return None


def get_model_status_metadata() -> Dict[str, Any]:
    artifact_dir = _trusted_artifact_dir()
    report_path = artifact_dir / "evaluation_report.json"
    bundle = load_active_ml_bundle()

    evaluation_report: Optional[Dict[str, Any]] = None
    if report_path.exists():
        try:
            evaluation_report = json.loads(report_path.read_text(encoding="utf-8"))
        except Exception:
            evaluation_report = None

    return {
        "trained_model_loaded": bundle is not None,
        "inference_mode": "ml_model" if bundle is not None else "calibrated_fallback",
        "model_name": (
            evaluation_report.get("model_name") if evaluation_report else "jarvis-hybrid-rul"
        ),
        "model_version": (
            bundle.get("model_version") if bundle else ML_PACKAGE_VERSION
        ),
        "training_dataset": (
            bundle.get("dataset_name") if bundle else "Not trained yet (using calibrated baseline)"
        ),
        "trained_on_simulated_data": (
            bool(bundle.get("is_simulated")) if bundle else True
        ),
        "recorded_evaluation_metrics": (
            {
                "anomaly_detection": evaluation_report.get("anomaly_detection"),
                "failure_classification": evaluation_report.get("failure_classification"),
                "rul_regression": evaluation_report.get("rul_regression"),
            }
            if evaluation_report
            else None
        ),
        "feature_mismatch_notes": DATASET_FEATURE_MISMATCH_REPORT,
        "model_limitations": MODEL_LIMITATIONS,
        "disclaimer": (
            "Predictive outputs estimate probabilistic failure risk only and never guarantee failure timing."
        ),
    }


def run_ml_prediction(
    *,
    temperature_c: float,
    vibration_mm_s: float,
    pressure_bar: float,
    rpm: int,
    current_amps: float,
    zone: str = "CNC Machining",
    is_simulated: bool = False,
    history_window: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Evaluate a 5-sensor factory snapshot using the trained scikit-learn bundle
    (Anomaly Detector + Classifier + RUL Regressor when available), supplemented
    by domain-calibrated component health scoring.
    """
    calibrated = evaluate_telemetry_health(
        temperature_c=temperature_c,
        vibration_mm_s=vibration_mm_s,
        pressure_bar=pressure_bar,
        rpm=rpm,
        current_amps=current_amps,
        zone=zone,
        max_temp=settings.MAX_TEMPERATURE_C,
        max_vib=settings.MAX_VIBRATION_MM_S,
        max_press=settings.MAX_PRESSURE_BAR,
        max_amps=settings.MAX_CURRENT_AMPS,
    )

    bundle = load_active_ml_bundle()
    if bundle is not None:
        try:
            import pandas as pd  # type: ignore

            rows = list(history_window or [])
            rows.append(
                {
                    "unit_id": "API-EVAL",
                    "cycle": len(rows) + 1,
                    "temperature_c": temperature_c,
                    "vibration_mm_s": vibration_mm_s,
                    "pressure_bar": pressure_bar,
                    "rpm": rpm,
                    "current_amps": current_amps,
                }
            )
            df = pd.DataFrame(rows)
            df = sanitize_sensor_dataframe(df)
            featured = engineer_sensor_features(df)
            x_latest = featured[ENGINEERED_FEATURE_COLUMNS].iloc[[-1]]

            anomaly_pipe = bundle["anomaly_pipeline"]
            anomaly_pred = int(anomaly_pipe.predict(x_latest)[0])
            anomaly_score = round(float(anomaly_pipe.decision_function(x_latest)[0]), 4)
            is_anomaly = anomaly_pred == -1

            classifier_prob: Optional[float] = None
            classifier_pipe = bundle.get("classifier_pipeline")
            if classifier_pipe is not None:
                probs = classifier_pipe.predict_proba(x_latest)[0]
                classifier_prob = round(float(probs[-1]) * 100.0, 2)

            predicted_rul: Optional[int] = None
            rul_pipe = bundle.get("rul_pipeline")
            if rul_pipe is not None:
                predicted_rul = max(1, int(round(float(rul_pipe.predict(x_latest)[0]))))

            return {
                "inference_mode": "ml_model",
                "trained_model_loaded": True,
                "model_name": "jarvis-scikit-learn-suite",
                "model_version": str(bundle.get("model_version", ML_PACKAGE_VERSION)),
                "training_dataset": str(bundle.get("dataset_name", "unknown")),
                "health_score": calibrated.health_score,
                "component_scores": {
                    "thermal": calibrated.thermal_score,
                    "vibration": calibrated.vibration_score,
                    "pressure": calibrated.pressure_score,
                    "electrical": calibrated.electrical_score,
                },
                "status": calibrated.status,
                "failure_risk_pct": (
                    classifier_prob if classifier_prob is not None else calibrated.failure_risk_30d
                ),
                "classifier_failure_prob_pct": classifier_prob,
                "estimated_rul_hours": (
                    predicted_rul if predicted_rul is not None else calibrated.rul_hours
                ),
                "is_anomaly": is_anomaly,
                "anomaly_score": anomaly_score,
                "active_breaches": calibrated.breaches,
                "primary_failure_mode": calibrated.primary_failure_mode,
                "recommended_action": calibrated.recommended_action,
                "is_simulated": is_simulated,
                "simulation_notice": (
                    "Demo/simulated telemetry prediction — does not represent real factory measurement."
                    if is_simulated
                    else None
                ),
                "model_limitations": MODEL_LIMITATIONS,
                "disclaimer": "Probabilistic predictive estimate only; does not guarantee failure prediction.",
            }
        except Exception:
            pass

    # Transparent calibrated baseline fallback when .joblib artifacts are absent
    is_anomaly_fallback = calibrated.status == "High Risk" or len(calibrated.breaches) >= 2
    return {
        "inference_mode": "calibrated_fallback",
        "trained_model_loaded": False,
        "model_name": calibrated.model_name,
        "model_version": calibrated.model_version,
        "training_dataset": "Calibrated physical threshold baseline (no .joblib bundle loaded)",
        "health_score": calibrated.health_score,
        "component_scores": {
            "thermal": calibrated.thermal_score,
            "vibration": calibrated.vibration_score,
            "pressure": calibrated.pressure_score,
            "electrical": calibrated.electrical_score,
        },
        "status": calibrated.status,
        "failure_risk_pct": calibrated.failure_risk_30d,
        "classifier_failure_prob_pct": None,
        "estimated_rul_hours": calibrated.rul_hours,
        "is_anomaly": is_anomaly_fallback,
        "anomaly_score": round((calibrated.health_score - 65.0) / 100.0, 4),
        "active_breaches": calibrated.breaches,
        "primary_failure_mode": calibrated.primary_failure_mode,
        "recommended_action": calibrated.recommended_action,
        "is_simulated": is_simulated,
        "simulation_notice": (
            "Demo/simulated telemetry prediction — does not represent real factory measurement."
            if is_simulated
            else None
        ),
        "model_limitations": MODEL_LIMITATIONS,
        "disclaimer": "Probabilistic predictive estimate only; does not guarantee failure prediction.",
    }

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

from ml import ML_PACKAGE_VERSION, MODEL_LIMITATIONS
from ml.datasets import (
    DatasetBundle,
    generate_synthetic_demo_dataset,
    load_cmapss_fd001,
    load_factory_csv,
)
from ml.eda import run_exploratory_data_analysis
from ml.evaluate import (
    evaluate_anomaly_detector,
    evaluate_classification_model,
    evaluate_rul_regression_model,
)
from ml.features import ENGINEERED_FEATURE_COLUMNS, engineer_sensor_features
from ml.health_scoring import score_dataframe_health
from ml.preprocessing import build_numeric_preprocessor, sanitize_sensor_dataframe, split_by_unit_id


def train_and_evaluate_pipeline(
    bundle: DatasetBundle,
    artifact_dir: Path,
    plots_dir: Path,
    random_state: int = 42,
) -> Dict[str, Any]:
    """
    Execute leak-free end-to-end training & evaluation:
    1. Sanitize impossible physical outliers -> NaN
    2. Split strictly by unit_id BEFORE fitting any imputer, scaler, or model
    3. Engineer timeline-isolated features per unit
    4. Run EDA & save Matplotlib plots
    5. Train IsolationForest anomaly detector (always available)
    6. Train RandomForestClassifier ONLY if suitable failure labels exist
    7. Train HistGradientBoostingRegressor ONLY if suitable RUL labels exist
    8. Persist joblib bundle & real held-out evaluation report JSON
    """
    import joblib
    from sklearn.ensemble import HistGradientBoostingRegressor, IsolationForest, RandomForestClassifier
    from sklearn.pipeline import Pipeline

    artifact_path = Path(artifact_dir)
    artifact_path.mkdir(parents=True, exist_ok=True)
    plots_path = Path(plots_dir)
    plots_path.mkdir(parents=True, exist_ok=True)

    sanitized_df = sanitize_sensor_dataframe(bundle.dataframe)
    eda_summary = run_exploratory_data_analysis(sanitized_df, plots_path / "eda")

    # Anti-leakage: split unit timelines BEFORE computing cross-dataset statistics
    raw_train_df, raw_test_df = split_by_unit_id(
        sanitized_df, test_size=0.2, random_state=random_state
    )

    train_featured = engineer_sensor_features(raw_train_df)
    test_featured = engineer_sensor_features(raw_test_df)

    x_train = train_featured[ENGINEERED_FEATURE_COLUMNS]
    x_test = test_featured[ENGINEERED_FEATURE_COLUMNS]

    # Calibrated health scoring overview on test group
    health_eval = score_dataframe_health(raw_test_df)

    # 1. Anomaly detector (IsolationForest) trained on healthy baseline if labeled
    if bundle.has_failure_labels:
        healthy_mask = train_featured["failure_label"] == 0
        x_anomaly_train = x_train.loc[healthy_mask] if int(healthy_mask.sum()) >= 20 else x_train
    else:
        x_anomaly_train = x_train

    anomaly_pipeline = Pipeline(
        steps=[
            ("preprocessor", build_numeric_preprocessor()),
            (
                "detector",
                IsolationForest(
                    n_estimators=150,
                    contamination=0.08,
                    random_state=random_state,
                ),
            ),
        ]
    )
    anomaly_pipeline.fit(x_anomaly_train)
    anomaly_metrics = evaluate_anomaly_detector(anomaly_pipeline, x_test)

    # 2. Failure-risk classifier (strictly gated on suitable labels)
    classifier_pipeline = None
    if bundle.has_failure_labels and train_featured["failure_label"].nunique() >= 2:
        classifier_pipeline = Pipeline(
            steps=[
                ("preprocessor", build_numeric_preprocessor()),
                (
                    "classifier",
                    RandomForestClassifier(
                        n_estimators=200,
                        max_depth=12,
                        class_weight="balanced",
                        random_state=random_state,
                        n_jobs=-1,
                    ),
                ),
            ]
        )
        classifier_pipeline.fit(x_train, train_featured["failure_label"].astype(int))
        classification_metrics = evaluate_classification_model(
            classifier_pipeline,
            x_test,
            test_featured["failure_label"].astype(int),
            plots_dir=plots_path / "evaluation",
        )
    else:
        classification_metrics = {
            "status": "skipped",
            "reason": "No suitable labeled failure_label target (>=2 classes) in dataset.",
        }

    # 3. Remaining Useful Life (RUL) regressor (strictly gated on suitable RUL labels)
    rul_pipeline = None
    if bundle.has_rul_labels:
        valid_rul_train = train_featured["rul_hours"].notna()
        rul_pipeline = Pipeline(
            steps=[
                ("preprocessor", build_numeric_preprocessor()),
                (
                    "regressor",
                    HistGradientBoostingRegressor(
                        max_iter=200,
                        max_depth=6,
                        learning_rate=0.06,
                        random_state=random_state,
                    ),
                ),
            ]
        )
        rul_pipeline.fit(
            x_train.loc[valid_rul_train],
            train_featured.loc[valid_rul_train, "rul_hours"].astype(float),
        )
        rul_metrics = evaluate_rul_regression_model(
            rul_pipeline,
            x_test,
            test_featured["rul_hours"],
            plots_dir=plots_path / "evaluation",
        )
    else:
        rul_metrics = {
            "status": "skipped",
            "reason": "No suitable continuous rul_hours target labels in dataset.",
        }

    trained_at = datetime.now(timezone.utc).isoformat()
    report: Dict[str, Any] = {
        "model_name": "jarvis-scikit-learn-suite",
        "model_version": ML_PACKAGE_VERSION,
        "trained_at": trained_at,
        "dataset_name": bundle.dataset_name,
        "is_simulated": bundle.is_simulated,
        "split_strategy": "GroupShuffleSplit(groups=unit_id, test_size=0.2)",
        "train_rows": int(len(train_featured)),
        "test_rows": int(len(test_featured)),
        "train_units": int(raw_train_df["unit_id"].nunique()),
        "test_units": int(raw_test_df["unit_id"].nunique()),
        "feature_columns": ENGINEERED_FEATURE_COLUMNS,
        "eda_summary": eda_summary,
        "test_mean_calibrated_health_score": round(float(health_eval["health_score"].mean()), 2),
        "anomaly_detection": anomaly_metrics,
        "failure_classification": classification_metrics,
        "rul_regression": rul_metrics,
        "feature_mismatch_notes": bundle.feature_mismatch_notes,
        "model_limitations": MODEL_LIMITATIONS,
        "disclaimer": (
            "Metrics reflect performance strictly on the held-out test group of the loaded dataset. "
            "Simulated or cross-domain turbofan metrics do not represent real factory machine accuracy."
        ),
    }

    bundle_payload = {
        "model_version": ML_PACKAGE_VERSION,
        "trained_at": trained_at,
        "dataset_name": bundle.dataset_name,
        "is_simulated": bundle.is_simulated,
        "feature_columns": ENGINEERED_FEATURE_COLUMNS,
        "anomaly_pipeline": anomaly_pipeline,
        "classifier_pipeline": classifier_pipeline,
        "rul_pipeline": rul_pipeline,
    }
    joblib.dump(bundle_payload, artifact_path / "jarvis_ml_bundle.joblib")

    report_file = artifact_path / "evaluation_report.json"
    report_file.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main(argv: Optional[list[str]] = None) -> None:
    parser = argparse.ArgumentParser(description="Train Industrial JARVIS predictive maintenance models.")
    parser.add_argument(
        "--dataset-type",
        choices=["cmapss", "factory_csv", "synthetic_demo"],
        default="synthetic_demo",
        help="Input dataset source.",
    )
    parser.add_argument("--data-dir", default="ml/data/cmapss", help="Directory for NASA C-MAPSS txt files.")
    parser.add_argument("--subset", default="FD001", help="C-MAPSS subset (FD001..FD004).")
    parser.add_argument("--csv-path", default="", help="Path to factory telemetry CSV when dataset-type=factory_csv.")
    parser.add_argument("--is-simulated-csv", action="store_true", help="Mark factory CSV rows as simulated.")
    parser.add_argument("--artifact-dir", default="ml/artifacts", help="Directory for trained artifacts.")
    parser.add_argument("--plots-dir", default="ml/reports", help="Directory for Matplotlib EDA/eval plots.")
    args = parser.parse_args(argv)

    if args.dataset_type == "cmapss":
        bundle = load_cmapss_fd001(Path(args.data_dir), subset=args.subset)
    elif args.dataset_type == "factory_csv":
        if not args.csv_path:
            raise ValueError("--csv-path is required when --dataset-type=factory_csv")
        bundle = load_factory_csv(Path(args.csv_path), is_simulated=args.is_simulated_csv)
    else:
        bundle = generate_synthetic_demo_dataset()

    report = train_and_evaluate_pipeline(
        bundle=bundle,
        artifact_dir=Path(args.artifact_dir),
        plots_dir=Path(args.plots_dir),
    )
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()

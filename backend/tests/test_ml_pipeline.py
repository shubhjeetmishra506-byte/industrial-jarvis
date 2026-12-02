import importlib.util
from pathlib import Path
import tempfile
import unittest

from ml import FACTORY_SENSOR_COLUMNS, MODEL_LIMITATIONS
from ml.datasets import DATASET_FEATURE_MISMATCH_REPORT
from ml.features import ENGINEERED_FEATURE_COLUMNS
from ml.preprocessing import PHYSICAL_SENSOR_BOUNDS

HAS_ML_STACK = all(
    importlib.util.find_spec(pkg) is not None
    for pkg in ("numpy", "pandas", "sklearn", "matplotlib", "joblib")
)


class TestMLContracts(unittest.TestCase):
    def test_canonical_five_factory_sensors_defined(self) -> None:
        self.assertEqual(
            FACTORY_SENSOR_COLUMNS,
            ["temperature_c", "vibration_mm_s", "pressure_bar", "rpm", "current_amps"],
        )
        for col in FACTORY_SENSOR_COLUMNS:
            self.assertIn(col, ENGINEERED_FEATURE_COLUMNS)
            self.assertIn(col, PHYSICAL_SENSOR_BOUNDS)

    def test_cmapss_feature_mismatch_and_limitations_documented(self) -> None:
        missing_channels = DATASET_FEATURE_MISMATCH_REPORT["missing_or_mismatched_channels"]
        self.assertIn("vibration_mm_s", missing_channels)
        self.assertIn("current_amps", missing_channels)
        self.assertTrue(any("never guaranteed" in note.lower() for note in MODEL_LIMITATIONS))


@unittest.skipUnless(HAS_ML_STACK, "numpy/pandas/scikit-learn/matplotlib/joblib not installed in runtime")
class TestMLTrainingPipeline(unittest.TestCase):
    def test_group_split_prevents_leakage_and_trains_honestly(self) -> None:
        from ml.datasets import generate_synthetic_demo_dataset
        from ml.preprocessing import split_by_unit_id
        from ml.train import train_and_evaluate_pipeline

        bundle = generate_synthetic_demo_dataset(n_units=20, min_cycles=40, max_cycles=70, seed=7)
        train_df, test_df = split_by_unit_id(bundle.dataframe, test_size=0.25, random_state=7)
        self.assertEqual(set(train_df["unit_id"]).intersection(set(test_df["unit_id"])), set())

        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            report = train_and_evaluate_pipeline(
                bundle=bundle,
                artifact_dir=tmp_path / "artifacts",
                plots_dir=tmp_path / "reports",
            )
            self.assertTrue(report["is_simulated"])
            self.assertEqual(report["failure_classification"]["status"], "evaluated")
            self.assertIn("confusion_matrix", report["failure_classification"])
            self.assertEqual(report["rul_regression"]["status"], "evaluated")
            self.assertIn("mae", report["rul_regression"])
            self.assertIn("rmse", report["rul_regression"])
            self.assertTrue((tmp_path / "artifacts" / "jarvis_ml_bundle.joblib").exists())

    def test_unlabeled_dataset_skips_supervised_models(self) -> None:
        from ml.datasets import generate_synthetic_demo_dataset
        from ml.train import train_and_evaluate_pipeline

        bundle = generate_synthetic_demo_dataset(
            n_units=15, min_cycles=35, max_cycles=55, seed=11, include_labels=False
        )
        self.assertFalse(bundle.has_failure_labels)
        self.assertFalse(bundle.has_rul_labels)

        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            report = train_and_evaluate_pipeline(
                bundle=bundle,
                artifact_dir=tmp_path / "artifacts",
                plots_dir=tmp_path / "reports",
            )
            self.assertEqual(report["anomaly_detection"]["status"], "evaluated")
            self.assertEqual(report["failure_classification"]["status"], "skipped")
            self.assertEqual(report["rul_regression"]["status"], "skipped")


if __name__ == "__main__":
    unittest.main()

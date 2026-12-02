from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Optional

from ml import FACTORY_SENSOR_COLUMNS

CMAPSS_COLUMNS = (
    ["unit_id", "cycle", "op_setting_1", "op_setting_2", "op_setting_3"]
    + [f"sensor_{i}" for i in range(1, 22)]
)

DATASET_FEATURE_MISMATCH_REPORT: Dict[str, Any] = {
    "reference_dataset": "NASA C-MAPSS (Commercial Modular Aero-Propulsion System Simulation, FD001-FD004)",
    "factory_sensors": FACTORY_SENSOR_COLUMNS,
    "mapped_channels": {
        "temperature_c": "Mapped from C-MAPSS sensor_3 / sensor_4 (HPC/LPT gas temperature degR -> degC proxy).",
        "pressure_bar": "Mapped from C-MAPSS sensor_7 / sensor_11 (HPC total/static pressure psia -> bar proxy).",
        "rpm": "Mapped from C-MAPSS sensor_8 (physical fan speed rpm).",
    },
    "missing_or_mismatched_channels": {
        "vibration_mm_s": (
            "NOT PRESENT in NASA C-MAPSS. Turbofan gas-path simulations do not record RMS shaft vibration (mm/s). "
            "Left NaN for pipeline imputation or substituted only via non-equivalent fan-speed residual proxies during cross-domain benchmarks."
        ),
        "current_amps": (
            "NOT PRESENT in NASA C-MAPSS. Jet engines have no electric drive motor current. "
            "Left NaN for pipeline imputation unless trained on real factory electrical telemetry."
        ),
    },
    "engineering_conclusion": (
        "Models trained on NASA C-MAPSS validate sequence degradation modeling and RUL pipeline mechanics, "
        "but must be retrained/calibrated on actual plant telemetry before governing production CNC, press, or robotics assets."
    ),
}


@dataclass
class DatasetBundle:
    dataframe: Any
    dataset_name: str
    is_simulated: bool
    has_failure_labels: bool
    has_rul_labels: bool
    feature_mismatch_notes: Dict[str, Any]


def inspect_label_availability(df: Any) -> tuple[bool, bool]:
    """Verify strictly whether suitable failure classification and RUL regression labels exist."""
    has_failure = False
    has_rul = False

    if "failure_label" in df.columns:
        valid_labels = df["failure_label"].dropna()
        if len(valid_labels) >= 20 and valid_labels.nunique() >= 2:
            has_failure = True

    if "rul_hours" in df.columns:
        valid_rul = df["rul_hours"].dropna()
        if len(valid_rul) >= 20 and float(valid_rul.std()) > 0.0:
            has_rul = True

    return has_failure, has_rul


def load_cmapss_fd001(
    data_dir: Path,
    subset: str = "FD001",
    failure_horizon_cycles: int = 30,
    rul_cap: int = 125,
) -> DatasetBundle:
    """
    Load NASA C-MAPSS turbofan degradation dataset (train_<subset>.txt).
    Maps gas-path temperature, pressure, and fan RPM to factory schema while
    honestly leaving unavailable channels (vibration_mm_s, current_amps) as NaN
    for missing-value handling rather than fabricating false real-world measurements.
    """
    import numpy as np
    import pandas as pd

    train_path = Path(data_dir) / f"train_{subset}.txt"
    if not train_path.exists():
        raise FileNotFoundError(
            f"NASA C-MAPSS file not found at {train_path}. "
            "Download CMAPSSData.zip and extract train_FD001.txt into this directory."
        )

    raw = pd.read_csv(train_path, sep=r"\s+", header=None, names=CMAPSS_COLUMNS)
    max_cycle = raw.groupby("unit_id")["cycle"].transform("max")
    raw_rul = (max_cycle - raw["cycle"]).clip(upper=rul_cap)

    mapped = pd.DataFrame(
        {
            "unit_id": raw["unit_id"].astype(str),
            "cycle": raw["cycle"].astype(int),
            # Convert Rankine to Celsius: (degR - 491.67) * 5/9
            "temperature_c": (raw["sensor_3"] - 491.67) * (5.0 / 9.0),
            # Absent in C-MAPSS -> preserved as NaN to verify missing-value pipeline honestly
            "vibration_mm_s": np.nan,
            # Convert psia to bar: psia * 0.0689476
            "pressure_bar": raw["sensor_7"] * 0.0689476,
            "rpm": raw["sensor_8"].round().astype(int),
            # Absent in C-MAPSS -> preserved as NaN
            "current_amps": np.nan,
            "rul_hours": raw_rul.astype(float),
            "failure_label": (raw_rul <= failure_horizon_cycles).astype(int),
            "is_simulated": True,
            "data_source": f"nasa_cmapss_{subset.lower()}",
        }
    )

    has_failure, has_rul = inspect_label_availability(mapped)
    return DatasetBundle(
        dataframe=mapped,
        dataset_name=f"NASA C-MAPSS {subset}",
        is_simulated=True,
        has_failure_labels=has_failure,
        has_rul_labels=has_rul,
        feature_mismatch_notes=DATASET_FEATURE_MISMATCH_REPORT,
    )


def load_factory_csv(csv_path: Path, is_simulated: bool = False) -> DatasetBundle:
    """Load factory telemetry CSV containing the 5 standard sensors and optional labels."""
    import pandas as pd

    df = pd.read_csv(csv_path)
    required = ["unit_id", *FACTORY_SENSOR_COLUMNS]
    missing_cols = [c for c in required if c not in df.columns]
    if missing_cols:
        raise ValueError(f"Factory CSV is missing required columns: {missing_cols}")

    if "cycle" not in df.columns:
        if "timestamp" in df.columns:
            df = df.sort_values(["unit_id", "timestamp"]).copy()
        df["cycle"] = df.groupby("unit_id").cumcount() + 1

    df["unit_id"] = df["unit_id"].astype(str)
    df["is_simulated"] = bool(is_simulated)
    has_failure, has_rul = inspect_label_availability(df)

    return DatasetBundle(
        dataframe=df,
        dataset_name=f"Factory Telemetry ({Path(csv_path).name})",
        is_simulated=is_simulated,
        has_failure_labels=has_failure,
        has_rul_labels=has_rul,
        feature_mismatch_notes={
            "reference_dataset": Path(csv_path).name,
            "factory_sensors": FACTORY_SENSOR_COLUMNS,
            "note": "Native 5-channel factory sensor schema.",
        },
    )


def generate_synthetic_demo_dataset(
    n_units: int = 40,
    min_cycles: int = 60,
    max_cycles: int = 120,
    seed: int = 42,
    include_labels: bool = True,
) -> DatasetBundle:
    """
    Generate clearly labeled synthetic demo degradation trajectories for
    end-to-end pipeline verification when external datasets are unavailable.
    Never represents real factory measurements.
    """
    import numpy as np
    import pandas as pd

    rng = np.random.default_rng(seed)
    rows = []

    for unit_idx in range(1, n_units + 1):
        total_cycles = int(rng.integers(min_cycles, max_cycles + 1))
        degradation_onset = int(total_cycles * rng.uniform(0.45, 0.7))
        base_temp = rng.uniform(54.0, 64.0)
        base_vib = rng.uniform(1.2, 2.0)
        base_press = rng.uniform(108.0, 145.0)
        base_rpm = int(rng.integers(1600, 4400))
        base_amps = rng.uniform(29.0, 41.0)

        for cycle in range(1, total_cycles + 1):
            progress = max(0.0, (cycle - degradation_onset) / max(1, total_cycles - degradation_onset))
            wear = progress ** 1.7

            temp = base_temp + wear * 34.0 + rng.normal(0.0, 1.4)
            vib = max(0.2, base_vib + wear * 6.2 + rng.normal(0.0, 0.25))
            press = max(10.0, base_press + wear * 42.0 + rng.normal(0.0, 2.2))
            rpm = int(max(400, base_rpm - wear * 280 + rng.normal(0.0, 35.0)))
            amps = max(5.0, base_amps + wear * 27.0 + rng.normal(0.0, 1.3))

            # Inject 3% realistic missingness to test imputation pipeline
            if rng.random() < 0.03:
                vib = np.nan
            if rng.random() < 0.02:
                temp = np.nan

            rul = float(total_cycles - cycle) * 8.0
            row: Dict[str, Any] = {
                "unit_id": f"SIM-UNIT-{unit_idx:03d}",
                "cycle": cycle,
                "temperature_c": round(float(temp), 2) if not np.isnan(temp) else np.nan,
                "vibration_mm_s": round(float(vib), 3) if not np.isnan(vib) else np.nan,
                "pressure_bar": round(float(press), 2),
                "rpm": rpm,
                "current_amps": round(float(amps), 2),
                "is_simulated": True,
                "data_source": "synthetic_demo_benchmark",
            }
            if include_labels:
                row["rul_hours"] = rul
                row["failure_label"] = 1 if rul <= 160.0 else 0
            rows.append(row)

    df = pd.DataFrame(rows)
    has_failure, has_rul = inspect_label_availability(df)
    return DatasetBundle(
        dataframe=df,
        dataset_name="Synthetic Demo Benchmark (Simulated Only)",
        is_simulated=True,
        has_failure_labels=has_failure,
        has_rul_labels=has_rul,
        feature_mismatch_notes={
            "reference_dataset": "Synthetic Degradation Generator",
            "factory_sensors": FACTORY_SENSOR_COLUMNS,
            "note": (
                "SIMULATED DEMO DATA ONLY: Generated solely to exercise missing-value imputation, "
                "group splitting, model training, and evaluation plots."
            ),
        },
    )

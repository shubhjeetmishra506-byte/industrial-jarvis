from typing import Any, List

from ml import FACTORY_SENSOR_COLUMNS

ENGINEERED_FEATURE_COLUMNS: List[str] = [
    *FACTORY_SENSOR_COLUMNS,
    "temp_roll_mean_5",
    "temp_roll_std_5",
    "vib_roll_mean_5",
    "vib_roll_std_5",
    "press_roll_mean_5",
    "current_roll_mean_5",
    "temp_delta_1",
    "vib_delta_1",
    "current_delta_1",
    "electro_mechanical_power_proxy",
    "vibration_per_krpm",
    "thermal_pressure_ratio",
]


def engineer_sensor_features(df: Any) -> Any:
    """
    Compute rolling dynamics, delta gradients, and cross-sensor interaction features
    strictly within each unit_id timeline (no cross-machine window leakage).
    """
    import numpy as np

    featured = df.copy()
    if "cycle" in featured.columns:
        featured = featured.sort_values(["unit_id", "cycle"]).reset_index(drop=True)

    # Forward-fill strictly within each unit's timeline before rolling statistics
    # (remaining all-NaN channels such as unavailable C-MAPSS vibration/current
    # stay NaN here and are handled cleanly by the training-fitted SimpleImputer).
    grp = featured.groupby("unit_id", sort=False)

    temp_seq = grp["temperature_c"].ffill()
    vib_seq = grp["vibration_mm_s"].ffill()
    press_seq = grp["pressure_bar"].ffill()
    rpm_seq = grp["rpm"].ffill()
    curr_seq = grp["current_amps"].ffill()

    featured["temp_roll_mean_5"] = temp_seq.groupby(featured["unit_id"]).transform(
        lambda s: s.rolling(window=5, min_periods=1).mean()
    )
    featured["temp_roll_std_5"] = temp_seq.groupby(featured["unit_id"]).transform(
        lambda s: s.rolling(window=5, min_periods=1).std().fillna(0.0)
    )
    featured["vib_roll_mean_5"] = vib_seq.groupby(featured["unit_id"]).transform(
        lambda s: s.rolling(window=5, min_periods=1).mean()
    )
    featured["vib_roll_std_5"] = vib_seq.groupby(featured["unit_id"]).transform(
        lambda s: s.rolling(window=5, min_periods=1).std().fillna(0.0)
    )
    featured["press_roll_mean_5"] = press_seq.groupby(featured["unit_id"]).transform(
        lambda s: s.rolling(window=5, min_periods=1).mean()
    )
    featured["current_roll_mean_5"] = curr_seq.groupby(featured["unit_id"]).transform(
        lambda s: s.rolling(window=5, min_periods=1).mean()
    )

    featured["temp_delta_1"] = temp_seq.groupby(featured["unit_id"]).diff().fillna(0.0)
    featured["vib_delta_1"] = vib_seq.groupby(featured["unit_id"]).diff().fillna(0.0)
    featured["current_delta_1"] = curr_seq.groupby(featured["unit_id"]).diff().fillna(0.0)

    featured["electro_mechanical_power_proxy"] = rpm_seq * curr_seq
    featured["vibration_per_krpm"] = vib_seq / np.maximum(rpm_seq / 1000.0, 0.1)
    featured["thermal_pressure_ratio"] = (temp_seq + 273.15) / np.maximum(press_seq, 1.0)

    return featured

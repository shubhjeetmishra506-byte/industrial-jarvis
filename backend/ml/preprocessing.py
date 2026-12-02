from typing import Any, Dict, Tuple

from ml import FACTORY_SENSOR_COLUMNS

PHYSICAL_SENSOR_BOUNDS: Dict[str, Tuple[float, float]] = {
    "temperature_c": (-40.0, 500.0),
    "vibration_mm_s": (0.0, 100.0),
    "pressure_bar": (0.0, 1000.0),
    "rpm": (0.0, 50000.0),
    "current_amps": (0.0, 1000.0),
}


def sanitize_sensor_dataframe(df: Any) -> Any:
    """
    Enforce physical sensor plausibility bounds by replacing impossible readings
    (e.g., negative vibration/current or extreme sensor dropouts) with NaN so the
    subsequent training-fitted imputer handles them cleanly without distortion.
    """
    import numpy as np

    cleaned = df.copy()
    for col, (low, high) in PHYSICAL_SENSOR_BOUNDS.items():
        if col in cleaned.columns:
            series = cleaned[col].astype(float)
            invalid_mask = (series < low) | (series > high)
            cleaned.loc[invalid_mask, col] = np.nan
    return cleaned


def split_by_unit_id(
    df: Any,
    test_size: float = 0.2,
    random_state: int = 42,
) -> Tuple[Any, Any]:
    """
    Perform strict group-aware train/test splitting by unit_id (machine/engine).
    Prevents time-series data leakage where adjacent cycles of the same asset
    appear in both training and evaluation sets.
    """
    from sklearn.model_selection import GroupShuffleSplit

    if "unit_id" not in df.columns:
        raise ValueError("DataFrame must include 'unit_id' for leak-free group splitting.")

    unique_units = df["unit_id"].nunique()
    if unique_units < 2:
        raise ValueError("At least 2 distinct units are required to perform a group train/test split.")

    splitter = GroupShuffleSplit(n_splits=1, test_size=test_size, random_state=random_state)
    train_idx, test_idx = next(splitter.split(df, groups=df["unit_id"]))
    train_df = df.iloc[train_idx].copy().reset_index(drop=True)
    test_df = df.iloc[test_idx].copy().reset_index(drop=True)

    overlap = set(train_df["unit_id"]).intersection(set(test_df["unit_id"]))
    if overlap:
        raise RuntimeError(f"Data leakage detected: overlapping units across split {overlap}")

    return train_df, test_df


def build_numeric_preprocessor():
    """
    Build a leak-safe Scikit-learn numeric preprocessing pipeline:
    1. Median imputation (learns medians strictly on training fold)
    2. Standard scaling (zero mean, unit variance)
    """
    from sklearn.impute import SimpleImputer
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import StandardScaler

    return Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median", keep_empty_features=True)),
            ("scaler", StandardScaler()),
        ]
    )


def summarize_missing_values(df: Any) -> Dict[str, float]:
    """Return missing-value percentage per core sensor column."""
    summary: Dict[str, float] = {}
    total = max(1, len(df))
    for col in FACTORY_SENSOR_COLUMNS:
        if col in df.columns:
            missing_pct = round(float(df[col].isna().sum()) / total * 100.0, 2)
            summary[col] = missing_pct
    return summary

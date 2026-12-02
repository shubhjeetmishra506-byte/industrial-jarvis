from typing import Any

from app.services.maintenance_engine import evaluate_telemetry_health


def score_dataframe_health(df: Any) -> Any:
    """
    Compute domain-calibrated 0-100 health scores and component sub-scores for a
    DataFrame of sensor telemetry rows. Missing values fall back to column medians
    or nominal baseline defaults solely for engineering health indexing.
    """
    import pandas as pd

    work = df.copy()
    medians = {
        "temperature_c": float(work["temperature_c"].median()) if work["temperature_c"].notna().any() else 60.0,
        "vibration_mm_s": float(work["vibration_mm_s"].median()) if work["vibration_mm_s"].notna().any() else 1.8,
        "pressure_bar": float(work["pressure_bar"].median()) if work["pressure_bar"].notna().any() else 120.0,
        "rpm": int(work["rpm"].median()) if work["rpm"].notna().any() else 3000,
        "current_amps": float(work["current_amps"].median()) if work["current_amps"].notna().any() else 35.0,
    }

    records = []
    for _, row in work.iterrows():
        temp = float(row["temperature_c"]) if pd.notna(row["temperature_c"]) else medians["temperature_c"]
        vib = float(row["vibration_mm_s"]) if pd.notna(row["vibration_mm_s"]) else medians["vibration_mm_s"]
        press = float(row["pressure_bar"]) if pd.notna(row["pressure_bar"]) else medians["pressure_bar"]
        rpm = int(row["rpm"]) if pd.notna(row["rpm"]) else medians["rpm"]
        amps = float(row["current_amps"]) if pd.notna(row["current_amps"]) else medians["current_amps"]
        zone = str(row.get("zone", "CNC Machining"))

        ev = evaluate_telemetry_health(
            temperature_c=temp,
            vibration_mm_s=vib,
            pressure_bar=press,
            rpm=rpm,
            current_amps=amps,
            zone=zone,
        )
        records.append(
            {
                "health_score": ev.health_score,
                "thermal_score": ev.thermal_score,
                "vibration_score": ev.vibration_score,
                "pressure_score": ev.pressure_score,
                "electrical_score": ev.electrical_score,
                "calibrated_status": ev.status,
            }
        )

    return pd.DataFrame(records)

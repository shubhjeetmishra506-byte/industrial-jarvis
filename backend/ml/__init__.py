"""
Industrial JARVIS — AI/ML Predictive Maintenance Package

Provides data loading (NASA C-MAPSS, factory CSV, labeled synthetic demo),
group-aware unit splitting (anti-leakage), missing-value imputation, feature
engineering, exploratory data analysis (Matplotlib), calibrated health scoring,
classification (when labeled), anomaly detection (IsolationForest), RUL regression
(when labeled), evaluation reporting, and FastAPI inference integration.
"""

ML_PACKAGE_VERSION = "2.4.0"

FACTORY_SENSOR_COLUMNS = [
    "temperature_c",
    "vibration_mm_s",
    "pressure_bar",
    "rpm",
    "current_amps",
]

MODEL_LIMITATIONS = [
    "Probabilistic predictive maintenance estimates only; failure prediction is never guaranteed.",
    "NASA C-MAPSS turbofan telemetry lacks native factory tri-axial vibration (mm/s) and motor current (A) channels.",
    "Synthetic demo bootstrap trajectories validate pipeline behavior only and do not represent real factory accuracy.",
    "Sudden mechanical shocks, operator error, or unmonitored power surges may not appear in prior sensor windows.",
    "All maintenance work orders generated from ML alerts still require authorized human review and approval.",
]

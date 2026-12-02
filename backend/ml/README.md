# Industrial JARVIS — AI/ML Predictive Maintenance Pipeline

## Implemented Pipeline Steps (`backend/ml/`)

1. **Data Preprocessing (`preprocessing.py`)**: Physical plausibility range sanitization (invalid spikes outside sensor bounds converted to `NaN` rather than corrupting scalers) and unit-grouped splitting (`GroupShuffleSplit` on `unit_id`) to prevent time-series leakage across cycles of the same machine.
2. **Missing-Value Handling (`preprocessing.py`, `features.py`)**: Per-unit chronological forward-fill for rolling windows followed by training-fold-only `SimpleImputer(strategy="median")` + `StandardScaler` inside Scikit-learn `Pipeline`s.
3. **Feature Engineering (`features.py`)**: Rolling mean/std (`window=5`), cycle-to-cycle rate deltas, electro-mechanical power proxy (`rpm * current_amps`), vibration per kRPM, and thermal-to-pressure ratio.
4. **Exploratory Data Analysis (`eda.py`)**: Summary statistics, missingness table, correlation matrix, and Matplotlib plots saved to `ml/reports/eda/` (`sensor_distributions.png`, `correlation_heatmap.png`, `degradation_trajectory.png`).
5. **Machine Health Scoring (`health_scoring.py`)**: Calibrated 0–100 composite and component sub-scores (`thermal`, `vibration`, `pressure`, `electrical`).
6. **Failure-Risk Classification (`train.py`)**: Conditional `RandomForestClassifier(class_weight="balanced")` trained only when `failure_label` exists with >= 2 classes.
7. **Anomaly Detection (`train.py`)**: `IsolationForest` fitted on healthy baseline rows (works both labeled and unlabeled).
8. **RUL Regression (`train.py`)**: Conditional `HistGradientBoostingRegressor` trained only when continuous `rul_hours` labels exist.
9. **Evaluation (`evaluate.py`)**: Real held-out unit metrics only (never invented): Accuracy, Precision, Recall, F1, Confusion Matrix + PNG heatmap; MAE and RMSE + predicted-vs-actual scatter PNG; saved to `ml/artifacts/evaluation_report.json`.

## Dataset Preparation & NASA C-MAPSS Feature Mismatch

### Option A — NASA C-MAPSS Turbofan Dataset (`FD001`–`FD004`)
1. Download the NASA C-MAPSS Turbofan Jet Engine Degradation Simulation dataset (`CMAPSSData.zip` from NASA Open Data / Kaggle) and extract `train_FD001.txt` into `backend/ml/data/cmapss/`.
2. Train and evaluate:
   ```bash
   cd backend
   python3 -m ml.train --dataset-type cmapss --data-dir ml/data/cmapss --subset FD001
   ```
3. **Critical Feature Mismatch Explanation**:
   - **Matched Channels**: Gas-path temperatures (`sensor_3`), HPC pressures (`sensor_7`), and fan speed (`sensor_8`) map to `temperature_c`, `pressure_bar`, and `rpm` proxies.
   - **Missing Channels**: NASA C-MAPSS **does not contain tri-axial RMS shaft vibration (`vibration_mm_s`) or electric motor current (`current_amps`)**. They are left as `NaN` for median imputation rather than faked. Consequently, C-MAPSS validates degradation sequence mechanics, **not** calibrated accuracy on CNC spindles, hydraulic presses, or assembly robots.

### Option B — Native 5-Sensor Factory Telemetry CSV
Prepare a CSV with columns `unit_id,timestamp,temperature_c,vibration_mm_s,pressure_bar,rpm,current_amps` (plus optional `failure_label` and `rul_hours`):
```bash
cd backend
python3 -m ml.train --dataset-type factory_csv --csv-path ml/data/my_factory_telemetry.csv
```

### Option C — Synthetic Demo Benchmark (Pipeline Verification Only)
```bash
cd backend
python3 -m ml.train --dataset-type synthetic_demo
```
*Note: Synthetic demo metrics validate code paths only and do not represent real factory machine measurements.*

## FastAPI Integration
- `POST /api/v1/predictions/ml-evaluate`: Accepts the 5 factory sensors (`temperature_c`, `vibration_mm_s`, `pressure_bar`, `rpm`, `current_amps`), loads the trusted `.joblib` bundle via `ml/inference.py` (or transparent calibrated fallback), and returns health sub-scores, anomaly flag, failure risk %, RUL estimate, `is_simulated` flag, and model limitations.
- `GET /api/v1/predictions/model-info`: Exposes active model version, training dataset provenance, real held-out evaluation metrics (or `"not trained"`), C-MAPSS mismatch notes, and limitations.

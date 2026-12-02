import csv
import io
import re
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Sequence, Tuple


MODEL_NAME = "jarvis-hybrid-rul"
MODEL_VERSION = "v2.4.0"

DEFAULT_THRESHOLDS = {
    "max_temperature_c": 85.0,
    "max_vibration_mm_s": 5.5,
    "max_pressure_bar": 175.0,
    "max_current_amps": 58.0,
}

SQL_INJECTION_OR_EXECUTION_PATTERNS = [
    re.compile(
        r"\b(select|insert|update|delete|drop|alter|truncate|create|grant|revoke)\b\s+.*\b(from|into|table|database|users|machines|audit_logs)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\b(exec|execute|pg_sleep|union\s+select|information_schema)\b", re.IGNORECASE),
    re.compile(r";\s*(drop|delete|update|insert|select)\b", re.IGNORECASE),
]

PHYSICAL_CONTROL_PATTERNS = [
    re.compile(
        r"\b(shut\s*down|turn\s*off|power\s*off|stop\s+the\s+machine|stop\s+spindle|start\s+spindle|emergency\s*stop|e-stop|actuate|override\s+plc|trip\s+breaker|increase\s+rpm|set\s+pressure|open\s+valve|close\s+valve)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"(मशीन\s*बंद|बंद\s*करो|स्पिंडल\s*रोको|मशीन\s*चलाओ|स्पीड\s*बढ़ाओ)",
        re.IGNORECASE,
    ),
]


def contains_forbidden_physical_control_intent(prompt: str) -> bool:
    for pattern in PHYSICAL_CONTROL_PATTERNS:
        if pattern.search(prompt):
            return True
    return False


@dataclass(frozen=True)
class HealthEvaluation:
    health_score: float
    thermal_score: float
    vibration_score: float
    pressure_score: float
    electrical_score: float
    failure_risk_30d: float
    failure_risk_7d: float
    failure_risk_90d: float
    rul_hours: int
    status: str
    breaches: List[str]
    primary_failure_mode: str
    recommended_action: str
    model_name: str = MODEL_NAME
    model_version: str = MODEL_VERSION
    evaluation_metadata: Dict[str, object] = field(default_factory=dict)


def evaluate_telemetry_health(
    temperature_c: float,
    vibration_mm_s: float,
    pressure_bar: float,
    rpm: int,
    current_amps: float,
    zone: str,
    max_temp: float = DEFAULT_THRESHOLDS["max_temperature_c"],
    max_vib: float = DEFAULT_THRESHOLDS["max_vibration_mm_s"],
    max_press: float = DEFAULT_THRESHOLDS["max_pressure_bar"],
    max_amps: float = DEFAULT_THRESHOLDS["max_current_amps"],
) -> HealthEvaluation:
    breaches: List[str] = []
    temp_penalty = 0.0
    vib_penalty = 0.0
    press_penalty = 0.0
    elec_penalty = 0.0

    if temperature_c > max_temp:
        over = temperature_c - max_temp
        temp_penalty = min(30.0, 10.0 + over * 1.4)
        breaches.append(f"Temperature {temperature_c:.1f} C exceeds {max_temp:.1f} C")
    elif temperature_c > max_temp * 0.88:
        temp_penalty = (temperature_c - max_temp * 0.88) * 0.7

    if vibration_mm_s > max_vib:
        over = vibration_mm_s - max_vib
        vib_penalty = min(35.0, 12.0 + over * 6.5)
        breaches.append(f"Vibration {vibration_mm_s:.2f} mm/s exceeds {max_vib:.2f} mm/s")
    elif vibration_mm_s > max_vib * 0.75:
        vib_penalty = (vibration_mm_s - max_vib * 0.75) * 3.0

    if pressure_bar > max_press:
        over = pressure_bar - max_press
        press_penalty = min(20.0, 6.0 + over * 0.6)
        breaches.append(f"Pressure {pressure_bar:.1f} bar exceeds {max_press:.1f} bar")

    if current_amps > max_amps:
        over = current_amps - max_amps
        elec_penalty = min(20.0, 8.0 + over * 1.1)
        breaches.append(f"Current {current_amps:.1f} A exceeds {max_amps:.1f} A")

    if rpm > 0 and rpm < 900:
        elec_penalty += 4.0

    total_penalty = temp_penalty + vib_penalty + press_penalty + elec_penalty
    health_score = round(max(12.0, min(99.5, 98.0 - total_penalty)), 1)
    thermal_score = round(max(10.0, min(100.0, 100.0 - temp_penalty * 2.5)), 1)
    vibration_score = round(max(10.0, min(100.0, 100.0 - vib_penalty * 2.3)), 1)
    pressure_score = round(max(10.0, min(100.0, 100.0 - press_penalty * 3.0)), 1)
    electrical_score = round(max(10.0, min(100.0, 100.0 - elec_penalty * 3.0)), 1)

    risk_30d = round(min(96.0, max(2.5, (100.0 - health_score) * 1.45)), 1)
    risk_7d = round(max(1.0, risk_30d * 0.42), 1)
    risk_90d = round(min(99.2, risk_30d * 1.35), 1)
    rul_hours = max(24, int(round((health_score / 100.0) ** 2.2 * 2200)))

    if health_score < 60.0 or risk_30d >= 65.0:
        status = "High Risk"
    elif health_score < 75.0 or risk_30d >= 30.0:
        status = "Attention"
    else:
        status = "Healthy"

    mode_by_zone = {
        "CNC Machining": "Spindle Bearing Outer-Race Spalling",
        "Stamping & Press": "Hydraulic Valve Seal Degradation & Cavitation",
        "Thermal & Turbines": "Impeller Blade Imbalance & Thermal Fatigue",
        "Robotics & Assembly": "Harmonic Drive Gear Backlash Wear",
    }
    primary_mode = mode_by_zone.get(zone, "Mechanical Bearing & Thermal Wear")

    if status == "High Risk":
        action = "Require supervisor approval for immediate bearing/seal inspection and 25% load derating."
    elif status == "Attention":
        action = "Schedule preventive lubrication check and vibration spectrum review within 72 hours."
    else:
        action = "Maintain standard predictive telemetry monitoring cadence."

    metadata: Dict[str, object] = {
        "zone": zone,
        "breach_count": len(breaches),
        "feature_penalties": {
            "thermal": round(temp_penalty, 2),
            "vibration": round(vib_penalty, 2),
            "pressure": round(press_penalty, 2),
            "electrical": round(elec_penalty, 2),
        },
        "thresholds": {
            "max_temperature_c": max_temp,
            "max_vibration_mm_s": max_vib,
            "max_pressure_bar": max_press,
            "max_current_amps": max_amps,
        },
    }

    return HealthEvaluation(
        health_score=health_score,
        thermal_score=thermal_score,
        vibration_score=vibration_score,
        pressure_score=pressure_score,
        electrical_score=electrical_score,
        failure_risk_30d=risk_30d,
        failure_risk_7d=risk_7d,
        failure_risk_90d=risk_90d,
        rul_hours=rul_hours,
        status=status,
        breaches=breaches,
        primary_failure_mode=primary_mode,
        recommended_action=action,
        model_name=MODEL_NAME,
        model_version=MODEL_VERSION,
        evaluation_metadata=metadata,
    )


def simulate_what_if_stress(
    base_rul_hours: int,
    base_risk_30d: float,
    load_factor_pct: float,
    ambient_temp_delta_c: float,
    cooling_efficiency_pct: float,
) -> Tuple[int, float, str]:
    load_ratio = max(0.5, load_factor_pct / 100.0)
    load_exp = load_ratio ** 1.8 if load_ratio > 1.0 else load_ratio ** 0.9
    thermal_penalty = max(0.0, ambient_temp_delta_c) * 0.018
    thermal_relief = min(0.0, ambient_temp_delta_c) * 0.008
    cooling_penalty = max(0.0, (100.0 - cooling_efficiency_pct) * 0.012)

    combined_stress = max(0.6, load_exp + thermal_penalty + thermal_relief + cooling_penalty)
    projected_rul = max(12, int(round(base_rul_hours / combined_stress)))
    projected_risk = round(min(99.5, max(1.5, base_risk_30d * combined_stress)), 1)

    if projected_risk >= 65.0 or projected_rul < 160:
        status = "High Risk"
    elif projected_risk >= 30.0 or projected_rul < 450:
        status = "Attention"
    else:
        status = "Healthy"

    return projected_rul, projected_risk, status


def contains_forbidden_sql_intent(prompt: str) -> bool:
    for pattern in SQL_INJECTION_OR_EXECUTION_PATTERNS:
        if pattern.search(prompt):
            return True
    return False


def sanitize_csv_cell(value: object) -> str:
    text = "" if value is None else str(value)
    stripped = text.lstrip()
    if text and (
        text[0] in ("=", "+", "-", "@", "\t", "\r")
        or (stripped and stripped[0] in ("=", "+", "-", "@"))
    ):
        return f"'{text}"
    return text


def build_safe_csv(headers: Sequence[str], rows: Iterable[Sequence[object]]) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow([sanitize_csv_cell(h) for h in headers])
    for row in rows:
        writer.writerow([sanitize_csv_cell(cell) for cell in row])
    return buffer.getvalue()


ALLOWED_WO_TRANSITIONS: Dict[str, Tuple[str, ...]] = {
    "Pending Review": ("Approved", "Rejected"),
    "Approved": ("Assigned",),
    "Assigned": ("In Progress",),
    "In Progress": ("Completed",),
    "Completed": (),
    "Rejected": (),
}


def validate_work_order_transition(
    current_status: str,
    target_status: str,
    actor_role: str,
    has_assignee: bool = False,
) -> Tuple[bool, str]:
    allowed_targets = ALLOWED_WO_TRANSITIONS.get(current_status, ())
    if target_status not in allowed_targets:
        return (
            False,
            f"Invalid transition from '{current_status}' to '{target_status}'.",
        )
    if target_status in ("Approved", "Rejected", "Assigned") and actor_role not in (
        "admin",
        "supervisor",
    ):
        return (
            False,
            f"Role '{actor_role}' is not authorized to move work order to '{target_status}'. Supervisor or Admin required.",
        )
    if target_status in ("In Progress", "Completed") and actor_role == "viewer":
        return (
            False,
            "Read-only viewer role cannot update maintenance execution status.",
        )
    if target_status in ("Assigned", "In Progress", "Completed") and not has_assignee:
        return (
            False,
            f"An assigned technician is required before transitioning to '{target_status}'.",
        )
    return True, "ok"


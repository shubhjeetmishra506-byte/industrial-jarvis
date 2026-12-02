import unittest

from app.services.maintenance_engine import (
    build_safe_csv,
    contains_forbidden_physical_control_intent,
    contains_forbidden_sql_intent,
    evaluate_telemetry_health,
    sanitize_csv_cell,
    simulate_what_if_stress,
)


class TestMaintenanceEngine(unittest.TestCase):
    def test_healthy_telemetry_scoring(self) -> None:
        result = evaluate_telemetry_health(
            temperature_c=58.0,
            vibration_mm_s=1.4,
            pressure_bar=110.0,
            rpm=4000,
            current_amps=32.0,
            zone="CNC Machining",
        )
        self.assertEqual(result.status, "Healthy")
        self.assertGreaterEqual(result.health_score, 85.0)
        self.assertGreaterEqual(result.thermal_score, 90.0)
        self.assertGreaterEqual(result.vibration_score, 90.0)
        self.assertEqual(result.model_version, "v2.4.0")
        self.assertIn("feature_penalties", result.evaluation_metadata)
        self.assertEqual(result.breaches, [])

    def test_high_risk_telemetry_triggers_breaches(self) -> None:
        result = evaluate_telemetry_health(
            temperature_c=95.0,
            vibration_mm_s=8.2,
            pressure_bar=188.0,
            rpm=1400,
            current_amps=68.0,
            zone="Stamping & Press",
        )
        self.assertEqual(result.status, "High Risk")
        self.assertLess(result.health_score, 60.0)
        self.assertGreaterEqual(len(result.breaches), 4)

    def test_what_if_stress_reduces_rul(self) -> None:
        base_rul, base_risk, _ = simulate_what_if_stress(800, 18.0, 100.0, 0.0, 98.0)
        stress_rul, stress_risk, stress_status = simulate_what_if_stress(
            800, 18.0, 130.0, 15.0, 65.0
        )
        self.assertLess(stress_rul, base_rul)
        self.assertGreater(stress_risk, base_risk)
        self.assertIn(stress_status, ("Attention", "High Risk"))

    def test_jarvis_sql_guard_blocks_arbitrary_sql(self) -> None:
        self.assertTrue(contains_forbidden_sql_intent("SELECT * FROM users;"))
        self.assertTrue(contains_forbidden_sql_intent("DROP TABLE machines"))
        self.assertTrue(contains_forbidden_sql_intent("Run UNION SELECT password FROM users"))
        self.assertFalse(
            contains_forbidden_sql_intent("Which machines have the highest 30-day failure risk?")
        )

    def test_jarvis_blocks_physical_machinery_control(self) -> None:
        self.assertTrue(contains_forbidden_physical_control_intent("Shut down PRS-201 now"))
        self.assertTrue(contains_forbidden_physical_control_intent("Emergency stop spindle"))
        self.assertFalse(contains_forbidden_physical_control_intent("Analyze machine CNC-104"))

    def test_csv_formula_neutralization(self) -> None:
        self.assertEqual(sanitize_csv_cell("=CMD()"), "'=CMD()")
        self.assertEqual(sanitize_csv_cell(" =CMD()"), "' =CMD()")
        self.assertEqual(sanitize_csv_cell("+SUM(A1:A2)"), "'+SUM(A1:A2)")
        csv_output = build_safe_csv(["ID", "Note"], [["M1", "=HYPERLINK(\"http://bad\")"]])
        self.assertIn("'=HYPERLINK", csv_output)

    def test_work_order_staged_workflow_and_rbac(self) -> None:
        from app.services.maintenance_engine import validate_work_order_transition

        # Cannot skip Pending Review -> Assigned or In Progress
        ok, _ = validate_work_order_transition("Pending Review", "Assigned", "supervisor", True)
        self.assertFalse(ok)
        ok, _ = validate_work_order_transition("Pending Review", "In Progress", "admin", True)
        self.assertFalse(ok)

        # Operator cannot approve
        ok, msg = validate_work_order_transition("Pending Review", "Approved", "operator", False)
        self.assertFalse(ok)
        self.assertIn("Supervisor or Admin", msg)

        # Supervisor approves -> assigns -> engineer starts -> completes
        self.assertTrue(validate_work_order_transition("Pending Review", "Approved", "supervisor", False)[0])
        self.assertFalse(validate_work_order_transition("Approved", "Assigned", "supervisor", False)[0])
        self.assertTrue(validate_work_order_transition("Approved", "Assigned", "supervisor", True)[0])
        self.assertTrue(validate_work_order_transition("Assigned", "In Progress", "engineer", True)[0])
        self.assertTrue(validate_work_order_transition("In Progress", "Completed", "engineer", True)[0])


if __name__ == "__main__":
    unittest.main()

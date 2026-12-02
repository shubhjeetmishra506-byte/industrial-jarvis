import re
import uuid
from datetime import date, timedelta
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.entities import (
    Alert,
    AssistantConversation,
    Machine,
    SensorReading,
    User,
    WorkOrder,
)
from app.services.audit_service import record_audit_event
from app.services.maintenance_engine import (
    contains_forbidden_physical_control_intent,
    contains_forbidden_sql_intent,
)


def _extract_machine_code(prompt: str) -> Optional[str]:
    match = re.search(r"\b([A-Za-z]{1,4}-\d{2,4})\b", prompt)
    return match.group(1).upper() if match else None


def _match_machine(requested_code: str, machines: List[Machine]) -> Optional[Machine]:
    for m in machines:
        if m.machine_code.upper() == requested_code:
            return m
    digits = re.sub(r"\D", "", requested_code)
    if digits:
        for m in machines:
            if m.machine_code.endswith(f"-{digits}"):
                return m
    return None


def answer_jarvis_query(
    db: Session,
    query: str,
    user: User,
    machine_id: Optional[int] = None,
    session_id: Optional[str] = None,
    language: str = "en-US",
) -> Tuple[
    AssistantConversation,
    str,
    str,
    List[str],
    bool,
    str,
    Optional[str],
    Optional[Dict[str, Any]],
]:
    """
    Executes strictly parameterized, read-only SQLAlchemy ORM lookups to build
    grounded factory context, enforces SQL & physical control safety blocks,
    supports English ('en-US') and Hindi ('hi-IN'), prepares human-confirmed
    work order draft previews without auto-approving, and persists conversations
    safely in assistant_conversations.
    """
    resolved_session = (session_id or "").strip() or f"sess-{uuid.uuid4().hex[:12]}"
    is_hindi = language == "hi-IN"

    if contains_forbidden_sql_intent(query):
        blocked_msg = (
            "सुरक्षा नीति: JARVIS को मनमाना SQL चलाने की अनुमति नहीं है। केवल प्रमाणित रीड-ओनली टेलीमेट्री API का उपयोग किया जाता है।"
            if is_hindi
            else "Request blocked: JARVIS is restricted to read-only predictive maintenance diagnostics and is never permitted to generate or execute arbitrary SQL statements."
        )
        conversation = AssistantConversation(
            session_id=resolved_session,
            user_id=user.id,
            machine_id=machine_id,
            user_prompt=query.strip(),
            assistant_response=blocked_msg,
            response_source="policy-guard",
            referenced_machines=[],
            contains_simulated_data=False,
            sql_execution_attempted=True,
        )
        db.add(conversation)
        record_audit_event(
            db,
            action="jarvis.sql_blocked",
            resource_type="assistant_conversations",
            actor_id=user.id,
            actor_role=user.role,
            outcome="blocked",
            details={"session_id": resolved_session, "machine_id": machine_id},
        )
        db.commit()
        db.refresh(conversation)
        return conversation, blocked_msg, "policy-guard", [], False, "blocked_sql", None, None

    if contains_forbidden_physical_control_intent(query):
        blocked_msg = (
            "सुरक्षा प्रतिबंध: JARVIS भौतिक मशीनों को बंद, चालू या नियंत्रित नहीं कर सकता। कृपया अधिकृत PLC और मानव ऑपरेटर प्रक्रिया का उपयोग करें।"
            if is_hindi
            else "Safety boundary block: JARVIS is strictly advisory and cannot start, stop, or actuate physical machinery. Use authorized plant PLC controls."
        )
        conversation = AssistantConversation(
            session_id=resolved_session,
            user_id=user.id,
            machine_id=machine_id,
            user_prompt=query.strip(),
            assistant_response=blocked_msg,
            response_source="policy-guard",
            referenced_machines=[],
            contains_simulated_data=False,
            sql_execution_attempted=False,
        )
        db.add(conversation)
        record_audit_event(
            db,
            action="jarvis.control_blocked",
            resource_type="assistant_conversations",
            actor_id=user.id,
            actor_role=user.role,
            outcome="blocked",
            details={"session_id": resolved_session, "machine_id": machine_id},
        )
        db.commit()
        db.refresh(conversation)
        return (
            conversation,
            blocked_msg,
            "policy-guard",
            [],
            False,
            "blocked_control",
            None,
            None,
        )

    stmt = select(Machine).order_by(desc(Machine.failure_risk_pct))
    if machine_id is not None:
        stmt = stmt.where(Machine.id == machine_id)
    machines = list(db.scalars(stmt).all())

    active_alerts = list(
        db.scalars(
            select(Alert)
            .where(Alert.status == "Active")
            .order_by(desc(Alert.created_at))
            .limit(15)
        ).all()
    )

    pending_orders = list(
        db.scalars(
            select(WorkOrder)
            .where(WorkOrder.approval_status == "pending_review")
            .order_by(desc(WorkOrder.created_at))
            .limit(15)
        ).all()
    )

    sim_stmt = (
        select(func.count())
        .select_from(SensorReading)
        .where(SensorReading.is_simulated.is_(True))
    )
    if machine_id is not None:
        sim_stmt = sim_stmt.where(SensorReading.machine_id == machine_id)
    sim_reading_count = db.scalar(sim_stmt) or 0

    contains_simulated = any(a.is_simulated for a in active_alerts) or sim_reading_count > 0
    lower = query.lower()
    intent = "general_query"
    navigation_target: Optional[str] = None
    work_order_draft: Optional[Dict[str, Any]] = None
    referenced = [m.machine_code for m in machines[:3]]
    answer_text: Optional[str] = None
    response_source = "deterministic-orm-engine"

    # Voice/text intent routing backed strictly by ORM state
    if re.search(r"\b(prepare|draft|create|schedule)\b.*\b(work\s*order|maintenance)\b", lower) or "वर्क ऑर्डर" in query:
        if user.role == "viewer":
            intent = "permission_denied"
            response_source = "policy-guard"
            answer_text = (
                "Permission denied: Viewer role cannot draft maintenance work orders."
                if not is_hindi
                else "अनुमति अस्वीकृत: viewer भूमिका मेंटेनेंस वर्क ऑर्डर तैयार नहीं कर सकती।"
            )
            referenced = []
        else:
            intent = "prepare_work_order"
            code = _extract_machine_code(query)
            target = _match_machine(code, machines) if code else (machines[0] if machines else None)
            if target:
                referenced = [target.machine_code]
                work_order_draft = {
                    "machine_id": target.id,
                    "machine_code": target.machine_code,
                    "machine_name": target.name,
                    "priority": "Critical" if target.status == "High Risk" else "High",
                    "title": f"Predictive inspection for {target.machine_code}",
                    "due_date": (date.today() + timedelta(days=2)).isoformat(),
                    "estimated_hours": 6.0 if target.status == "High Risk" else 3.5,
                    "requires_confirmation": True,
                    "requires_supervisor_approval": True,
                }
                alias_note = (
                    f"Machine {code} was not found; prepared draft for closest asset {target.machine_code}. "
                    if code and code != target.machine_code.upper()
                    else ""
                )
                answer_text = (
                    f"{alias_note}Prepared work order draft preview for {target.machine_code} ({target.name}, {target.failure_risk_pct}% risk). Confirm before submission; authorized human approval is required for assignment."
                    if not is_hindi
                    else f"{target.machine_code} ({target.name}) के लिए वर्क ऑर्डर ड्राफ्ट तैयार है। सबमिट करने से पहले पुष्टि करें; असाइनमेंट के लिए अधिकृत मानव स्वीकृति आवश्यक है।"
                )
            else:
                answer_text = "No matching registered machine found in database to draft work order."

    elif re.search(r"\bhealthy\s+machines\b", lower) or "स्वस्थ मशीन" in query:
        intent = "healthy_machines"
        navigation_target = "/machines?status=Healthy"
        healthy = [m for m in machines if m.status == "Healthy"]
        referenced = [m.machine_code for m in healthy[:4]]
        answer_text = (
            f"{len(healthy)} healthy machines found in database."
            if not is_hindi
            else f"डेटाबेस में {len(healthy)} स्वस्थ मशीनें सक्रिय हैं।"
        )

    elif re.search(r"\b(requiring\s+attention|attention\s+machines)\b", lower) or "ध्यान" in query:
        intent = "attention_machines"
        navigation_target = "/machines?status=Attention"
        attn = [m for m in machines if m.status == "Attention"]
        referenced = [m.machine_code for m in attn]
        answer_text = (
            f"{len(attn)} machines require attention: {', '.join(m.machine_code for m in attn)}."
            if not is_hindi
            else f"{len(attn)} मशीनों को ध्यान देने की आवश्यकता है।"
        )

    elif re.search(r"\bcritical\s+alerts?\b", lower) or "गंभीर अलर्ट" in query:
        intent = "critical_alerts"
        navigation_target = "/alerts?severity=Critical"
        crit = [a for a in active_alerts if a.severity == "Critical"]
        answer_text = (
            f"{len(crit)} active critical alerts require review."
            if not is_hindi
            else f"{len(crit)} सक्रिय गंभीर अलर्ट समीक्षा के लिए उपलब्ध हैं।"
        )

    elif re.search(r"\btotal\s+machines\b", lower) or "कुल मशीन" in query:
        intent = "total_machines"
        navigation_target = "/"
        answer_text = (
            f"Total registered machines: {len(machines)}."
            if not is_hindi
            else f"कुल पंजीकृत मशीनें: {len(machines)}।"
        )

    if not answer_text:
        context_lines = [
            f"Machines ({len(machines)}): "
            + "; ".join(
                f"{m.machine_code} ({m.name}, {m.zone}): status={m.status}, health={m.health_score}%, risk={m.failure_risk_pct}%, RUL={m.rul_hours}h"
                for m in machines[:10]
            ),
            f"Active Alerts ({len(active_alerts)}): "
            + "; ".join(
                f"ALT-{a.id} [{a.severity}] machine_id={a.machine_id} {a.metric}={a.measured_value} (limit {a.threshold_value})"
                for a in active_alerts
            ),
            f"Work Orders Pending Human Approval ({len(pending_orders)}): "
            + "; ".join(f"WO-{w.id} ({w.priority}) {w.title}" for w in pending_orders),
        ]
        context_text = "\n".join(context_lines)

        if settings.GEMINI_API_KEY and settings.GEMINI_API_KEY.strip():
            try:
                from google import genai  # type: ignore

                lang_prompt = (
                    "Respond concisely in Hindi (Devanagari)."
                    if is_hindi
                    else "Respond concisely in English."
                )
                client = genai.Client(api_key=settings.GEMINI_API_KEY.strip())
                response = client.models.generate_content(
                    model="gemini-4-hydrogen",
                    contents=(
                        f"Factory Telemetry Context (read-only ORM snapshot):\n{context_text}\n\n"
                        f"Operator Query:\n{query}\n\n"
                        f"{lang_prompt} Never invent machines not in context, and remind that work orders require authorized human approval."
                    ),
                )
                if response and getattr(response, "text", None):
                    answer_text = response.text
                    response_source = "gemini-4-hydrogen"
            except Exception:
                answer_text = None

    if not answer_text:
        high_risk = [m for m in machines if m.status == "High Risk"]
        attention = [m for m in machines if m.status == "Attention"]
        if is_hindi:
            answer_text = (
                f"डेटाबेस सारांश: {len(machines)} मशीनें ({len(high_risk)} उच्च जोखिम, {len(attention)} ध्यान देने योग्य), "
                f"{len(active_alerts)} सक्रिय अलर्ट, {len(pending_orders)} वर्क ऑर्डर मानव स्वीकृति की प्रतीक्षा में।"
            )
        else:
            summary_parts = [
                f"Deterministic Telemetry Analysis (query: '{query}'):",
                f"- Fleet summary: {len(machines)} scoped machines ({len(high_risk)} High Risk, {len(attention)} Attention).",
            ]
            if high_risk:
                summary_parts.append(
                    "- Priority high-risk assets: "
                    + ", ".join(
                        f"{m.machine_code} ({m.failure_risk_pct}% risk, {m.rul_hours}h RUL)"
                        for m in high_risk[:5]
                    )
                    + "."
                )
            if active_alerts:
                summary_parts.append(
                    f"- {len(active_alerts)} active alerts require review; {len(pending_orders)} work orders await authorized supervisor approval."
                )
            summary_parts.append(
                "Note: Simulated demo telemetry is labeled in the database, and any maintenance work order requires authorized human approval before assignment."
            )
            answer_text = "\n".join(summary_parts)

    conversation = AssistantConversation(
        session_id=resolved_session,
        user_id=user.id,
        machine_id=machine_id,
        user_prompt=query.strip(),
        assistant_response=answer_text,
        response_source=response_source,
        referenced_machines=referenced,
        contains_simulated_data=contains_simulated,
        sql_execution_attempted=False,
    )
    db.add(conversation)
    db.commit()
    db.refresh(conversation)
    return (
        conversation,
        answer_text,
        response_source,
        referenced,
        contains_simulated,
        intent,
        navigation_target,
        work_order_draft,
    )

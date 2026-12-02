from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from app.models.entities import AuditLog


def record_audit_event(
    db: Session,
    *,
    action: str,
    resource_type: str,
    resource_id: Optional[str] = None,
    actor_id: Optional[int] = None,
    actor_role: str = "anonymous",
    outcome: str = "success",
    details: Optional[Dict[str, Any]] = None,
) -> AuditLog:
    """
    Append an immutable audit log entry using non-sensitive summary metadata.
    Never pass passwords, JWT tokens, or raw API keys in `details`.
    """
    entry = AuditLog(
        actor_id=actor_id,
        actor_role=actor_role,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        outcome=outcome,
        details=details or {},
    )
    db.add(entry)
    return entry

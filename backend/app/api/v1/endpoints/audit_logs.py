from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_roles
from app.models.entities import AuditLog, User
from app.schemas.audit import AuditLogResponse

router = APIRouter(prefix="/audit-logs", tags=["Audit Logs"])


@router.get(
    "",
    response_model=List[AuditLogResponse],
    summary="List security and compliance audit logs (Admin/Supervisor only)",
)
def list_audit_logs(
    action: Optional[str] = Query(default=None, max_length=80),
    resource_type: Optional[str] = Query(default=None, max_length=64),
    outcome: Optional[str] = Query(default=None, max_length=24),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    _user: User = Depends(require_roles("admin", "supervisor")),
):
    stmt = select(AuditLog).order_by(desc(AuditLog.created_at))
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if resource_type:
        stmt = stmt.where(AuditLog.resource_type == resource_type)
    if outcome:
        stmt = stmt.where(AuditLog.outcome == outcome)
    stmt = stmt.offset(offset).limit(limit)
    return list(db.scalars(stmt).all())

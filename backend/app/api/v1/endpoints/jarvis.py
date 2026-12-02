from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.models.entities import AssistantConversation, User
from app.schemas.jarvis import (
    AssistantConversationResponse,
    JarvisQueryRequest,
    JarvisQueryResponse,
)
from app.services.jarvis_service import answer_jarvis_query

router = APIRouter(prefix="/jarvis", tags=["JARVIS AI Assistant"])


@router.post(
    "/query",
    response_model=JarvisQueryResponse,
    summary="Query Industrial JARVIS using read-only parameterized ORM telemetry context (arbitrary SQL and physical machine control prohibited)",
)
def query_jarvis(
    payload: JarvisQueryRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    (
        conversation,
        answer,
        source,
        referenced,
        contains_sim,
        intent,
        navigation_target,
        work_order_draft,
    ) = answer_jarvis_query(
        db=db,
        query=payload.query,
        user=current_user,
        machine_id=payload.machine_id,
        session_id=payload.session_id,
        language=payload.language,
    )
    return JarvisQueryResponse(
        conversation_id=conversation.id,
        session_id=conversation.session_id,
        answer=answer,
        language=payload.language,
        source=source,
        intent=intent,
        navigation_target=navigation_target,
        referenced_machines=referenced,
        work_order_draft=work_order_draft,
        sql_execution_permitted=False,
        physical_control_permitted=False,
        contains_simulated_data=contains_sim,
    )


@router.get(
    "/history",
    response_model=List[AssistantConversationResponse],
    summary="Retrieve persisted JARVIS conversation history scoped to the authenticated user",
)
def get_jarvis_history(
    session_id: Optional[str] = Query(default=None, max_length=64),
    limit: int = Query(default=30, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = select(AssistantConversation).order_by(desc(AssistantConversation.created_at))
    if current_user.role not in ("admin", "supervisor"):
        stmt = stmt.where(AssistantConversation.user_id == current_user.id)
    if session_id:
        stmt = stmt.where(AssistantConversation.session_id == session_id)
    stmt = stmt.limit(limit)
    return list(db.scalars(stmt).all())

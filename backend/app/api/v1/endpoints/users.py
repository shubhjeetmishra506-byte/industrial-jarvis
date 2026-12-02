from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, require_roles
from app.models.entities import User
from app.schemas.auth import UserResponse, UserRoleUpdateRequest
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/users", tags=["Users & Roles"])


@router.get(
    "/me",
    response_model=UserResponse,
    summary="Get authenticated user's profile and role",
)
def get_my_profile(current_user: User = Depends(get_current_user)):
    return current_user


@router.get(
    "",
    response_model=List[UserResponse],
    summary="List all user accounts (Admin/Supervisor only)",
)
def list_users(
    db: Session = Depends(get_db),
    _admin: User = Depends(require_roles("admin", "supervisor")),
):
    return list(db.scalars(select(User).order_by(User.id)).all())


@router.patch(
    "/{user_id}/role",
    response_model=UserResponse,
    summary="Update a user's RBAC role and active status (Admin only)",
)
def update_user_role(
    user_id: int,
    payload: UserRoleUpdateRequest,
    db: Session = Depends(get_db),
    current_admin: User = Depends(require_roles("admin")),
):
    user = db.scalar(select(User).where(User.id == user_id))
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )
    if user.id == current_admin.id and payload.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Administrators cannot revoke their own admin role.",
        )
    prev_role = user.role
    user.role = payload.role
    user.is_active = payload.is_active
    record_audit_event(
        db,
        action="user.role_updated",
        resource_type="users",
        resource_id=str(user.id),
        actor_id=current_admin.id,
        actor_role=current_admin.role,
        details={
            "previous_role": prev_role,
            "new_role": user.role,
            "is_active": user.is_active,
        },
    )
    db.commit()
    db.refresh(user)
    return user

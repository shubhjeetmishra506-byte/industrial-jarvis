from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, require_roles
from app.models.entities import Factory, User
from app.schemas.factory import (
    FactoryCreateRequest,
    FactoryResponse,
    FactoryUpdateRequest,
)

router = APIRouter(prefix="/factories", tags=["Factory Management"])


@router.get("", response_model=List[FactoryResponse], summary="List all factories")
def list_factories(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    return list(db.scalars(select(Factory).order_by(Factory.id)).all())


@router.post(
    "",
    response_model=FactoryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new factory facility (Admin/Supervisor only)",
)
def create_factory(
    payload: FactoryCreateRequest,
    db: Session = Depends(get_db),
    _user: User = Depends(require_roles("admin", "supervisor")),
):
    existing = db.scalar(select(Factory).where(Factory.code == payload.code.upper()))
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Factory code already exists.",
        )

    if payload.manager_id is not None:
        manager = db.scalar(
            select(User).where(User.id == payload.manager_id, User.is_active.is_(True))
        )
        if not manager:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Specified factory manager user not found or inactive.",
            )

    factory = Factory(
        code=payload.code.upper(),
        name=payload.name.strip(),
        location=payload.location.strip(),
        timezone=payload.timezone.strip(),
        manager_id=payload.manager_id,
    )
    db.add(factory)
    db.commit()
    db.refresh(factory)
    return factory


@router.get("/{factory_id}", response_model=FactoryResponse, summary="Get factory details")
def get_factory(
    factory_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    factory = db.scalar(select(Factory).where(Factory.id == factory_id))
    if not factory:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Factory not found.")
    return factory


@router.patch("/{factory_id}", response_model=FactoryResponse, summary="Update factory metadata")
def update_factory(
    factory_id: int,
    payload: FactoryUpdateRequest,
    db: Session = Depends(get_db),
    _user: User = Depends(require_roles("admin", "supervisor")),
):
    factory = db.scalar(select(Factory).where(Factory.id == factory_id))
    if not factory:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Factory not found.")

    if payload.manager_id is not None:
        manager = db.scalar(
            select(User).where(User.id == payload.manager_id, User.is_active.is_(True))
        )
        if not manager:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Specified factory manager user not found or inactive.",
            )
        factory.manager_id = payload.manager_id

    if payload.name is not None:
        factory.name = payload.name.strip()
    if payload.location is not None:
        factory.location = payload.location.strip()
    if payload.timezone is not None:
        factory.timezone = payload.timezone.strip()

    db.commit()
    db.refresh(factory)
    return factory

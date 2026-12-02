from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class FactoryCreateRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=32, pattern=r"^[A-Za-z0-9_-]+$")
    name: str = Field(..., min_length=2, max_length=150)
    location: str = Field(..., min_length=2, max_length=150)
    timezone: str = Field(default="UTC", min_length=2, max_length=64)
    manager_id: Optional[int] = Field(default=None, gt=0)


class FactoryUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    location: Optional[str] = Field(default=None, min_length=2, max_length=150)
    timezone: Optional[str] = Field(default=None, min_length=2, max_length=64)
    manager_id: Optional[int] = Field(default=None, gt=0)


class FactoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    location: str
    timezone: str
    manager_id: Optional[int]
    created_at: datetime

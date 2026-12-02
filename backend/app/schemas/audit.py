from datetime import datetime
from typing import Any, Dict, Optional
from pydantic import BaseModel, ConfigDict


class AuditLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    actor_id: Optional[int]
    actor_role: str
    action: str
    resource_type: str
    resource_id: Optional[str]
    outcome: str
    details: Dict[str, Any]
    created_at: datetime

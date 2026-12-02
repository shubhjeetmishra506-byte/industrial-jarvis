from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class JarvisQueryRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=1000)
    language: Literal["en-US", "hi-IN"] = Field(default="en-US")
    machine_id: Optional[int] = Field(default=None, gt=0)
    session_id: Optional[str] = Field(default=None, min_length=3, max_length=64)


class JarvisQueryResponse(BaseModel):
    conversation_id: int
    session_id: str
    answer: str
    language: Literal["en-US", "hi-IN"] = "en-US"
    source: str
    intent: Optional[str] = None
    navigation_target: Optional[str] = None
    referenced_machines: List[str]
    work_order_draft: Optional[Dict[str, Any]] = None
    sql_execution_permitted: bool = False
    physical_control_permitted: bool = False
    contains_simulated_data: bool


class AssistantConversationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    session_id: str
    user_id: Optional[int]
    machine_id: Optional[int]
    user_prompt: str
    assistant_response: str
    response_source: str
    referenced_machines: List[str]
    contains_simulated_data: bool
    sql_execution_attempted: bool
    created_at: datetime

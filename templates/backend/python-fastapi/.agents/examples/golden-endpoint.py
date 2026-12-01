"""
GOLDEN EXAMPLE — Python FastAPI Endpoint (Pydantic v2 + Depends DI + Async Service)
Imitate this structure: separate Create/Response schemas, explicit response_model,
thin router delegating to async service, never block the event loop.
"""

from typing import Annotated
from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, ConfigDict, Field

router = APIRouter(prefix="/items", tags=["items"])


class ItemCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)


class ItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str


@router.post("", response_model=ItemResponse, status_code=status.HTTP_201_CREATED)
async def create_item(
    payload: ItemCreate,
    # db: Annotated[AsyncSession, Depends(get_db)],
) -> ItemResponse:
    # Delegate business logic to app/services/item_service.py
    return ItemResponse(id="item_example_01", name=payload.name)

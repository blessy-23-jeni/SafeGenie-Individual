from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.database.connection import get_db
from app.models.user import User
from app.schemas.agent import (
    AgentChatRequest,
    AgentChatResponse,
    AgentConfirmActionRequest,
    AgentConfirmActionResponse,
    AgentProactiveBriefResponse,
)
from app.services.coactive_agent import (
    AgentDatabaseError,
    AgentNotFoundError,
    AgentValidationError,
    build_proactive_brief,
    chat_with_agent,
    confirm_agent_action,
)
from app.services.gemini import (
    GeminiConfigurationError,
    GeminiGenerationError,
)

router = APIRouter(
    prefix="/api/ai/agent",
    tags=["Coactive AI Agent"],
    dependencies=[Depends(get_current_user)],
)

AI_NOT_CONFIGURED_DETAIL = (
    "Gemini is not configured. Set GEMINI_API_KEY in backend/.env."
)


@router.get("/proactive-brief", response_model=AgentProactiveBriefResponse)
def get_proactive_brief(
    selected_company_id: str | None = Query(default=None, max_length=36),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AgentProactiveBriefResponse:
    try:
        return build_proactive_brief(
            db,
            current_user,
            selected_company_id=selected_company_id,
        )
    except AgentNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


@router.post("/chat", response_model=AgentChatResponse)
def agent_chat(
    request: AgentChatRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AgentChatResponse:
    try:
        return chat_with_agent(db, current_user, request)
    except AgentNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except AgentValidationError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except GeminiConfigurationError as error:
        raise HTTPException(
            status_code=503,
            detail=AI_NOT_CONFIGURED_DETAIL,
        ) from error
    except GeminiGenerationError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error


@router.post("/confirm-action", response_model=AgentConfirmActionResponse)
def agent_confirm_action(
    request: AgentConfirmActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AgentConfirmActionResponse:
    try:
        return confirm_agent_action(db, current_user, request)
    except AgentNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except AgentValidationError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except AgentDatabaseError as error:
        raise HTTPException(status_code=500, detail=str(error)) from error
    except GeminiConfigurationError as error:
        raise HTTPException(
            status_code=503,
            detail=AI_NOT_CONFIGURED_DETAIL,
        ) from error
    except GeminiGenerationError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error

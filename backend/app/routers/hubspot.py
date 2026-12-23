from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.database.connection import get_db
from app.models.user import User
from app.schemas.hubspot import (
    HubSpotEngagementPullResult,
    HubSpotPullSyncResult,
    HubSpotStatusResponse,
)
from app.services.hubspot import (
    HubSpotAPIError,
    HubSpotConfigurationError,
    HubSpotDatabaseError,
    get_hubspot_status,
    pull_hubspot_data,
    pull_hubspot_engagements,
)

router = APIRouter(
    prefix="/api/hubspot",
    tags=["HubSpot Integration"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/status", response_model=HubSpotStatusResponse)
def hubspot_status() -> HubSpotStatusResponse:
    try:
        return get_hubspot_status()
    except HubSpotConfigurationError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except HubSpotAPIError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error


@router.post("/sync/pull", response_model=HubSpotPullSyncResult)
def hubspot_sync_pull(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> HubSpotPullSyncResult:
    try:
        return pull_hubspot_data(db, user_id=current_user.id)
    except HubSpotConfigurationError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except HubSpotAPIError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    except HubSpotDatabaseError as error:
        raise HTTPException(status_code=500, detail=str(error)) from error


@router.post("/engagements/pull", response_model=HubSpotEngagementPullResult)
def hubspot_engagements_pull(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> HubSpotEngagementPullResult:
    try:
        return pull_hubspot_engagements(db, user_id=current_user.id)
    except HubSpotConfigurationError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except HubSpotAPIError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    except HubSpotDatabaseError as error:
        raise HTTPException(status_code=500, detail=str(error)) from error

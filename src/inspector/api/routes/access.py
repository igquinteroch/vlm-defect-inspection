from fastapi import APIRouter

from inspector.api.deps import SessionDep, SettingsDep, VisitorDep, errors
from inspector.api.schemas import AccessOut
from inspector.services.visitors import remaining

router = APIRouter(tags=["System"])


@router.get("/access", summary="What this request may do", responses=errors(401))
def get_access(session: SessionDep, settings: SettingsDep, visitor: VisitorDep) -> AccessOut:
    """Checks the administration token (401 if it is wrong) and tells visitors of a public demo how
    many boards they can still inspect today."""
    if visitor is None:
        days = settings.visitor_retention_days if settings.public_demo else None
        return AccessOut(
            admin=True, daily_limit=None, remaining_today=None, visitor_retention_days=days
        )
    return AccessOut(
        admin=False,
        daily_limit=settings.visitor_daily_limit,
        remaining_today=remaining(session, visitor, settings),
        visitor_retention_days=settings.visitor_retention_days,
    )

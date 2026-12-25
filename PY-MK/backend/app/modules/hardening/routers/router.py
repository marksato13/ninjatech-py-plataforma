import io

from app.core.time_utils import utcnow

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.hardening.schemas import GapSummary, HardeningRuleRead, RuleEvaluationRead
from app.modules.hardening.services.evaluation_service import HardeningEvaluationService

router = APIRouter(prefix="/hardening", tags=["hardening"])
ROLES = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)


@router.get("/rules", response_model=list[HardeningRuleRead])
def list_rules(user: CurrentUser = Depends(require_roles(*ROLES)), db: Session = Depends(get_db)):
    return HardeningEvaluationService(db, user).list_rules()


@router.get("/evaluate", response_model=list[RuleEvaluationRead])
def evaluate_client(client_id: int, user: CurrentUser = Depends(require_roles(*ROLES)), db: Session = Depends(get_db)):
    return HardeningEvaluationService(db, user).evaluate(client_id)


@router.get("/summary", response_model=GapSummary)
def summary(client_id: int, user: CurrentUser = Depends(require_roles(*ROLES)), db: Session = Depends(get_db)):
    service = HardeningEvaluationService(db, user)
    return service.summarize(service.evaluate(client_id))


@router.get("/export/pdf")
def export_pdf(client_id: int, user: CurrentUser = Depends(require_roles(*ROLES)), db: Session = Depends(get_db)) -> StreamingResponse:
    pdf_bytes = HardeningEvaluationService(db, user).export_pdf(client_id)
    filename = f"gap_analysis_{client_id}_{utcnow().strftime('%Y%m%d_%H%M%S')}.pdf"
    return StreamingResponse(io.BytesIO(pdf_bytes), media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{filename}"'})

"""API de órdenes de trabajo (36-P-02). Las reglas están en el servicio.

Solicitudes y cotizaciones: administración y cliente. Órdenes: además, el
técnico, que solo ve las suyas y nunca recibe montos.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Form, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.work_orders.schemas import delivery as delivery_sc
from app.modules.work_orders.schemas import work_order as sc
from app.modules.work_orders.services.delivery import DeliveryService
from app.modules.work_orders.services import order_import
from app.modules.work_orders.services.work_order_service import WorkOrderService

work_requests_router = APIRouter(prefix="/work-requests", tags=["work-orders"])
quotes_router = APIRouter(prefix="/quotes", tags=["work-orders"])
work_orders_router = APIRouter(prefix="/work-orders", tags=["work-orders"])

_admin = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
_comercial = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.CLIENT.value)
_cliente = require_roles(RoleCode.CLIENT.value)


def _srv(db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)) -> WorkOrderService:
    return WorkOrderService(db, user)


@work_requests_router.get("", response_model=list[sc.WorkRequestOut], dependencies=[Depends(_comercial)])
def list_work_requests(status: str | None = None, client_id: int | None = None,
                       srv: WorkOrderService = Depends(_srv)):
    return srv.list_requests(status, client_id)


@work_requests_router.post("", response_model=sc.WorkRequestDetailOut, status_code=status.HTTP_201_CREATED,
                           dependencies=[Depends(_comercial)])
def create_work_request(payload: sc.WorkRequestIn, srv: WorkOrderService = Depends(_srv)):
    return srv.create_request(payload)


@work_requests_router.get("/{request_id}", response_model=sc.WorkRequestDetailOut, dependencies=[Depends(_comercial)])
def get_work_request(request_id: int, srv: WorkOrderService = Depends(_srv)):
    return srv.get_request(request_id)


@work_requests_router.post("/{request_id}/status", response_model=sc.WorkRequestDetailOut,
                           dependencies=[Depends(_admin)])
def move_work_request(request_id: int, payload: sc.WorkRequestStatusIn, srv: WorkOrderService = Depends(_srv)):
    return srv.move_request(request_id, payload)


@work_requests_router.post("/{request_id}/quotes", response_model=sc.QuoteDetailOut,
                           status_code=status.HTTP_201_CREATED, dependencies=[Depends(_admin)])
def create_quote(request_id: int, payload: sc.QuoteIn, srv: WorkOrderService = Depends(_srv)):
    return srv.create_quote(request_id, payload)


@quotes_router.get("", response_model=list[sc.QuoteOut], dependencies=[Depends(_comercial)])
def list_quotes(status: str | None = None, request_id: int | None = None, client_id: int | None = None,
                srv: WorkOrderService = Depends(_srv)):
    return srv.list_quotes(status, request_id, client_id)


@quotes_router.get("/review-policy", response_model=sc.QuotePolicy, dependencies=[Depends(_admin)])
def get_quote_policy(srv: WorkOrderService = Depends(_srv)):
    return srv.quote_policy()


@quotes_router.put("/review-policy", response_model=sc.QuotePolicy,
                   dependencies=[Depends(require_roles(RoleCode.SUPER_ADMIN.value))])
def update_quote_policy(payload: sc.QuotePolicy, srv: WorkOrderService = Depends(_srv)):
    return srv.update_quote_policy(payload)


@quotes_router.post("/{quote_id}/review", response_model=sc.QuoteDetailOut, dependencies=[Depends(_admin)])
def review_quote(quote_id: int, payload: sc.QuoteReviewIn, srv: WorkOrderService = Depends(_srv)):
    return srv.review_quote(quote_id, payload)


@quotes_router.get("/{quote_id}/pdf", dependencies=[Depends(_comercial)])
def download_quote_pdf(quote_id: int, srv: WorkOrderService = Depends(_srv)) -> Response:
    """D-40: la cotización en PDF. Ajena, o borrador para el cliente: 404."""
    pdf, nombre = srv.quote_pdf(quote_id)
    return Response(pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{nombre}"'})


@quotes_router.get("/{quote_id}", response_model=sc.QuoteDetailOut, dependencies=[Depends(_comercial)])
def get_quote(quote_id: int, srv: WorkOrderService = Depends(_srv)):
    return srv.get_quote(quote_id)


@quotes_router.put("/{quote_id}", response_model=sc.QuoteDetailOut, dependencies=[Depends(_admin)])
def update_quote(quote_id: int, payload: sc.QuoteIn, revision: int | None = None,
                 srv: WorkOrderService = Depends(_srv)):
    return srv.update_quote(quote_id, payload, revision)


@quotes_router.post("/{quote_id}/send", response_model=sc.QuoteDetailOut, dependencies=[Depends(_admin)])
def send_quote(quote_id: int, revision: int | None = None, srv: WorkOrderService = Depends(_srv)):
    return srv.send_quote(quote_id, revision)


@quotes_router.post("/{quote_id}/decision", response_model=sc.QuoteDetailOut, dependencies=[Depends(_comercial)])
def decide_quote(quote_id: int, payload: sc.QuoteDecisionIn, srv: WorkOrderService = Depends(_srv)):
    return srv.decide_quote(quote_id, payload)


@quotes_router.post("/{quote_id}/versions", response_model=sc.QuoteDetailOut, status_code=status.HTTP_201_CREATED,
                    dependencies=[Depends(_admin)])
def new_quote_version(quote_id: int, srv: WorkOrderService = Depends(_srv)):
    return srv.new_version(quote_id)


@work_orders_router.get("", response_model=list[sc.WorkOrderTeamOut | sc.WorkOrderOut])
def list_work_orders(status: str | None = None, assigned_to: int | None = None, project_id: int | None = None,
                     srv: WorkOrderService = Depends(_srv)):
    return srv.list_orders(status, assigned_to, project_id)


@work_orders_router.get("/import/template", dependencies=[Depends(_admin)])
def download_order_template(srv: WorkOrderService = Depends(_srv)):
    order_import.check_access(srv)
    return Response(content=order_import.template(),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="ordenes.xlsx"'})


def _order_file(file: UploadFile) -> bytes:
    if not (file.filename or "").lower().endswith(".xlsx"):
        raise HTTPException(422, "Elige un archivo .xlsx.")
    data = file.file.read(order_import.MAX_BYTES + 1)
    if len(data) > order_import.MAX_BYTES:
        raise HTTPException(413, "El archivo supera los 2 MB.")
    return data


@work_orders_router.post("/import/preview", response_model=sc.OrderImportReport, dependencies=[Depends(_admin)])
def preview_orders(file: UploadFile, srv: WorkOrderService = Depends(_srv)):
    return order_import.reconcile(srv, _order_file(file))


@work_orders_router.post("/import/confirm", response_model=sc.OrderImportReport, dependencies=[Depends(_admin)])
def confirm_orders(file: UploadFile, digest: str = Form(pattern=r"^[0-9a-f]{64}$"),
                   srv: WorkOrderService = Depends(_srv)):
    return order_import.reconcile(srv, _order_file(file), digest)


@work_orders_router.get("/ratings/summary", response_model=sc.WorkOrderRatingSummary, dependencies=[Depends(_admin)])
def work_order_rating_summary(srv: WorkOrderService = Depends(_srv)):
    """D-44 · Gestión: promedio y comentarios de los clientes. Sin valoraciones, sin promedio."""
    return srv.rating_summary()


@work_orders_router.post("/{order_id}/rating", response_model=sc.WorkOrderRatingOut,
                         status_code=status.HTTP_201_CREATED, dependencies=[Depends(_cliente)])
def rate_work_order(order_id: int, payload: sc.WorkOrderRatingIn, srv: WorkOrderService = Depends(_srv)):
    """D-44: el cliente de la orden la valora una vez, tras su conformidad. Ajena: 404."""
    return srv.rate_order(order_id, payload)


@work_orders_router.get("/{order_id}", response_model=sc.WorkOrderTeamDetailOut | sc.WorkOrderDetailOut)
def get_work_order(order_id: int, srv: WorkOrderService = Depends(_srv)):
    return srv.get_order(order_id)


@work_orders_router.get("/{order_id}/projects", response_model=list[sc.WorkOrderProjectOut])
def list_work_order_projects(order_id: int, srv: WorkOrderService = Depends(_srv)):
    return srv.list_order_projects(order_id)


@work_orders_router.patch("/{order_id}/projects", response_model=list[sc.WorkOrderProjectOut],
                          dependencies=[Depends(_admin)])
def change_work_order_projects(order_id: int, payload: sc.WorkOrderProjectsIn, srv: WorkOrderService = Depends(_srv)):
    return srv.change_order_projects(order_id, payload)


@work_orders_router.post("/{order_id}/assign", response_model=sc.WorkOrderTeamDetailOut,
                         dependencies=[Depends(_admin)])
def assign_work_order(order_id: int, payload: sc.WorkOrderAssignIn, srv: WorkOrderService = Depends(_srv)):
    return srv.assign(order_id, payload)


@work_orders_router.post("/{order_id}/status", response_model=sc.WorkOrderTeamDetailOut | sc.WorkOrderDetailOut)
def move_work_order(order_id: int, payload: sc.WorkOrderStatusIn, srv: WorkOrderService = Depends(_srv)):
    return srv.move_order(order_id, payload)


@work_orders_router.get("/{order_id}/projects/{project_id}/delivery", response_model=delivery_sc.Delivery,
                        dependencies=[Depends(_admin)])
def get_delivery(order_id: int, project_id: int, srv: WorkOrderService = Depends(_srv)):
    return DeliveryService(srv, order_id, project_id).view()


@work_orders_router.post("/{order_id}/projects/{project_id}/delivery", response_model=delivery_sc.Delivery,
                         status_code=status.HTTP_201_CREATED, dependencies=[Depends(_admin)])
def save_delivery(order_id: int, project_id: int, payload: delivery_sc.Save, srv: WorkOrderService = Depends(_srv)):
    return DeliveryService(srv, order_id, project_id, write=True).save(payload)


@work_orders_router.post("/{order_id}/projects/{project_id}/delivery/approve", response_model=delivery_sc.Delivery,
                         dependencies=[Depends(_admin)])
def approve_delivery(order_id: int, project_id: int, payload: delivery_sc.Approve, srv: WorkOrderService = Depends(_srv)):
    return DeliveryService(srv, order_id, project_id, write=True).approve(payload)

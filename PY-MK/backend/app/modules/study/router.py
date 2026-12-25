"""Formación: planes de estudio, inscripción y progreso por módulo.

    GET   /study/plans                       planes activos de la organización
    GET   /study/plans/{id}                  un plan con sus módulos
    POST  /study/plans/{id}/enroll           inscribirse (uno mismo)
    GET   /study/me                          mis inscripciones con porcentaje
    GET   /study/me/{enrollment_id}          el detalle de una inscripción mía
    PATCH /study/me/{enrollment_id}/modules/{module_id}   marcar mi avance
    GET   /study/team                        admin: el avance de todos
    GET   /study/team/{enrollment_id}        admin: el detalle de una persona, para validar
    POST  /study/progress/{progress_id}/validate          admin: validar un módulo
    PATCH /study/plans/{id}                  admin: línea, proveedor, a quién se asigna y repositorio
    PATCH /study/modules/{id}                admin: el material (enlace) de un módulo
    POST  /study/plans/{id}/assign           admin: asignar la ruta a un colaborador o a un cliente
    POST  /study/plans/{id}/repository-access    pedir acceso al repositorio (solo inscritos)
    GET   /study/repository-access           admin: todos los pedidos; el resto, los suyos
    PUT   /study/repository-access/{id}      admin: concedido o rechazado

## Reglas

- **Cada persona ve y toca solo lo suyo.** Pedir la inscripción de otra persona
  devuelve 404, no 403: no se confirma que exista. Lo mismo con otra organización.
- **El estado lo marca quien estudia**; `validated` solo lo pone un admin. Sin tutor
  un módulo se queda en `completed` y eso ya cuenta como avance.
- **Un cliente solo ve las rutas que le asignaron**; no se inscribe solo.
- **El repositorio de una ruta solo lo ve quien está inscrito** (o un admin). El resto ve
  que existe y, al inscribirse, puede pedir acceso con su usuario de GitHub.
- **El porcentaje se pondera por horas**, no por número de módulos: un módulo de 20 h
  pesa más que uno de 2. Si un módulo no tiene horas, cuenta como 1.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.accesos import require_capacidad
from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.study import service
from app.modules.study.schemas import (
    AsignarIn,
    AvanceIn,
    EnrollIn,
    EquipoFila,
    InscripcionDetalle,
    InscripcionOut,
    Linea,
    ModuloEditar,
    ModuloOut,
    PedidoIn,
    PedidoOut,
    PedidoRespuesta,
    PlanDetalle,
    PlanEditar,
    PlanOut,
)

router = APIRouter(prefix="/study", tags=["study"])

_STAFF = require_roles(
    RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value
)
# Instructor de rutas (37-P): los admins por defecto; a un colaborador se le puede dar.
_INSTRUCTOR = require_capacidad("training.instructor")
# Quien puede estudiar: el equipo y, con rutas asignadas, los clientes.
_ESTUDIA = require_roles(
    RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value, RoleCode.CLIENT.value
)


@router.get("/plans", response_model=list[PlanOut])
def listar_planes(line: Linea | None = None, user: CurrentUser = Depends(_ESTUDIA),
                  db: Session = Depends(get_db)):
    return service.listar_planes(db, user, line)


@router.get("/plans/{plan_id}", response_model=PlanDetalle)
def ver_plan(plan_id: int, user: CurrentUser = Depends(_ESTUDIA), db: Session = Depends(get_db)):
    return service.ver_plan(db, user, plan_id)


@router.post("/plans/{plan_id}/enroll", response_model=InscripcionOut,
             status_code=status.HTTP_201_CREATED)
def inscribirse(plan_id: int, payload: EnrollIn, user: CurrentUser = Depends(_STAFF),
                db: Session = Depends(get_db)):
    return service.inscribirse(db, user, plan_id, payload)


@router.get("/me", response_model=list[InscripcionOut])
def mis_inscripciones(user: CurrentUser = Depends(_ESTUDIA), db: Session = Depends(get_db)):
    return service.mis_inscripciones(db, user)


@router.get("/me/{enrollment_id}", response_model=InscripcionDetalle)
def mi_detalle(enrollment_id: int, user: CurrentUser = Depends(_ESTUDIA), db: Session = Depends(get_db)):
    return service.mi_detalle(db, user, enrollment_id)


@router.patch("/me/{enrollment_id}/modules/{module_id}", response_model=InscripcionOut)
def marcar_avance(enrollment_id: int, module_id: int, payload: AvanceIn,
                  user: CurrentUser = Depends(_ESTUDIA), db: Session = Depends(get_db)):
    return service.marcar_avance(db, user, enrollment_id, module_id, payload)


@router.get("/team", response_model=list[EquipoFila])
def avance_del_equipo(user: CurrentUser = Depends(_INSTRUCTOR), db: Session = Depends(get_db)):
    return service.avance_del_equipo(db, user)


@router.get("/team/{enrollment_id}", response_model=InscripcionDetalle)
def detalle_del_equipo(enrollment_id: int, user: CurrentUser = Depends(_INSTRUCTOR),
                       db: Session = Depends(get_db)):
    """El detalle de la inscripcion de cualquier persona de la organizacion, para validar."""
    return service.detalle_del_equipo(db, user, enrollment_id)


@router.post("/progress/{progress_id}/validate", response_model=dict)
def validar(progress_id: int, user: CurrentUser = Depends(_INSTRUCTOR), db: Session = Depends(get_db)):
    return service.validar(db, user, progress_id)


@router.patch("/plans/{plan_id}", response_model=PlanDetalle)
def editar_plan(plan_id: int, payload: PlanEditar, user: CurrentUser = Depends(_INSTRUCTOR),
                db: Session = Depends(get_db)):
    return service.editar_plan(db, user, plan_id, payload)


@router.patch("/modules/{module_id}", response_model=ModuloOut)
def editar_modulo(module_id: int, payload: ModuloEditar, user: CurrentUser = Depends(_INSTRUCTOR),
                  db: Session = Depends(get_db)):
    return service.editar_modulo(db, user, module_id, payload)


@router.post("/plans/{plan_id}/assign", response_model=InscripcionOut, status_code=status.HTTP_201_CREATED)
def asignar(plan_id: int, payload: AsignarIn, user: CurrentUser = Depends(_INSTRUCTOR), db: Session = Depends(get_db)):
    return service.asignar(db, user, plan_id, payload)


@router.post("/plans/{plan_id}/repository-access", response_model=PedidoOut, status_code=status.HTTP_201_CREATED)
def pedir_acceso(plan_id: int, payload: PedidoIn, user: CurrentUser = Depends(_ESTUDIA),
                 db: Session = Depends(get_db)):
    return service.pedir_acceso(db, user, plan_id, payload)


@router.get("/repository-access", response_model=list[PedidoOut])
def ver_pedidos(user: CurrentUser = Depends(_ESTUDIA), db: Session = Depends(get_db)):
    return service.ver_pedidos(db, user)


@router.put("/repository-access/{request_id}", response_model=PedidoOut)
def responder_pedido(request_id: int, payload: PedidoRespuesta, user: CurrentUser = Depends(_INSTRUCTOR),
                     db: Session = Depends(get_db)):
    return service.responder_pedido(db, user, request_id, payload)

# Matriz de acceso por rol

<!-- Generado por PY-MK/backend/scripts/matriz_de_acceso.py. No editar a mano. -->

**519 operaciones** de la API, leídas de las rutas reales. Para regenerarla, desde `PY-MK/backend`: `PYTHONPATH=. python scripts/matriz_de_acceso.py`.

## Cómo leerla

| Marca | Significa |
| --- | --- |
| ✅ | El rol pasa `require_roles`. Aun así, la ruta filtra por organización y por cliente. |
| — | El rol recibe 403. |
| 🔑 | Cualquier usuario con sesión; la propia ruta decide qué ve cada rol. |
| 🌐 | Pública, sin sesión. |

Roles: **SA** `super_admin`, **AD** `admin`, **CO** `collaborator`, **CL** `client`, **PA** `partner`.

Además del rol, cada módulo puede apagarse por persona o por línea ([guía de accesos](accesos-por-persona-y-linea.md)). Un módulo apagado devuelve 403 aunque el rol pase.

## Lo que esta tabla no puede ver

Si cada consulta se limita a la organización y a los clientes del usuario no se deduce de la firma de la ruta. Lo vigilan estas pruebas, que fallan si una ruta deja ver datos ajenos:

- `test_fuga_multitenant_clientes.py` y `test_fuga_multitenant_equipos_hallazgos.py`: otra organización da 404.
- `test_ajeno_da_404.py`: lo ajeno nunca responde 403, para no confirmar que existe.
- `test_alcance_por_cliente.py`: el colaborador solo ve los clientes con trabajo asignado.
- `test_filtro_por_linea.py`: toda tabla tiene una regla de línea; una tabla nueva sin regla rompe la prueba.

## Rutas públicas

- `GET /`
- `GET /api/v1/`
- `GET /api/v1/auth/google/config`
- `GET /api/v1/capsulas`
- `GET /api/v1/navigation/public`
- `GET /api/v1/services/homepage`
- `GET /api/v1/services/homepage/media/{service_id}/{slot}`
- `GET /api/v1/skills/`
- `GET /health`
- `GET /health/ready`
- `POST /api/v1/auth/google`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/logout`
- `POST /api/v1/auth/password-link`
- `POST /api/v1/auth/recovery/code`
- `POST /api/v1/auth/recovery/request`
- `POST /api/v1/job-applications/`

## Por módulo

### applications

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/job-applications/` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/job-applications/` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| GET | `/api/v1/job-applications/{application_id}` | ✅ | ✅ | ✅ | — | — |
| PATCH | `/api/v1/job-applications/{application_id}` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/job-applications/{application_id}/assign` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/job-applications/{application_id}/assignments` | ✅ | ✅ | ✅ | — | — |
| DELETE | `/api/v1/job-applications/{application_id}/assignments/{reviewer_user_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/job-applications/{application_id}/attachments` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/job-applications/{application_id}/attachments` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/job-applications/{application_id}/attachments/upload` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/job-applications/{application_id}/attachments/{attachment_id}/download` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/job-applications/{application_id}/notes` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/job-applications/{application_id}/notes` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/job-applications/{application_id}/reviews` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/job-applications/{application_id}/reviews` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/job-applications/{application_id}/timeline` | ✅ | ✅ | ✅ | — | — |

### catalog-devices

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/catalog/devices/` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/catalog/devices/` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/catalog/devices/renewal` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/catalog/devices/{device_id}` | ✅ | ✅ | ✅ | — | — |
| PUT | `/api/v1/catalog/devices/{device_id}` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/catalog/devices/{device_id}/links` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/catalog/devices/{device_id}/links/{link_id}` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/catalog/devices/{device_id}/links/{link_id}/check` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/catalog/devices/{device_id}/summary` | ✅ | ✅ | ✅ | — | — |

### clients

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/client-contacts/` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/client-contacts/` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/client-contacts/{contact_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/client-contacts/{contact_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/client-services/` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/client-services/` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/client-services/{cs_id}` | ✅ | ✅ | — | — | — |
| PATCH | `/api/v1/client-services/{cs_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/client-sites/` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/client-sites/` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/client-sites/{site_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/client-sites/{site_id}` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/clients/` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/clients/export-xlsx` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/clients/{client_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/clients/{client_id}` | ✅ | ✅ | ✅ | ✅ | — |
| PUT | `/api/v1/clients/{client_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/clients/{client_id}/access` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/clients/{client_id}/access` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/clients/{client_id}/access/candidates` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/clients/{client_id}/access/{user_id}` | ✅ | ✅ | — | — | — |

### collaborators

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/collaborators/` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/collaborators/` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/collaborators/{profile_id}` | ✅ | ✅ | — | — | — |
| PATCH | `/api/v1/collaborators/{profile_id}` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/collaborators/{profile_id}/photo` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/collaborators/{profile_id}/photo` | ✅ | ✅ | ✅ | — | — |

### deployments

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/deployments` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/deployments` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| DELETE | `/api/v1/deployments/{deployment_id:int}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/deployments/{deployment_id:int}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/deployments/{deployment_id:int}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |

### devices

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/device-configs/` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/device-configs/` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/device-connections/` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/device-connections/` | ✅ | ✅ | ✅ | — | — |
| DELETE | `/api/v1/device-connections/{connection_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/devices/` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/devices/` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/devices/export-xlsx` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/devices/mine/export-xlsx` | — | — | — | ✅ | — |
| GET | `/api/v1/devices/topology` | ✅ | ✅ | ✅ | ✅ | — |
| GET | `/api/v1/devices/topology/export/pdf` | ✅ | ✅ | ✅ | — | — |
| DELETE | `/api/v1/devices/{device_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/devices/{device_id}` | ✅ | ✅ | ✅ | ✅ | — |
| PATCH | `/api/v1/devices/{device_id}` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/devices/{device_id}/topology/deduce-connections` | ✅ | ✅ | ✅ | — | — |

### hardening

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/hardening/evaluate` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/hardening/export/pdf` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/hardening/rules` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/hardening/summary` | ✅ | ✅ | ✅ | — | — |

### ideas

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/project-ideas` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/project-ideas` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/project-ideas/{idea_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/project-ideas/{idea_id}` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/project-ideas/{idea_id}/convert` | ✅ | ✅ | — | — | — |

### integrations

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/collection/snapshots` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/integrations/` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/integrations/` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/integrations/test-connection` | ✅ | ✅ | ✅ | — | — |
| DELETE | `/api/v1/integrations/{integration_id}` | ✅ | — | — | — | — |
| GET | `/api/v1/integrations/{integration_id}` | ✅ | ✅ | ✅ | ✅ | — |
| PATCH | `/api/v1/integrations/{integration_id}` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/integrations/{integration_id}/collect` | ✅ | ✅ | ✅ | — | — |
| DELETE | `/api/v1/integrations/{integration_id}/credentials` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/integrations/{integration_id}/credentials` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/security-events/` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/security-events/summary` | ✅ | ✅ | ✅ | — | — |

### leads

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/leads/` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/leads/` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/leads/export-xlsx` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/leads/{lead_id}` | ✅ | — | — | — | — |
| PATCH | `/api/v1/leads/{lead_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/leads/{lead_id}` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/leads/{lead_id}/convert` | ✅ | ✅ | — | — | — |

### netdoctor

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/netdoctor/guided-tree` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/netdoctor/issues` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/netdoctor/issues/{code}` | ✅ | ✅ | ✅ | — | — |

### office

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/office` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/office/heartbeat` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/office/me` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |

### projects

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/acceptance-cases/projects/{project_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/acceptance-cases/projects/{project_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/acceptance-cases/projects/{project_id}/acta` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/acceptance-cases/projects/{project_id}/coverage` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| DELETE | `/api/v1/acceptance-cases/{case_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/acceptance-cases/{case_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/acceptance-cases/{case_id}/decision` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/acceptance-cases/{case_id}/requirements` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/alliances/partners` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/alliances/projects` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/alliances/projects/{project_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/alliances/projects/{project_id}/assignments` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/alliances/projects/{project_id}/deliveries` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/alliances/projects/{project_id}/profit` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/alliances/projects/{project_id}/profit/agreements` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/alliances/projects/{project_id}/profit/{agreement_id}/confirm` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/alliances/projects/{project_id}/settlements` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/payment-milestones` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/payment-milestones/clients/{client_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/payment-milestones/projects/{project_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/payment-milestones/projects/{project_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/payment-milestones/projects/{project_id}/estimate` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/payment-milestones/projects/{project_id}/estimate` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/payment-milestones/projects/{project_id}/estimate/hours` | — | — | ✅ | — | — |
| POST | `/api/v1/payment-milestones/projects/{project_id}/estimate/milestones` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/payment-milestones/projects/{project_id}/estimate/review` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/payment-milestones/{milestone_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/payment-milestones/{milestone_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/project-docs` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/project-docs` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/project-docs/from-template` | ✅ | ✅ | ✅ | — | — |
| PUT | `/api/v1/project-docs/{doc_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/project-docs/{doc_id}/client-decision` | — | — | — | ✅ | — |
| GET | `/api/v1/project-docs/{doc_id}/download` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/project-docs/{doc_id}/file` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/project-docs/{doc_id}/toggle` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/project-docs/{doc_id}/verify` | ✅ | — | — | — | — |
| GET | `/api/v1/project-docs/{doc_id}/versions` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/project-docs/{doc_id}/versions/{version}/restore` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/project-members` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/project-members` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/project-members/{member_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/project-recommendations` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/project-requirements` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/project-requirements` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/project-requirements/{requirement_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/project-teams` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/project-teams` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/projects/` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/projects/summaries/available` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/projects/{project_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/projects/{project_id}` | ✅ | ✅ | ✅ | ✅ | — |
| PUT | `/api/v1/projects/{project_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/projects/{project_id}/client` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/projects/{project_id}/evidence` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/projects/{project_id}/evidence` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| DELETE | `/api/v1/projects/{project_id}/evidence/{ev_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/projects/{project_id}/evidence/{ev_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/projects/{project_id}/links` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/projects/{project_id}/links` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/projects/{project_id}/links/{link_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/projects/{project_id}/plan` | ✅ | ✅ | ✅ | — | — |
| DELETE | `/api/v1/projects/{project_id}/plan/draft` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/projects/{project_id}/plan/draft` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/projects/{project_id}/plan/draft` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/projects/{project_id}/plan/draft/approve` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/projects/{project_id}/plan/steps/{paso_id}/assignment` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/projects/{project_id}/plan/steps/{paso_id}/status` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/projects/{project_id}/repositories` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/projects/{project_id}/repositories` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/projects/{project_id}/repositories/access-requests` | ✅ | ✅ | ✅ | — | — |
| PUT | `/api/v1/projects/{project_id}/repositories/access-requests/{req_id}` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/projects/{project_id}/repositories/{repo_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/projects/{project_id}/repositories/{repo_id}` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/projects/{project_id}/repositories/{repo_id}/access-requests` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/projects/{project_id}/team-certifications` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/projects/{project_id}/team-confirmation` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/projects/{project_id}/team-preview` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/requirements/items/{item_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/requirements/items/{item_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/requirements/projects/{project_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/requirements/projects/{project_id}/approval` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/requirements/projects/{project_id}/approval` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/requirements/projects/{project_id}/versions` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| DELETE | `/api/v1/requirements/versions/{version_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/requirements/versions/{version_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/requirements/versions/{version_id}/decision` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/requirements/versions/{version_id}/items` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/requirements/versions/{version_id}/send` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/tracking/projects/{project_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/tracking/projects/{project_id}/devices` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/tracking/projects/{project_id}/inbox` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/tracking/projects/{project_id}/inbox` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/tracking/projects/{project_id}/inbox/{message_id}/task` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PATCH | `/api/v1/tracking/projects/{project_id}/phase` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/tracking/projects/{project_id}/phases` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/tracking/projects/{project_id}/phases` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/tracking/projects/{project_id}/phases/github` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/tracking/projects/{project_id}/phases/sync-github` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/tracking/projects/{project_id}/updates` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PATCH | `/api/v1/tracking/tasks/{task_id}/phase` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/workflow-templates` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/workflow-templates` | ✅ | — | — | — | — |
| POST | `/api/v1/workflow-templates/catalog` | ✅ | — | — | — | — |
| GET | `/api/v1/workflow-templates/stacks` | ✅ | ✅ | ✅ | — | — |
| DELETE | `/api/v1/workflow-templates/{version_id}` | ✅ | — | — | — | — |
| PUT | `/api/v1/workflow-templates/{version_id}` | ✅ | — | — | — | — |
| POST | `/api/v1/workflow-templates/{version_id}/publish` | ✅ | — | — | — | — |
| POST | `/api/v1/workflow-templates/{version_id}/retire` | ✅ | — | — | — | — |
| POST | `/api/v1/workflow-templates/{version_id}/versions` | ✅ | — | — | — | — |

### quotes

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/quotes` | ✅ | ✅ | — | ✅ | — |
| GET | `/api/v1/quotes/review-policy` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/quotes/review-policy` | ✅ | — | — | — | — |
| GET | `/api/v1/quotes/{quote_id}` | ✅ | ✅ | — | ✅ | — |
| PUT | `/api/v1/quotes/{quote_id}` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/quotes/{quote_id}/decision` | ✅ | ✅ | — | ✅ | — |
| GET | `/api/v1/quotes/{quote_id}/pdf` | ✅ | ✅ | — | ✅ | — |
| POST | `/api/v1/quotes/{quote_id}/review` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/quotes/{quote_id}/send` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/quotes/{quote_id}/versions` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/work-requests` | ✅ | ✅ | — | ✅ | — |
| POST | `/api/v1/work-requests` | ✅ | ✅ | — | ✅ | — |
| GET | `/api/v1/work-requests/{request_id}` | ✅ | ✅ | — | ✅ | — |
| POST | `/api/v1/work-requests/{request_id}/quotes` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/work-requests/{request_id}/status` | ✅ | ✅ | — | — | — |

### reports

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/dashboard/summary` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/reports/` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/reports/` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/reports/consolidated-pdf` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/reports/consolidated-xlsx` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/reports/last-exports` | ✅ | ✅ | ✅ | ✅ | — |
| GET | `/api/v1/reports/runs` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/reports/{report_id}/run` | ✅ | ✅ | — | — | — |

### reviews

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/security-reviews/` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/security-reviews/` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/security-reviews/export-xlsx` | ✅ | ✅ | ✅ | — | — |
| PATCH | `/api/v1/security-reviews/findings/{finding_id}` | ✅ | ✅ | ✅ | — | — |
| DELETE | `/api/v1/security-reviews/{review_id}` | ✅ | — | — | — | — |
| GET | `/api/v1/security-reviews/{review_id}` | ✅ | ✅ | ✅ | ✅ | — |
| PATCH | `/api/v1/security-reviews/{review_id}` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/security-reviews/{review_id}/attachments` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/security-reviews/{review_id}/checklist` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/security-reviews/{review_id}/findings` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/security-reviews/{review_id}/pdf` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/security-reviews/{review_id}/recommendations` | ✅ | ✅ | ✅ | — | — |

### risks

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/risk-scoring/hosts` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/risks/` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/risks/` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/risks/assets` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/risks/assets` | ✅ | ✅ | ✅ | — | — |
| DELETE | `/api/v1/risks/assets/{asset_id}` | ✅ | ✅ | ✅ | — | — |
| PUT | `/api/v1/risks/assets/{asset_id}` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/risks/clients/{client_id}/threshold` | ✅ | ✅ | ✅ | — | — |
| PUT | `/api/v1/risks/clients/{client_id}/threshold` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/risks/heatmap` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/risks/threats` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/risks/threats` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/risks/vulnerabilities` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/risks/vulnerabilities` | ✅ | ✅ | ✅ | — | — |
| DELETE | `/api/v1/risks/{risk_id}` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/risks/{risk_id}` | ✅ | ✅ | ✅ | — | — |
| PUT | `/api/v1/risks/{risk_id}` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/risks/{risk_id}/accept` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/risks/{risk_id}/associations` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/risks/{risk_id}/controls` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/risks/{risk_id}/controls/{risk_control_id}` | ✅ | ✅ | — | — | — |
| PATCH | `/api/v1/risks/{risk_id}/controls/{risk_control_id}` | ✅ | ✅ | — | — | — |

### services

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| POST | `/api/v1/services/` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/services/homepage` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| GET | `/api/v1/services/homepage/manage` | ✅ | — | — | — | — |
| PUT | `/api/v1/services/homepage/manage` | ✅ | — | — | — | — |
| DELETE | `/api/v1/services/homepage/manage/{service_id}/media/{slot}` | ✅ | — | — | — | — |
| GET | `/api/v1/services/homepage/manage/{service_id}/media/{slot}` | ✅ | — | — | — | — |
| POST | `/api/v1/services/homepage/manage/{service_id}/media/{slot}` | ✅ | — | — | — | — |
| GET | `/api/v1/services/homepage/media/{service_id}/{slot}` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| GET | `/api/v1/services/my-capabilities` | — | — | ✅ | — | ✅ |
| GET | `/api/v1/services/requests` | ✅ | ✅ | — | ✅ | — |
| POST | `/api/v1/services/requests` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PATCH | `/api/v1/services/requests/{request_id}` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/services/requests/{request_id}/convert` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/services/revisions/open` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/services/{service_id}` | ✅ | — | — | — | — |
| PATCH | `/api/v1/services/{service_id}/area` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/services/{service_id}/capabilities` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/services/{service_id}/capabilities/profiles/{user_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/services/{service_id}/capabilities/profiles/{user_id}` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/services/{service_id}/capabilities/skills/{skill_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/services/{service_id}/capabilities/skills/{skill_id}` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/services/{service_id}/draft` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/services/{service_id}/draft` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/services/{service_id}/draft/publish` | ✅ | — | — | — | — |
| POST | `/api/v1/services/{service_id}/draft/return` | ✅ | — | — | — | — |
| POST | `/api/v1/services/{service_id}/draft/submit` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/services/{service_id}/revisions` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/services/{service_id}/revisions/{revision_id}/restore` | ✅ | ✅ | — | — | — |

### sgsi

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| DELETE | `/api/v1/architecture/elements/{element_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/architecture/elements/{element_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/architecture/models` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/architecture/models` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/architecture/models/{model_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/architecture/models/{model_id}` | ✅ | ✅ | ✅ | — | — |
| PUT | `/api/v1/architecture/models/{model_id}` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/architecture/models/{model_id}/elements` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/architecture/models/{model_id}/relationships` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/architecture/models/{model_id}/sync-technology` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/architecture/relationships/{relationship_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/architecture/relationships/{relationship_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/audits/` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/audits/` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/audits/cobit-objectives` | ✅ | ✅ | ✅ | — | — |
| PUT | `/api/v1/audits/{audit_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/audits/{audit_id}/plan-pdf` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/audits/{audit_id}/program` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/audits/{audit_id}/program` | ✅ | ✅ | ✅ | — | — |
| DELETE | `/api/v1/audits/{audit_id}/program/{item_id}` | ✅ | ✅ | ✅ | — | — |
| PATCH | `/api/v1/audits/{audit_id}/program/{item_id}` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/compliance/controls` | ✅ | ✅ | ✅ | — | — |
| PUT | `/api/v1/compliance/controls/{control_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/compliance/evidence/configurations` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/compliance/evidence/devices` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/compliance/evidence/findings` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/compliance/evidence/incidents` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/compliance/evidence/portal-access` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/compliance/soa` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/compliance/soa/export-xlsx` | ✅ | ✅ | ✅ | — | — |

### soc-report

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/health-score` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/health-score/export/pdf` | ✅ | ✅ | ✅ | — | — |

### solutions

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/solutions` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/solutions` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/solutions/related/{project_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/solutions/{solution_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/solutions/{solution_id}/items` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/solutions/{solution_id}/prospects` | ✅ | ✅ | — | — | — |

### systems

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/client-systems` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/client-systems` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| DELETE | `/api/v1/client-systems/environments/{env_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/client-systems/environments/{env_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| DELETE | `/api/v1/client-systems/{system_id:int}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/client-systems/{system_id:int}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/client-systems/{system_id:int}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/client-systems/{system_id:int}/environments` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/client-systems/{system_id:int}/maintenance` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/client-systems/{system_id:int}/maintenance` | ✅ | ✅ | — | — | — |

### tasks

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/project-tasks/` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/project-tasks/` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/project-tasks/evidence` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/project-tasks/evidence/tickets/{ticket_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/project-tasks/evidence/tickets/{ticket_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/project-tasks/github` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/project-tasks/github/team` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/project-tasks/{task_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/project-tasks/{task_id}` | ✅ | ✅ | — | — | — |
| PATCH | `/api/v1/project-tasks/{task_id}/status` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/time-entries` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/time-entries/mine` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/time-entries/summary` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/time-entries/{entry_id}` | ✅ | ✅ | ✅ | — | — |
| PUT | `/api/v1/time-entries/{entry_id}` | ✅ | ✅ | ✅ | — | — |

### tickets

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/support-tickets/` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/support-tickets/` | ✅ | ✅ | ✅ | ✅ | — |
| GET | `/api/v1/support-tickets/export-xlsx` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/support-tickets/from-finding/{finding_id}` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/support-tickets/import` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/support-tickets/stats` | ✅ | ✅ | ✅ | — | — |
| DELETE | `/api/v1/support-tickets/{ticket_id}` | ✅ | — | — | — | — |
| GET | `/api/v1/support-tickets/{ticket_id}` | ✅ | ✅ | ✅ | ✅ | — |
| PATCH | `/api/v1/support-tickets/{ticket_id}` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/support-tickets/{ticket_id}/client-decision` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/support-tickets/{ticket_id}/convert` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/support-tickets/{ticket_id}/estimate` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/support-tickets/{ticket_id}/events` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/support-tickets/{ticket_id}/messages` | — | — | — | ✅ | — |

### training

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/growth/levels` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/growth/me` | — | — | ✅ | — | — |
| GET | `/api/v1/growth/pending-tasks` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/growth/reviews/{review_id}` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/growth/tasks/{task_id}/review` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/growth/team` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/growth/team/{user_id}/level` | ✅ | — | — | — | — |
| POST | `/api/v1/growth/team/{user_id}/promote` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/skills/` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| POST | `/api/v1/skills/` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/skills/approvals/pending-count` | ✅ | — | — | — | — |
| GET | `/api/v1/skills/user-skills` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/skills/user-skills` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/skills/user-skills/{user_skill_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/skills/user-skills/{user_skill_id}/verify` | ✅ | — | — | — | — |
| GET | `/api/v1/study/me` | ✅ | ✅ | ✅ | ✅ | — |
| GET | `/api/v1/study/me/{enrollment_id}` | ✅ | ✅ | ✅ | ✅ | — |
| PATCH | `/api/v1/study/me/{enrollment_id}/modules/{module_id}` | ✅ | ✅ | ✅ | ✅ | — |
| PATCH | `/api/v1/study/modules/{module_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/study/plans` | ✅ | ✅ | ✅ | ✅ | — |
| GET | `/api/v1/study/plans/{plan_id}` | ✅ | ✅ | ✅ | ✅ | — |
| PATCH | `/api/v1/study/plans/{plan_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/study/plans/{plan_id}/assign` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/study/plans/{plan_id}/enroll` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/study/plans/{plan_id}/repository-access` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/study/progress/{progress_id}/validate` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/study/repository-access` | ✅ | ✅ | ✅ | ✅ | — |
| PUT | `/api/v1/study/repository-access/{request_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/study/team` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/study/team/{enrollment_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/user-certifications/` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/user-certifications/` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/user-certifications/matrix` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/user-certifications/{cert_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/user-certifications/{cert_id}/file` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/user-certifications/{cert_id}/file` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/user-certifications/{cert_id}/verify` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |

### users

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| POST | `/api/v1/users/` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/users/{user_id}` | ✅ | — | — | — | — |
| PUT | `/api/v1/users/{user_id}` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/users/{user_id}/archive` | ✅ | — | — | — | — |
| POST | `/api/v1/users/{user_id}/password-link` | ✅ | — | — | — | — |
| POST | `/api/v1/users/{user_id}/recovery-email` | ✅ | ✅ | — | — | — |

### vulnerabilities

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/vulnerability-inventory/devices` | ✅ | ✅ | ✅ | — | — |

### work-orders

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/work-orders` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/work-orders/import/confirm` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/work-orders/import/preview` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/work-orders/import/template` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/work-orders/ratings/summary` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/work-orders/{order_id}` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/work-orders/{order_id}/assign` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/work-orders/{order_id}/projects` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PATCH | `/api/v1/work-orders/{order_id}/projects` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/work-orders/{order_id}/projects/{project_id}/delivery` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/work-orders/{order_id}/projects/{project_id}/delivery` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/work-orders/{order_id}/projects/{project_id}/delivery/approve` | ✅ | ✅ | — | — | — |
| POST | `/api/v1/work-orders/{order_id}/rating` | — | — | — | ✅ | — |
| POST | `/api/v1/work-orders/{order_id}/status` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |

### work-windows

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/api/v1/work-windows/` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/work-windows/` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/work-windows/{window_id}` | ✅ | ✅ | ✅ | ✅ | — |
| POST | `/api/v1/work-windows/{window_id}/decision` | — | — | — | ✅ | — |
| POST | `/api/v1/work-windows/{window_id}/status` | ✅ | ✅ | ✅ | — | — |

### (sin módulo)

| Método | Ruta | SA | AD | CO | CL | PA |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GET | `/` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| GET | `/api/v1/` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| GET | `/api/v1/alerts/active` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/alerts/refresh` | ✅ | — | — | — | — |
| GET | `/api/v1/alerts/thresholds` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/alerts/thresholds` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/areas` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/areas` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/areas/{area_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/areas/{area_id}/usage` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/audit-logs/` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/audit-logs/export` | ✅ | ✅ | — | — | — |
| DELETE | `/api/v1/auth/avatar` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/auth/avatar` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/auth/avatar/dibujado` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/auth/change-password` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/auth/google` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| GET | `/api/v1/auth/google/config` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| POST | `/api/v1/auth/login` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| POST | `/api/v1/auth/logout` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| GET | `/api/v1/auth/me` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/auth/password-link` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| PATCH | `/api/v1/auth/profile` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/auth/recovery/code` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| POST | `/api/v1/auth/recovery/codes` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/auth/recovery/request` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| GET | `/api/v1/business-lines/` | ✅ | — | — | — | — |
| POST | `/api/v1/business-lines/` | ✅ | — | — | — | — |
| GET | `/api/v1/business-lines/access` | ✅ | — | — | — | — |
| PUT | `/api/v1/business-lines/access/{user_id}` | ✅ | — | — | — | — |
| GET | `/api/v1/business-lines/access/{user_id}/clients` | ✅ | — | — | — | — |
| POST | `/api/v1/business-lines/catalog` | ✅ | — | — | — | — |
| GET | `/api/v1/business-lines/classification` | ✅ | — | — | — | — |
| GET | `/api/v1/business-lines/classification/applications` | ✅ | — | — | — | — |
| PUT | `/api/v1/business-lines/classification/applications/{application_id}` | ✅ | — | — | — | — |
| PUT | `/api/v1/business-lines/classification/{entity}/{entity_id}` | ✅ | — | — | — | — |
| GET | `/api/v1/business-lines/me` | ✅ | ✅ | ✅ | — | — |
| PATCH | `/api/v1/business-lines/{line_id}` | ✅ | — | — | — | — |
| GET | `/api/v1/capsulas` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| GET | `/api/v1/client-notices` | — | — | — | ✅ | — |
| POST | `/api/v1/client-notices/read` | — | — | — | ✅ | — |
| POST | `/api/v1/client-notices/read-all` | — | — | — | ✅ | — |
| GET | `/api/v1/clients/` | ✅ | ✅ | ✅ | ✅ | — |
| GET | `/api/v1/dashboard-goals` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| PUT | `/api/v1/dashboard-goals` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/doc-types` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| POST | `/api/v1/doc-types` | ✅ | — | — | — | — |
| PUT | `/api/v1/doc-types/{doc_type_id}` | ✅ | — | — | — | — |
| GET | `/api/v1/module-access` | ✅ | — | — | — | — |
| PUT | `/api/v1/module-access/lines/{line_id}` | ✅ | — | — | — | — |
| GET | `/api/v1/module-access/matrix` | ✅ | — | — | — | — |
| GET | `/api/v1/module-access/me` | ✅ | ✅ | ✅ | — | — |
| GET | `/api/v1/module-access/templates` | ✅ | — | — | — | — |
| PUT | `/api/v1/module-access/{user_id}` | ✅ | — | — | — | — |
| PUT | `/api/v1/module-access/{user_id}/levels` | ✅ | — | — | — | — |
| GET | `/api/v1/module-access/{user_id}/templates/{template_id}` | ✅ | — | — | — | — |
| PUT | `/api/v1/module-access/{user_id}/templates/{template_id}` | ✅ | — | — | — | — |
| GET | `/api/v1/navigation/config` | ✅ | — | — | — | — |
| PUT | `/api/v1/navigation/config` | ✅ | — | — | — | — |
| GET | `/api/v1/navigation/me` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/navigation/public` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| GET | `/api/v1/organizations/` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/products` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/products` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/products/manage` | ✅ | ✅ | — | — | — |
| PATCH | `/api/v1/products/{product_id}` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/products/{product_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/products/{product_id}/usage` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/project-types` | ✅ | ✅ | ✅ | — | — |
| POST | `/api/v1/project-types` | ✅ | ✅ | — | — | — |
| PUT | `/api/v1/project-types/{type_id}` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/project-types/{type_id}/usage` | ✅ | ✅ | — | — | — |
| GET | `/api/v1/projects/` | ✅ | ✅ | ✅ | ✅ | — |
| GET | `/api/v1/search` | ✅ | ✅ | ✅ | ✅ | — |
| GET | `/api/v1/services/` | 🔑 | 🔑 | 🔑 | 🔑 | 🔑 |
| GET | `/api/v1/users/` | ✅ | ✅ | — | — | — |
| GET | `/health` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |
| GET | `/health/ready` | 🌐 | 🌐 | 🌐 | 🌐 | 🌐 |

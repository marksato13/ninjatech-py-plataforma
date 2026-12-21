# Ninja Tech · Mapa del sistema

Base de revisión · [versión #510](https://github.com/marksato13/py-00/pull/510), con el mismo árbol de aplicación que `develop` en `3a5e9bf`. El código incluye vinculación estable de Google. Su disponibilidad se configura por ambiente. El mapa se deriva de los archivos versionados.

[Módulos, recorridos y cambios](MODULOS-Y-CAMBIOS.md) · [Decisiones por entorno](ENTORNOS-Y-LIMITES.md) · [Controles de acceso](../GUIAS/matriz-de-acceso-por-rol.md)

## Explorar el sistema sin levantarlo

Desde `PY-MK/backend`, usa el entorno de Python con las dependencias de `requirements.txt` y ejecuta el siguiente comando en una carpeta de trabajo local.

```sh
python -m scripts.mapa_sistema mapa-local.html
```

Abre el HTML en un navegador. En **Recorridos** elige uno de los cinco perfiles o un visitante. Cada paso permite buscar una ruta de Next.js, una operación de la API o las relaciones de una tabla. En **Base de datos** selecciona `projects` y sigue `client_id` hasta `clients`. La vista API usa el generador de la matriz de permisos para mostrar la primera condición de acceso. Al volver a Recorridos se conserva el perfil seleccionado.

El [generador](../../PY-MK/backend/scripts/mapa_sistema.py) lee `page.tsx`, OpenAPI y los metadatos de SQLAlchemy. Incluye todas las cápsulas del código y no consulta registros. Los recorridos se mantienen a mano en la [plantilla](../../PY-MK/backend/scripts/mapa_sistema.html). Una referencia ausente queda marcada para revisar. El HTML contiene estructura interna y debe quedarse fuera de la web pública y del repositorio. El inventario puede diferir de las rutas habilitadas en un despliegue concreto.

## Desde dónde entra cada persona

```mermaid
flowchart LR
  V[Visitante] --> W[Web corporativa]
  W --> F[Servicios, proyectos y contacto]
  F --> L[Captación comercial]
  W --> S[Acceso común · /login]
  S --> P[Correo y clave]
  S --> G[Google si está habilitado]
  P --> I[API de identidad]
  G --> I
  I --> A{Cuenta habilitada}
  A -->|Requiere primera clave| K[Configurar en /clave]
  A -->|Cliente| C[Portal · /portal]
  A -->|Aliado| R[Proyectos · /portal/projects]
  A -->|Equipo| E[Panel · /dashboard]
  A -->|Sin acceso| X[Recuperación o administrador]
  E --> D[Operaciones y contenidos autorizados]
  L --> D
  classDef public fill:#e0f2fe,stroke:#0369a1,color:#082f49
  classDef internal fill:#ede9fe,stroke:#7c3aed,color:#2e1065
  classDef client fill:#ccfbf1,stroke:#0f766e,color:#134e4a
  class W,F,L public
  class E,D internal
  class C,R client
```

Para el primer ingreso con clave temporal se usa la ruta de cambio obligatorio. La API exige completar ese paso antes de permitir la vinculación con Google. Una cuenta desconocida requiere gestión por el administrador. El intento de ingreso no da de alta a la persona ni envía un mensaje.

| Persona | Primer destino | Qué debería resolver al entrar | Control que debe probar QA |
| --- | --- | --- | --- |
| Público | `/` | Encontrar un servicio, consultar proyectos publicados o enviar una solicitud | Un borrador sigue fuera del sitio |
| Superadmin | `/dashboard` | Gestionar usuarios y permisos de su organización | Otra organización queda fuera de su alcance |
| Admin | `/dashboard` | Revisar cartera, solicitudes y proyectos de sus líneas | Proyectos de detalle restringido respetan su resumen y membresía |
| Colaborador | `/dashboard` | Ver su trabajo y entregar evidencia | Rechazar acciones administrativas desde la API |
| Cliente | `/portal` | Revisar sus entregas, documentos y tickets | Un segundo cliente no puede descargar el documento |
| Aliado | `/portal/projects` | Colaborar en los proyectos que le asignaron | No recibe el catálogo interno ni otros proyectos |

Cruzar cada acción con la [matriz de permisos por ruta](../GUIAS/matriz-de-acceso-por-rol.md). Los destinos se determinan en el [servicio de acceso](../../PY-MK/backend/app/modules/auth/services/auth_service.py). Las restricciones se vuelven a comprobar en [la API](../../PY-MK/backend/app/common/deps/auth.py) y en los [controles del portal](../../PY-MK/frontend/src/components/dashboard/portal-guard.tsx).

## Arquitectura ejecutable

```mermaid
flowchart TB
  B[Navegador] -->|HTTPS| C[Caddy]
  C --> N[Next.js · web, panel y portal]
  C -->|/api/v1| F[FastAPI]
  N -->|Cliente HTTP y proxy de Next| F
  F --> P[Identidad, permisos y alcance]
  P --> V[Clientes, solicitudes y cotización]
  P --> E[Proyectos, tareas y entregas]
  P --> T[Soporte, activos y reportes]
  P --> A[Usuarios y auditoría]
  V --> Q[SQLAlchemy]
  E --> Q
  T --> Q
  A --> Q
  Q --> D[(PostgreSQL)]
  M[Alembic] -->|Esquema versionado| D
  F --> S[Archivos del entorno]
  F -.->|Correo transaccional| SMTP[Brevo]
  E -.->|Sincronización configurada| GH[GitHub]
  B -.->|Consentimiento| G[Google Identity Services]
  G -.->|Credencial al navegador| B
```

Fuentes de implementación · [Caddy](../../PY-MK/infra/Caddyfile), [rewrites de Next.js](../../PY-MK/frontend/next.config.ts), [cliente HTTP](../../PY-MK/frontend/src/lib/api/client.ts), [registro de módulos](../../PY-MK/backend/app/api/router.py), [servicios en producción](../../PY-MK/infra/docker-compose.prod.yml). Las conexiones externas se activan por entorno.

## Datos que enlazan el trabajo

```mermaid
erDiagram
  organizations ||--o{ users : agrupa
  roles ||--o{ users : asigna
  organizations ||--o{ clients : atiende
  users ||--o| client_profiles : identifica
  clients ||--o{ client_profiles : autoriza
  organizations ||--o{ projects : gestiona
  clients |o--o{ projects : encarga
  projects ||--o{ project_members : incluye
  users ||--o{ project_members : participa
  users ||--o{ alliance_assignments : colabora
  projects ||--o{ alliance_assignments : admite
  alliance_partners ||--o{ alliance_assignments : asocia
  alliance_assignments ||--o{ alliance_deliveries : entrega
  users |o--o{ audit_logs : actua
  users ||--o{ account_recovery : recupera
```

Las asignaciones de aliados se consultan en [Alianzas](../../PY-MK/backend/app/modules/alliances/router.py) mediante `/alliances/projects/{project_id}`. La pantalla del cliente consulta el módulo de proyectos. Una empresa cliente puede tener varias personas con acceso. Una cuenta de usuario mantiene sus permisos propios y su participación en proyectos. La organización se obtiene de la sesión del servidor. Algunas filas de auditoría conservan la acción después de desvincular al actor.

Consultar [diccionario de datos](../DICCIONARIO-DE-DATOS.md), [modelos](../../PY-MK/backend/app/db/models/), [equipo de proyecto](../../PY-MK/backend/app/db/models/project_member.py) y [perfil de cliente](../../PY-MK/backend/app/db/models/client_profile.py).

## Del requerimiento al cierre

| Requisito | Dónde se define | Evidencia de aceptación |
| --- | --- | --- |
| 01-P-06 · Ingreso con Google | [Roles y accesos](../IMPLEMENTACION/01-ROLES-Y-ACCESOS.md) | Cuenta habilitada, rol y organización correctos, auditoría y rechazos |
| Acceso por proyecto | [Matriz](../GUIAS/matriz-de-acceso-por-rol.md) | Comparar integrante con persona externa por UI y petición directa |
| Sitio público | [Aplicación Next](../../PY-MK/frontend/src/app/) | Contenido publicado visible y solicitud rastreable hasta comercial |
| Despliegue | [Guía de Ninja Dev](../NINJA-DEV/05-DESPLIEGUES.md) | Revisión, entorno, prueba funcional y forma de volver atrás |

Los diagramas se editan como texto con [Mermaid](https://github.com/mermaid-js/mermaid). Si cambia una ruta, relación o permiso, actualiza el mapa y sus pruebas dentro del mismo PR. [Entornos y decisiones](ENTORNOS-Y-LIMITES.md) · [Activación de Google](ACCESO-GOOGLE.md).

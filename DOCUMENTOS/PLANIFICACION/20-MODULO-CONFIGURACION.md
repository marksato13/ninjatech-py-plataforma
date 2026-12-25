# Módulo 20 · Configuración del sistema

[Implementación y evidencia](../IMPLEMENTACION/20-MODULO-CONFIGURACION.md) · Revisión del 2026-12-14. Queda la decisión de catálogo global (20-P-10).

**Ruta:** `/dashboard/settings`
**Acceso:** Administración gestiona sus catálogos. Solo `super_admin` mantiene tipos de documento.
**Backend** · `modules/catalogs`, `modules/docs` y `modules/alerts`.

---

## ¿Qué es?

El panel reúne los catálogos que alimentan los selectores de proyectos y servicios. También enlaza a los procedimientos y la gestión de líneas, accesos y menús en las rutas `/dashboard/settings/procedimientos`, `/dashboard/settings/lineas`, `/dashboard/settings/accesos` y `/dashboard/settings/menus`.

---

## Pestañas

| Pestaña | Tabla | Acciones en [Configuración](../../PY-MK/frontend/src/app/%28admin%29/dashboard/settings/page.tsx#L206) |
|---|---|---|
| **Tipos de proyecto** | `project_types` | Listar, crear, renombrar, desactivar y reactivar. |
| **Áreas** | `areas` | Las mismas acciones y selección de Ninja Sec, Ninja Dev o ambas líneas. |
| **Productos** | `products` | Crear, editar, consultar uso, desactivar y reactivar. |
| **Tipos de documento** | `doc_types` | Listar nombre, alcance y estado. El formulario de alta admite un nombre de 2 a 100 caracteres y los alcances público, privado o ambos. La actualización de tipos se ofrece por API. |

---

## Entidades

Los campos se distribuyen entre cuatro catálogos. El modelo de [tipos de documento](19-MODULO-DOCUMENTOS.md) tiene su propio contrato.

| Campo | Descripción |
|---|---|
| `name` | Nombre único y legible |
| `slug` | Identificador estable en URLs y filtros (no aplica a `doc_types`) |
| `organization_id` | Nullable — un catálogo sin organización es **global del sistema** |
| `is_active` | Retiro lógico: deja de ofrecerse sin romper los registros que lo usan |
| `created_at` | Fecha de alta |

`doc_types` agrega `scope` (`public` / `private` / `both`).

---

## Funcionalidades

- Navegación por pestañas sin recargar la página
- La consulta `GET /products` alimenta los selectores. `GET /products/manage` permite consultar también los productos inactivos.
- Antes de desactivar un área, un tipo de proyecto o un producto en uso, el panel consulta `/usage`, muestra el número de dependencias y solicita confirmación.
- El contrato [`ProductUpdate`](../../PY-MK/backend/app/modules/catalogs/schemas/product.py#L19) admite el estado y la confirmación de desactivación.
- Distinción entre catálogos globales (`organization_id` nulo) y propios de la organización

---

## Acciones disponibles

| Acción | super_admin | admin | collaborator | client |
|---|:---:|:---:|:---:|:---:|
| Consultar áreas, tipos de proyecto y productos por API | ✅ | ✅ | ✅ | ❌ |
| Crear o editar tipos de documento | ✅ | ❌ | ❌ | ❌ |
| Crear o editar áreas y tipos de proyecto propios | ✅ | ✅ | ❌ | ❌ |
| Crear, editar, activar o desactivar productos | ✅ | ✅ | ❌ | ❌ |
| Consultar o cambiar umbrales por API | ✅ | ✅ | ❌ | ❌ |

## Reglas de negocio

1. Desactivar los registros con referencias en lugar de borrar su historial.
2. Conservar el `slug` tras el alta para mantener estables filtros y enlaces.
3. Las áreas y tipos de proyecto con organización nula son globales de lectura. La escritura requiere un registro propio.
4. La unicidad de los catálogos de áreas y tipos de proyecto incluye la organización. Los tipos de documento son globales.
5. Verificar en la API tanto la acción como el alcance permitido, aun si el menú está oculto.

## Alcance actual y límite

El [módulo de alertas](18-MODULO-ALERTAS.md) expone `GET /alerts/thresholds` y `PUT /alerts/thresholds`. Los valores predeterminados son 7 días para tickets vencidos y 30 para dispositivos sin revisión. En Configuración, la pestaña de umbrales permite consultar y guardar los valores de la organización (20-P-05).

La configuración de infraestructura sigue fuera del panel y se gestiona mediante variables de entorno en `infra/docker-compose.yml`.

- Credenciales y `JWT_SECRET_KEY`
- `CORS_ORIGINS`
- `DATABASE_URL`

## Contenidos · 20-P-12

Reúne en una sola sección del panel la edición de lo que se publica en la web. No añade un CMS externo.

1. **Inventario.** Listar qué textos e imágenes públicos se editan hoy desde el panel, cuáles viven en el código y quién los cambia.
2. **Sección Contenidos.** Agrupar las pantallas de edición existentes sin duplicar formularios ni rutas de la API.
3. **Publicación.** Añadir borrador, vista previa y aprobación, con la versión anterior recuperable.

**Se acepta cuando** un cambio pasa de borrador a la web con su aprobación registrada en auditoría, un borrador nunca es visible sin sesión, volver a la versión anterior funciona y otra organización recibe 404.

**Quién edita y quién aprueba** (decidido el 24 de diciembre de 2026). El administrador prepara el borrador y el superadministrador lo aprueba y publica. Los tres pasos están hechos; la [ficha](../IMPLEMENTACION/20-MODULO-CONFIGURACION.md) recoge la evidencia.

## Alta y edición de productos · 20-P-03

Configuración → Productos admite alta, edición y desactivación reversible. El nombre genera un identificador estable. Se permite retirar área o resumen de forma explícita. Se valida el área activa y visible, se rechazan duplicados y se exige confirmar la desactivación si hay proyectos vinculados.

El administrador o superadministrador crea productos con `POST /products`. El servidor determina la organización y el identificador. `PATCH /products/{id}` admite cambios parciales. `PUT /products/{id}` conserva el contrato de activación anterior. Omitir un campo lo conserva y enviar `null` en el área o resumen retira ese dato. El colaborador consulta productos activos. Los proyectos históricos conservan el vínculo cuando se archiva un producto.

# Módulo: Servicios

**Ruta:** `/dashboard/services` (admin) | `/portal/services` (cliente)
**Acceso:** `super_admin`, `admin` (gestión) | `client` (solicitar)

---

## ¿Qué es?

Catálogo de servicios que Ninja Tech ofrece a sus clientes. Los clientes pueden ver el catálogo y solicitar servicios desde su portal. El equipo admin gestiona el catálogo y el estado de las solicitudes.

---

## Catálogo de servicios (tipos)

Ejemplos de servicios que puede ofrecer Ninja Tech:
- Auditoría de seguridad externa
- Pen testing de aplicaciones web
- Monitoreo continuo de infraestructura
- Configuración y hardening de firewall
- Respuesta ante incidentes (IR)
- Capacitación en ciberseguridad
- Análisis de vulnerabilidades
- Cumplimiento normativo (ISO 27001, NIST)

---

## Estados de solicitud de servicio

```
NEW → REVIEW → CLOSED
```

| Estado | Color | Descripción |
|--------|-------|-------------|
| `NEW` | 🔵 Azul | Solicitud recién enviada |
| `REVIEW` | 🟡 Amarillo | En evaluación por el equipo |
| `CLOSED` | ⚫ Gris | Cerrada (aprobada, rechazada o completada) |

---

## Vista del catálogo (admin y cliente)

### Cards de servicio
- Borde izquierdo en color verde seguridad
- Icono de escudo
- Nombre del servicio
- Descripción
- Precio referencial (si aplica)
- Botón "Solicitar" (disponible para clientes y admin)

---

## Gestión de solicitudes (solo admin)

### Tabla de solicitudes
Columnas: ID, Cliente, Servicio, Estado, Fecha

### Acciones sobre solicitudes
- Transicionar de estado (NEW → REVIEW → CLOSED) con botones inline
- Ver detalle de la solicitud

---

## Acciones disponibles

| Acción | super_admin | admin | client |
|--------|:-----------:|:-----:|:------:|
| Ver catálogo | ✅ | ✅ | ✅ |
| Crear servicio en catálogo | ✅ | ✅ | ❌ |
| Solicitar servicio | ✅ | ✅ | ✅ |
| Ver solicitudes (todas) | ✅ | ✅ | Solo propias |
| Cambiar estado de solicitud | ✅ | ✅ | ❌ |
| Eliminar del catálogo | ✅ | ❌ | ❌ |

---

## Datos técnicos

- Catálogo: `GET /api/v1/services`
- Solicitudes: `GET /api/v1/services/requests`
- Nueva solicitud: `POST /api/v1/services/requests`
- Actualizar estado: `PATCH /api/v1/services/requests/{id}`

## 11-P-06 · Servicios destacados en portada

- El Super Admin selecciona servicios existentes de su organización, los ordena, los retira y configura los medios por tema.
- El sitio público usa una organización configurada en el servidor y publica solo la selección explícita con servicios activos y públicos. Sin configuración, la sección queda vacía.
- Los medios se cargan en la aplicación, con tipos y tamaños limitados, y las animaciones requieren un póster. El login conserva su ruta.
- Los cambios se auditan. El catálogo de servicios mantiene su comportamiento.
- Si un destacado pierde elegibilidad, conserva su selección y posición editorial hasta una retirada explícita. La portada lo oculta mientras no esté activo y público. El guardado compara la selección leída con la vigente y devuelve 409 si otro editor la cambió.
- Las animaciones de las tarjetas se reproducen una vez al entrar en vista, se pausan fuera de ella y conservan controles. Con movimiento reducido se muestra el póster.

## 11-P-09 · Páginas públicas interiores sobre la portada

- `/nosotros`, `/servicios`, `/proyectos`, `/contacto` y la presentación de `/login` usan la cabecera, los tokens, las escenas y el pie de la portada (11-P-08). Las rutas no cambian.
- Una sola marca, Ninja Tech, con tres áreas públicas: Ciberseguridad, Infraestructura y Desarrollo. La web no nombra líneas internas ni segmentos de cliente.
- Se conservan el menú público configurable, la autenticación, los destacados de servicio elegidos por el Super Admin, los proyectos publicables y sus criterios de evidencia. La nube sigue como trabajo en preparación, sin contratación.
- Las escenas cumplen las reglas de 11-P-08. En el acceso la escena queda quieta. El logo conserva su caja al cambiar de tema y mantiene la misma altura en ambos temas a 320 y 390 px.

## Comercial · 11-P-10

Separar catálogo y solicitudes. Asignar un área activa una sola vez, convertir en proyecto y restringir las relaciones según acceso. Ver [perfiles y criterios de aceptación](COMERCIAL.md).

## Evolución del catálogo y entrega

Ver [Catálogo de ofertas y ciclo de entrega](11A-CATALOGO-OFERTAS-Y-ENTREGA.md) para la clasificación, el recorrido comercial, la matriz de accesos y el plan por bloques.

## Preparación de la oferta y diagramas · 11-P-12

El catálogo interno diferencia formación, piloto, disponibilidad y pausa. Una
meta de aprendizaje exige un resultado verificable antes de ofertar la capacidad.
Las propuestas se preparan individualmente con revisión del alcance y publicación.
Cada paquete debe mostrar una composición legible en móvil, con herramientas,
servicios, cantidades y vigencias. Distinguir siempre ejemplos y vínculos reales.

## Alta de un paquete con sus servicios · 11-P-13

- Con permiso de escritura, desde cualquier plantilla de paquete se puede elegir entre crear cada componente o vincular una ficha del área. Cambiar de área invalida la selección. Un mismo servicio se vincula una sola vez.
- Guardar cantidades, unidades y duraciones. El editor abre la composición real con las herramientas y el estado de cada componente. Reutilizar una ficha conserva sus datos y su estado. En caso de error no debe quedar ninguna alta parcial.
- Paquete y fichas nuevas nacen inactivos, internos y auditados. Una meta de aprendizaje se conserva en la ficha que la exige. Mantener el circuito de revisión y las restricciones por organización y línea.
- Sin altas masivas, compras, envíos ni activación automática de servicios, mantenimientos o acuerdos de clientes.

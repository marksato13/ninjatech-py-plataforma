# Decisiones de arquitectura · Ninja Tech

## ADR 01 · Conservar una sola entrada y separar por audiencia

**Propuesta.** Conservar `/login` para los cinco perfiles. El servidor determina el destino y el alcance. En el sitio público usar “Ingresar” y en correos incluir enlaces al recurso. Si se incorpora el retorno al recurso tras autenticarse, aceptar únicamente rutas internas compatibles con el rol y comprobar acceso al recurso antes de mostrarlo.

| Superficie | Responsabilidad | Evolución propuesta |
| --- | --- | --- |
| Web pública | Descubrimiento, SEO y captación | Publicar solo datos aprobados y medir solicitudes válidas |
| Gestión de contenido | Edición y publicación de información comercial | Agrupar las vistas existentes de edición en Contenidos si hay un responsable editorial. Añadir borrador, vista previa y aprobación cuando cambie el equipo editor |
| Portal cliente | Autoservicio, documentos, proyectos y soporte | Mantener el contexto del cliente en la API y probar aislamiento de archivos |
| Aliados | Proyectos compartidos | Reutilizar el portal con navegación acotada, probar vínculos revocados |
| Panel del equipo | Comercial, operación, calidad y administración | Menú por capacidades y línea, tareas propias como acceso rápido |

Los grupos de Next.js `(public)`, `(admin)` y `(portal)` ya aíslan las composiciones visuales. El sitio y las pantallas de administración de catálogo no implican que exista un CMS editorial independiente. Separar un despliegue cuando se justifiquen una cadencia, equipo, disponibilidad o costo de escalado independientes.

## ADR 02 · Un repositorio por responsabilidad

- **ninjatech-py-plataforma**, antes `py-00`, conserva la aplicación, API, migraciones, pruebas y este mapa. Cada función incluye pantalla, validación del servidor, permisos y prueba de aceptación.
- **ninjatech-playbook** reúne criterios reutilizables, plantillas en blanco y ejemplos anónimos. El [índice Ninja Dev](../NINJA-DEV/00-INDICE.md) es el punto de consulta de la plataforma. Antes de integrarlos, elegir una fuente por contenido y enlazarla.
- **Empresa** mantiene en privado costos, contratos, propuestas y documentos completados. **Dev workspace** mantiene políticas de trabajo y automatización.
- **Forja**, cuando tenga un segundo consumidor, podrá extraer una plantilla mínima. El [inventario de reutilización](../ESTRATEGIA/11-PORTAL-REUTILIZABLE.md) identifica qué dependencias cortar primero.

## ADR 03 · Entornos

| Entorno | Entrada | Datos y servicios | Uso |
| --- | --- | --- | --- |
| Local | `http://localhost:3018` | Base descartable y cliente OAuth de desarrollo opcional | Iterar y automatizar regresiones |
| QA privado | Red interna | Base y volúmenes propios, correo y Google apagados | Revisiones técnicas y demostraciones internas |
| Staging compartido, si se necesita | Subdominio protegido con TLS y control de acceso | Datos ficticios y secretos propios. Desactivar proveedores reales salvo un cliente de prueba dedicado | Aceptación con cliente o equipo distribuido |
| Producción | Dominio actual | PostgreSQL, servicios y credenciales definitivos | Versión aprobada y monitoreada |

**Decisión.** Para el equipo actual basta un entorno de QA además de local y producción. Mantener QA privado mientras alcance. Si se necesita acceso externo adoptar la [variante protegida](../../PY-MK/infra/README-STAGING-PUBLICO.md) en lugar de duplicar ambientes por cada rama. Un dominio dev público adicional carece de un objetivo hoy. El repositorio incluye las dos recetas. Su existencia no demuestra que estén desplegadas.

Si QA comparte VM con producción, limitar recursos y comprobar independencia de volúmenes, base, credenciales y temporizadores. La saturación de CPU o disco sigue siendo un riesgo compartido. Separar VM cuando una compilación degrade producción o haga falta otro límite de confianza.

## Orden de mejora

1. **Acceso.** Un solo manejo de errores, sesión y destino para las dos opciones. Probar el flujo por rol, bajas, cuenta nueva y proveedor caído.
2. **Catálogo y CMS.** Seguir una publicación desde edición hasta lectura pública. Registrar quién aprueba y cuál es la versión anterior. Revisar qué necesidad queda antes de incorporar un CMS adicional. Compromiso 20-P-12.
3. **Separación de código.** Mantener rutas como composición, consultas en `lib/api` y reglas en los servicios de cada módulo. Extraer comportamiento común cuando haya dos consumidores comprobados y pruebas equivalentes.
4. **Depuración.** Inventariar referencias, enlaces en correos, permisos y tráfico de las rutas antiguas. Los redirects de Next protegen enlaces anteriores. Retirar una ruta solo con ausencia de uso comprobada, prueba de reemplazo y plan para revertir.
5. **Operación.** Medir latencia y errores de ingreso, volumen de adjuntos y duración de sincronizaciones. Considerar caché, almacenamiento externo o colas cuando una medición justifique el costo. Probar restauración y migraciones en un entorno aislado antes de cada versión que cambie el esquema.

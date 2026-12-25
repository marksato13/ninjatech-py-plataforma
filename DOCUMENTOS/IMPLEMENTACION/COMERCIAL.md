# Comercial · Comprobación del 14 de diciembre de 2026

[Alcance y criterios por perfil](../PLANIFICACION/COMERCIAL.md) · [Avance global](00-BACKLOG-GLOBAL.md)

Base `develop` en `e1d714f`. El [CI posterior de Inicio por perfil](https://github.com/marksato13/ninjasec-platform/actions/runs/49313427996) concluyó con `success`. Se ejecutaron Backend, Gitleaks, Frontend, Trivy, Semgrep y Playwright. El contrato OpenAPI solo se compara en PR.

## Cambios comprobables

| Módulo | Acción de prueba | Evidencia permanente |
| --- | --- | --- |
| Inicio | Solo con Cotizaciones, Ideas o Soluciones, entrar a Comercial y comprobar los accesos visibles | `frontend/tests/inicio-gestion.mjs` y `comercial-accesos.mjs` |
| Clientes | Pasar de edición a lectura y retirar fuentes. La ficha no abre módulos, accesos o PDF que ya no correspondan | `backend/tests/test_comercial_accesos.py` y navegación de Chrome |
| Posibles clientes | Cambiar etapa y antigüedad, consultar sin editar, impedir una segunda conversión o reabrir un contacto ya convertido | `frontend/tests/comercial-leads.mjs` y `backend/tests/test_convertir_lead.py` |
| Servicios y soluciones | Completar área en una solicitud, convertir y recargar. Verificar aislamiento entre organizaciones y campos ocultos en relaciones | `frontend/tests/comercial-catalogo.mjs` y `backend/tests/test_comercial_accesos.py` |
| Ideas | Buscar por texto, limpiar filtros, copiar el prompt en lectura y conservar un vínculo con un servicio oculto | `backend/tests/test_ideas_de_proyecto.py` y navegación de Chrome |
| Cotizaciones | Comprobar la última versión, el límite de siete días y el retorno a la solicitud. Impedir la aprobación interna si Órdenes está en lectura | `frontend/tests/comercial-cotizaciones.mjs` y `backend/tests/test_work_orders_flow.py` |

## Verificación local

- ✅ Pasó la compilación Next.js con dependencias disponibles, Webpack y caché de compilación desactivada por espacio. La configuración original quedó intacta. Salida `✓ Compiled successfully in 57s` y `Finished TypeScript in 42s`. Código de salida 0.
- ✅ Pasó `npm test` con `ℹ tests 215`, `ℹ pass 215`, `ℹ fail 0` y `ℹ skipped 0`.
- ✅ Pasaron `tsc --noEmit --incremental false` y `eslint . --max-warnings 0`. Ambos sin salida y con código 0.
- ✅ Pasó Chrome sin interfaz con Playwright a 1440 y 390 px. Se usaron datos sintéticos en SQLite, perfiles generados por FastAPI y un puente de prueba a TestClient. El inicio de sesión público y un dispositivo físico quedaron fuera de esta prueba. Tras revisar las capturas se ajustó el borde de los filtros de cotizaciones.

```text
Perfil: direccion OK escritorio y móvil
Perfil: admin OK escritorio y móvil
Perfil: lectura OK escritorio y móvil
Perfil: restringido OK escritorio y móvil
Perfil: colaborador OK escritorio y móvil
Perfil: cliente OK escritorio y móvil
Perfil: aliado OK escritorio y móvil
1 passed, 2 warnings in 58.35s
```

- ❌ Falló la primera ejecución ampliada de pytest al 77 % al escribir el registro. Windows indicó `Espacio en disco insuficiente.` Se retiraron compilaciones temporales y se repitió la prueba en una base nueva.
- ✅ Pasaron el inventario y sus pruebas. Salida `MODULOS=37 TOTAL=272 CERRADOS=208 ABIERTOS=64 FALTA=23,5 %`, `Ran 5 tests in 0.009s` y `OK`.
- ⏭️ No se ejecutaron localmente npm ci ni la batería completa con PostgreSQL, Semgrep, Trivy, auditoría de paquetes o comparación OpenAPI. Corresponden al CI del PR. No se ejecutó despliegue por indicación de Mark.
- ✅ Pasó la repetición con las 19 suites de backend seleccionadas en SQLite. Salida `243 passed, 9 warnings in 138.05s (0:02:18)`. Las advertencias se refieren a funciones obsoletas en HTTP 422, OpenTelemetry y el cliente HTTP de pruebas.
- ✅ Pasaron `git diff --cached --check` (sin salida, código 0) y `gitleaks protect --staged --no-banner --redact` con `no leaks found`.

## Cobros · 25 de diciembre de 2026

`/dashboard/cobros` reúne los pagos de todos los proyectos: por cobrar, vencido, vence en 30 días, sin fecha y pagado. Cada cifra filtra la lista, junto con cliente y estado, y los filtros se conservan en la dirección. Soles y dólares no se suman. Los pagos se siguen registrando en la ficha del proyecto.

- `GET /payment-milestones` los lee en una sola consulta. Exige super admin o admin con Proyectos, y un admin limitado por línea recibe solo los de sus proyectos. Colaborador y cliente reciben 403.
- En Menús por rol tiene su propia casilla. Su permiso es el de Proyectos: si ese módulo se apaga, Cobros desaparece.
- El vencimiento se cuenta con el día de Lima. Antes seguía el de UTC, y un pago que vencía hoy salía vencido desde las 19:00. También lo corrige en el proyecto, la ficha del cliente y el portal.
- Sin migraciones.

| Puerta | Resultado y evidencia |
|---|---|
| Backend relacionado, SQLite descartable | ✅ Pasó. `132 passed` y `74 passed`. `test_cobros.py` aporta 5 casos. |
| Pruebas del panel | ✅ Pasó. `tests 482, pass 482, fail 0`. `cobros.mjs` aporta 7. |
| `tsc --noEmit` y `eslint . --max-warnings 0` | ✅ Pasó, código 0. |
| `next build` | ✅ Pasó, 75/75 páginas. |
| Chrome con PostgreSQL 16 desechable | ✅ Pasó. Super admin, admin y colaborador; 1440, 1024, 390 y 360 px; claro, oscuro y alto contraste. Sin errores ni desbordes. axe repite dos avisos anteriores del armazón. |
| Suite completa, Semgrep, Trivy y contrato OpenAPI | ⏭️ No se ejecutaron en local. Los corre el CI del PR. |

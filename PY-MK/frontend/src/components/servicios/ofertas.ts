export const AREAS_OFERTA = ["Desarrollo", "Infraestructura", "Cloud", "Seguridad", "Datos e IA", "Operaciones y OT"] as const;
export const TIPOS_OFERTA = ["Servicio", "Solución", "Producto", "Paquete"] as const;
export type AreaOferta = typeof AREAS_OFERTA[number];
export type TipoOferta = typeof TIPOS_OFERTA[number];

export type Oferta = {
  title: string;
  area: AreaOferta;
  type: TipoOferta;
  summary: string;
  includes: string[];
  qualification: string;
  quote: string;
  evidence: string;
  repositories: string[];
};

export const OFERTAS: Oferta[] = [
  {
    title: "Paquete Fundador", area: "Desarrollo", type: "Paquete",
    summary: "Presencia web inicial para negocios que necesitan publicar, recibir consultas y usar su propio correo.",
    includes: ["Página web adaptada a celular", "Dominio .com por 1 año", "Hosting por 1 año", "5 correos corporativos con firma profesional", "SEO inicial", "Botón directo a WhatsApp", "1 ronda de cambios"],
    qualification: "Confirma páginas, contenido, marca, dueño del dominio y correo de contacto.",
    quote: "Separar diseño y puesta en marcha de la renovación anual. Acordar límites de páginas y cuándo empieza el año contratado.",
    evidence: "Probar móvil, formulario y correo. Entregar titularidad, fecha de renovación y guía de actualización.",
    repositories: [],
  },
  {
    title: "Rediseño web y accesibilidad", area: "Desarrollo", type: "Servicio",
    summary: "Mejora de un sitio existente a partir de un diagnóstico de experiencia, contenido y accesibilidad.",
    includes: ["Diagnóstico visual", "Prototipo y revisión", "Implementación y comparación antes/después"],
    qualification: "Pedir URL, páginas prioritarias, datos de conversión disponibles y acceso a un entorno de prueba.",
    quote: "Cotizar por plantillas y páginas. Acordar el alcance de contenidos, migración y medición.",
    evidence: "Capturas comparables en móvil y escritorio, pruebas de teclado y resultados de aceptación.",
    repositories: [],
  },
  {
    title: "Portal o aplicación a medida", area: "Desarrollo", type: "Solución",
    summary: "Aplicación para centralizar un proceso con perfiles, estados y trazabilidad.",
    includes: ["Mapa del proceso", "MVP por entregas", "Pruebas por rol y guía de operación"],
    qualification: "Identificar roles, entradas, integraciones, histórico y criterios de aceptación.",
    quote: "Cotizar descubrimiento y MVP por hitos. Estimar mantenimiento e integraciones como partidas separadas.",
    evidence: "Recorridos por rol, pruebas de aceptación y entrega de código y manuales acordados.",
    repositories: ["ninjatech-py-plataforma"],
  },
  {
    title: "Programación de Producción", area: "Desarrollo", type: "Solución",
    summary: "Organiza pedidos, programación y seguimiento de un área de producción.",
    includes: ["Mapa de pedido a despacho", "Configuración del flujo", "Piloto con datos de ejemplo"],
    qualification: "Validar capacidad, turnos, prioridades, fuente de pedidos y quién aprueba el plan.",
    quote: "Separar diagnóstico, piloto y adopción. Estimar ERP e importaciones según muestras.",
    evidence: "Conciliar un lote de pedidos con el plan, documentar excepciones y obtener aceptación.",
    repositories: ["ninjadev-py-programacion-produccion"],
  },
  {
    title: "NinjaTech Dojo", area: "Desarrollo", type: "Producto",
    summary: "Entorno de formación práctica con katas, escenarios y evidencia de aprendizaje.",
    includes: ["Demostración guiada", "Selección de katas por nivel", "Criterios de aprendizaje para un piloto"],
    qualification: "Identificar audiencia, equipos disponibles, objetivos y acompañamiento.",
    quote: "Definir alcance del piloto, número de participantes y soporte antes de comprometer modalidad comercial.",
    evidence: "Practicar una kata, registrar su evidencia y revisar resultados de la cohorte.",
    repositories: [],
  },
  {
    title: "Red y monitoreo inicial", area: "Infraestructura", type: "Paquete",
    summary: "Paquete para poner bajo control equipos, enlaces y alertas de una primera sede.",
    includes: ["Inventario y topología", "Revisión de switches, routers y Wi-Fi", "Monitoreo base", "Runbook de atención"],
    qualification: "Pedir número de sedes y equipos, horario disponible y responsable de atención.",
    quote: "Separar diagnóstico, instalación, licencias y operación. Cotizar ampliaciones por sede o dispositivo.",
    evidence: "Inventario aprobado, diagrama, alerta de prueba y responsables de escalamiento.",
    repositories: [],
  },
  {
    title: "Virtualización y recuperación", area: "Infraestructura", type: "Solución",
    summary: "Diseño de una plataforma de máquinas virtuales con respaldo y restauración comprobada.",
    includes: ["Capacidad y dependencias", "Diseño de virtualización", "Respaldo y ensayo de recuperación"],
    qualification: "Levantar cargas, licencias, retención y los objetivos RPO y RTO.",
    quote: "Separar licencias, almacenamiento, migración por ola y pruebas de recuperación.",
    evidence: "Restaurar una carga de prueba y medir los tiempos y la pérdida admisible de datos.",
    repositories: [],
  },
  {
    title: "Mesa de ayuda e inventario TI", area: "Infraestructura", type: "Solución",
    summary: "Centraliza activos, responsables y solicitudes de soporte.",
    includes: ["Inventario y responsables", "Colas y prioridades", "Guía de soporte y escalamiento"],
    qualification: "Medir cantidad de activos, sedes, agentes de atención y fuentes de datos.",
    quote: "Cotizar implantación, carga inicial y operación según volumen y horario.",
    evidence: "Registrar un activo, abrir un ticket y verificar el cumplimiento del flujo.",
    repositories: [],
  },
  {
    title: "Base cloud y migración piloto", area: "Cloud", type: "Solución",
    summary: "Prepara una cuenta cloud con accesos, entornos, presupuesto y una carga piloto.",
    includes: ["Diseño de cuenta, red y accesos", "Presupuesto y alertas", "Migración piloto y reversión"],
    qualification: "Confirmar proveedor, residencia de datos, criticidad y consumo actual.",
    quote: "Separar implementación del consumo del proveedor y documentar supuestos de capacidad.",
    evidence: "Inventario cloud, revisión de accesos y comparación de costo estimado con el piloto.",
    repositories: [],
  },
  {
    title: "CI/CD y operación cloud", area: "Cloud", type: "Servicio",
    summary: "Estandariza el camino desde la integración de código hasta el despliegue aprobado.",
    includes: ["Pipeline y artefactos", "Ambientes y aprobaciones", "Monitoreo y plan de reversión"],
    qualification: "Confirmar repositorios, flujo de ramas, proveedor, horarios y responsables.",
    quote: "Cotizar por aplicación y ambiente. Separar runners, infraestructura y operación recurrente.",
    evidence: "Construcción reproducible, ejecución en QA, smoke test y rollback ensayado.",
    repositories: [],
  },
  {
    title: "Seguridad perimetral", area: "Seguridad", type: "Servicio",
    summary: "Revisión autorizada del perímetro y priorización de mejoras de configuración.",
    includes: ["Inventario del perímetro", "Revisión defensiva de accesos", "Matriz de comunicaciones y plan de mejora"],
    qualification: "Acordar equipos, alcance de solo lectura, dueño de cada sistema y responsables de aprobación.",
    quote: "Cotizar según sedes, equipos y complejidad. Las correcciones se presupuestan tras el diagnóstico.",
    evidence: "Hallazgos priorizados, comunicaciones justificadas y acta de revisión.",
    repositories: [],
  },
  {
    title: "NinjaSec Solution", area: "Seguridad", type: "Producto",
    summary: "Centraliza inventario y evidencias defensivas para preparar reportes de infraestructura y seguridad.",
    includes: ["Demostración con datos ficticios", "Mapeo de equipos y fuentes", "Reporte piloto"],
    qualification: "Inventariar fabricantes, fuentes autorizadas y destinatarios del reporte. Confirmar versión del conector.",
    quote: "Separar piloto e integración. Cotizar soporte y conectores tras validar compatibilidad.",
    evidence: "Comparar un reporte con su fuente y registrar alcance y cobertura por equipo.",
    repositories: [],
  },
  {
    title: "Monitoreo de seguridad", area: "Seguridad", type: "Solución",
    summary: "Centraliza eventos defensivos y define cómo se revisan, notifican y escalan.",
    includes: ["Fuentes y retención", "Panel y alertas de prueba", "Runbook de triage"],
    qualification: "Medir volumen de eventos y acordar criticidad, horario y responsabilidades de respuesta.",
    quote: "Separar implantación, consumo, retención y cobertura operativa. Definir qué incluye el SLA.",
    evidence: "Generar un evento benigno y verificar su recepción, aviso y escalamiento.",
    repositories: [],
  },
  {
    title: "Diagnóstico SGSI y hoja de ruta", area: "Seguridad", type: "Servicio",
    summary: "Ordena alcance, inventario, riesgos y evidencias para preparar un SGSI.",
    includes: ["Entrevistas y alcance", "Brechas y prioridades", "Plan de tratamiento y responsables"],
    qualification: "Validar sedes, procesos, alcance, patrocinador y fecha objetivo.",
    quote: "Separar diagnóstico y acompañamiento de la auditoría o certificación externa.",
    evidence: "Inventario de brechas, responsables y aceptación de la hoja de ruta.",
    repositories: [],
  },
  {
    title: "Automatización documental con IA", area: "Datos e IA", type: "Solución",
    summary: "Piloto para buscar y resumir información autorizada con fuentes y revisión humana.",
    includes: ["Selección de fuentes", "Flujo con citas y revisión", "Medición de calidad y costo"],
    qualification: "Confirmar clasificación de datos, permisos, volumen y criterio para validar respuestas.",
    quote: "Separar piloto, conectores y operación. Estimar costos por ejecución y revisión humana.",
    evidence: "Evaluar respuestas con citas verificables, aislamiento de datos y casos sin evidencia.",
    repositories: [],
  },
  {
    title: "Pase a operación TI/OT", area: "Operaciones y OT", type: "Servicio",
    summary: "Prepara el expediente y las aprobaciones para transferir un servicio a operación.",
    includes: ["SAD y dependencias", "SLA, RFC, QA, rollback y runbook", "Conformidad operativa según criticidad"],
    qualification: "Confirmar si el destino es TI, cloud u OT, criticidad, responsables y ventanas de mantenimiento.",
    quote: "Separar documentación, ensayos, coordinación y acompañamiento. En OT incluir validación de planta y FAT/SAT según alcance.",
    evidence: "Expediente revisado, aprobaciones registradas y traspaso a soporte. Probar en un entorno autorizado y aislado.",
    repositories: ["ninjatech-arquitectura"],
  },
  {
    title: "Automatización de entregables BIM", area: "Operaciones y OT", type: "Solución",
    summary: "Piloto para normalizar y revisar entregables BIM antes de emitirlos.",
    includes: ["Reglas de nombres y entrega", "Validación sobre muestras", "Reporte de observaciones"],
    qualification: "Confirmar formato, herramienta, parámetros y versiones de modelos aceptadas.",
    quote: "Cotizar reglas, volumen y compatibilidad por separado. Acordar revisión humana del resultado.",
    evidence: "Modelo de muestra, reporte reproducible y conformidad del responsable técnico.",
    repositories: ["ninjaauto-bim"],
  },
];

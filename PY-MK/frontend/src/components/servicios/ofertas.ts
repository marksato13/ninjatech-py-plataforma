export const AREAS_OFERTA = ["Desarrollo", "Infraestructura", "Cloud", "Seguridad", "Datos e IA", "Operaciones y OT"] as const;
export const TIPOS_OFERTA = ["Servicio", "Solución", "Producto", "Paquete"] as const;
export type AreaOferta = typeof AREAS_OFERTA[number];
export type TipoOferta = typeof TIPOS_OFERTA[number];

export type PackagePart = {
  title: string;
  tools: string[];
  quantity?: number;
  unit?: string;
  duration_months?: number | null;
};

export type Oferta = {
  tools?: string[];
  trainingGoal?: string;
  parts?: PackagePart[];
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

/** La ficha y el diagrama salen de la misma composición. Una plantilla nunca crea vínculos por nombre. */
function bundle({ parts, ...offer }: Omit<Oferta, "type" | "tools" | "includes" | "parts" | "repositories"> & { parts: PackagePart[] }): Oferta {
  return {
    ...offer, type: "Paquete", parts, repositories: [],
    tools: [...new Set(parts.flatMap((part) => part.tools))],
    includes: parts.map((part) => [part.title, part.quantity && part.unit && [part.quantity, part.unit].join(" "),
      part.duration_months && [part.duration_months, part.duration_months === 1 ? "mes" : "meses"].join(" ")].filter(Boolean).join(" · ")),
  };
}

export const OFERTAS: Oferta[] = [
  bundle({
    title: "Paquete Fundador", area: "Desarrollo",
    summary: "Presencia web inicial para negocios que necesitan publicar, recibir consultas y usar su propio correo.",
    parts: [
      { title: "Página web adaptada a celular", quantity: 1, unit: "sitio", tools: ["Penpot", "Next.js"] },
      { title: "Dominio .com", quantity: 1, unit: "dominio", duration_months: 12, tools: ["DNS"] },
      { title: "Hosting", quantity: 1, unit: "plan", duration_months: 12, tools: ["Caddy", "Docker"] },
      { title: "Correo corporativo con firma profesional", quantity: 5, unit: "buzones", tools: ["Correo del proveedor", "DKIM"] },
      { title: "SEO inicial", tools: ["Google Search Console"] },
      { title: "Botón directo a WhatsApp", tools: ["WhatsApp"] },
      { title: "Cambios de la web", quantity: 1, unit: "ronda", tools: ["Playwright"] },
    ],
    qualification: "Confirma páginas, contenido, marca, dueño del dominio y correo de contacto.",
    quote: "Separar diseño y puesta en marcha de la renovación anual. Acordar límites de páginas y cuándo empieza el año contratado.",
    evidence: "Probar móvil, formulario y correo. Entregar titularidad, fecha de renovación y guía de actualización.",
  }),

  {
    title: "Rediseño web y accesibilidad", area: "Desarrollo", type: "Servicio",
    tools: ["Penpot", "Playwright", "axe-core"],
    summary: "Mejora de un sitio existente a partir de un diagnóstico de experiencia, contenido y accesibilidad.",
    includes: ["Diagnóstico visual", "Prototipo y revisión", "Implementación y comparación antes/después"],
    qualification: "Pedir URL, páginas prioritarias, datos de conversión disponibles y acceso a un entorno de prueba.",
    quote: "Cotizar por plantillas y páginas. Acordar el alcance de contenidos, migración y medición.",
    evidence: "Capturas comparables en móvil y escritorio, pruebas de teclado y resultados de aceptación.",
    repositories: [],
  },
  {
    title: "Portal o aplicación a medida", area: "Desarrollo", type: "Solución",
    tools: ["Next.js", "FastAPI", "PostgreSQL"],
    summary: "Aplicación para centralizar un proceso con perfiles, estados y trazabilidad.",
    includes: ["Mapa del proceso", "MVP por entregas", "Pruebas por rol y guía de operación"],
    qualification: "Identificar roles, entradas, integraciones, histórico y criterios de aceptación.",
    quote: "Cotizar descubrimiento y MVP por hitos. Estimar mantenimiento e integraciones como partidas separadas.",
    evidence: "Recorridos por rol, pruebas de aceptación y entrega de código y manuales acordados.",
    repositories: ["ninjatech-py-plataforma"],
  },
  {
    title: "Programación de Producción", area: "Desarrollo", type: "Solución",
    tools: ["Python", "PostgreSQL", "Excel"],
    summary: "Organiza pedidos, programación y seguimiento de un área de producción.",
    includes: ["Mapa de pedido a despacho", "Configuración del flujo", "Piloto con datos de ejemplo"],
    qualification: "Validar capacidad, turnos, prioridades, fuente de pedidos y quién aprueba el plan.",
    quote: "Separar diagnóstico, piloto y adopción. Estimar ERP e importaciones según muestras.",
    evidence: "Conciliar un lote de pedidos con el plan, documentar excepciones y obtener aceptación.",
    repositories: ["ninjadev-py-programacion-produccion"],
  },
  {
    title: "NinjaTech Dojo", area: "Desarrollo", type: "Producto",
    tools: ["NinjaTech Dojo", "Git"],
    summary: "Entorno de formación práctica con katas, escenarios y evidencia de aprendizaje.",
    includes: ["Demostración guiada", "Selección de katas por nivel", "Criterios de aprendizaje para un piloto"],
    qualification: "Identificar audiencia, equipos disponibles, objetivos y acompañamiento.",
    quote: "Definir alcance del piloto, número de participantes y soporte antes de comprometer modalidad comercial.",
    evidence: "Practicar una kata, registrar su evidencia y revisar resultados de la cohorte.",
    repositories: [],
  },
  bundle({
    title: "Red y monitoreo inicial", area: "Infraestructura",
    summary: "Paquete para poner bajo control equipos, enlaces y alertas de una primera sede.",
    parts: [
      { title: "Inventario y topología", tools: ["NetBox", "diagrams.net"] },
      { title: "Revisión de switches, routers y Wi-Fi", tools: ["RouterOS", "UniFi"] },
      { title: "Monitoreo base", tools: ["Zabbix", "Grafana"] },
      { title: "Guía de atención", tools: ["GLPI"] },
    ],
    qualification: "Pedir número de sedes y equipos, horario disponible y responsable de atención.",
    quote: "Separar diagnóstico, instalación, licencias y operación. Cotizar ampliaciones por sede o dispositivo.",
    evidence: "Inventario aprobado, diagrama, alerta de prueba y responsables de escalamiento.",
  }),

  {
    title: "Virtualización y recuperación", area: "Infraestructura", type: "Solución",
    tools: ["Proxmox VE", "Proxmox Backup Server"],
    summary: "Diseño de una plataforma de máquinas virtuales con respaldo y restauración comprobada.",
    includes: ["Capacidad y dependencias", "Diseño de virtualización", "Respaldo y ensayo de recuperación"],
    qualification: "Levantar cargas, licencias, retención y los objetivos RPO y RTO.",
    quote: "Separar licencias, almacenamiento, migración por ola y pruebas de recuperación.",
    evidence: "Restaurar una carga de prueba y medir los tiempos y la pérdida admisible de datos.",
    repositories: [],
  },
  {
    title: "Mesa de ayuda e inventario TI", area: "Infraestructura", type: "Solución",
    tools: ["GLPI", "GLPI Agent"],
    summary: "Centraliza activos, responsables y solicitudes de soporte.",
    includes: ["Inventario y responsables", "Colas y prioridades", "Guía de soporte y escalamiento"],
    qualification: "Medir cantidad de activos, sedes, agentes de atención y fuentes de datos.",
    quote: "Cotizar implantación, carga inicial y operación según volumen y horario.",
    evidence: "Registrar un activo, abrir un ticket y verificar el cumplimiento del flujo.",
    repositories: [],
  },
  {
    title: "Base cloud y migración piloto", area: "Cloud", type: "Solución",
    tools: ["OpenTofu", "AWS Budgets"],
    summary: "Prepara una cuenta cloud con accesos, entornos, presupuesto y una carga piloto.",
    includes: ["Diseño de cuenta, red y accesos", "Presupuesto y alertas", "Migración piloto y reversión"],
    qualification: "Confirmar proveedor, residencia de datos, criticidad y consumo actual.",
    quote: "Separar implementación del consumo del proveedor y documentar supuestos de capacidad.",
    evidence: "Inventario cloud, revisión de accesos y comparación de costo estimado con el piloto.",
    repositories: [],
  },
  {
    title: "CI/CD y operación cloud", area: "Cloud", type: "Servicio",
    tools: ["GitHub Actions", "Docker", "Grafana"],
    summary: "Estandariza el camino desde la integración de código hasta el despliegue aprobado.",
    includes: ["Pipeline y artefactos", "Ambientes y aprobaciones", "Monitoreo y plan de reversión"],
    qualification: "Confirmar repositorios, flujo de ramas, proveedor, horarios y responsables.",
    quote: "Cotizar por aplicación y ambiente. Separar runners, infraestructura y operación recurrente.",
    evidence: "Construcción reproducible, ejecución en QA, smoke test y rollback ensayado.",
    repositories: [],
  },
  {
    title: "Seguridad perimetral", area: "Seguridad", type: "Servicio",
    tools: ["FortiGate", "MikroTik", "pfSense"],
    summary: "Revisión autorizada del perímetro y priorización de mejoras de configuración.",
    includes: ["Inventario del perímetro", "Revisión defensiva de accesos", "Matriz de comunicaciones y plan de mejora"],
    qualification: "Acordar equipos, alcance de solo lectura, dueño de cada sistema y responsables de aprobación.",
    quote: "Cotizar según sedes, equipos y complejidad. Las correcciones se presupuestan tras el diagnóstico.",
    evidence: "Hallazgos priorizados, comunicaciones justificadas y acta de revisión.",
    repositories: [],
  },
  {
    title: "NinjaSec Solution", area: "Seguridad", type: "Producto",
    tools: ["NinjaSec Solution", "API de lectura"],
    summary: "Centraliza inventario y evidencias defensivas para preparar reportes de infraestructura y seguridad.",
    includes: ["Demostración con datos ficticios", "Mapeo de equipos y fuentes", "Reporte piloto"],
    qualification: "Inventariar fabricantes, fuentes autorizadas y destinatarios del reporte. Confirmar versión del conector.",
    quote: "Separar piloto e integración. Cotizar soporte y conectores tras validar compatibilidad.",
    evidence: "Comparar un reporte con su fuente y registrar alcance y cobertura por equipo.",
    repositories: [],
  },
  {
    title: "Monitoreo de seguridad", area: "Seguridad", type: "Solución",
    tools: ["Wazuh", "OpenSearch"],
    summary: "Centraliza eventos defensivos y define cómo se revisan, notifican y escalan.",
    includes: ["Fuentes y retención", "Panel y alertas de prueba", "Runbook de triage"],
    qualification: "Medir volumen de eventos y acordar criticidad, horario y responsabilidades de respuesta.",
    quote: "Separar implantación, consumo, retención y cobertura operativa. Definir qué incluye el SLA.",
    evidence: "Generar un evento benigno y verificar su recepción, aviso y escalamiento.",
    repositories: [],
  },
  {
    title: "Diagnóstico SGSI y hoja de ruta", area: "Seguridad", type: "Servicio",
    tools: ["Matriz de riesgos", "Registro de evidencias"],
    summary: "Ordena alcance, inventario, riesgos y evidencias para preparar un SGSI.",
    includes: ["Entrevistas y alcance", "Brechas y prioridades", "Plan de tratamiento y responsables"],
    qualification: "Validar sedes, procesos, alcance, patrocinador y fecha objetivo.",
    quote: "Separar diagnóstico y acompañamiento de la auditoría o certificación externa.",
    evidence: "Inventario de brechas, responsables y aceptación de la hoja de ruta.",
    repositories: [],
  },
  {
    title: "Automatización documental con IA", area: "Datos e IA", type: "Solución",
    tools: ["n8n", "Ollama", "PostgreSQL"],
    summary: "Piloto para buscar y resumir información autorizada con fuentes y revisión humana.",
    includes: ["Selección de fuentes", "Flujo con citas y revisión", "Medición de calidad y costo"],
    qualification: "Confirmar clasificación de datos, permisos, volumen y criterio para validar respuestas.",
    quote: "Separar piloto, conectores y operación. Estimar costos por ejecución y revisión humana.",
    evidence: "Evaluar respuestas con citas verificables, aislamiento de datos y casos sin evidencia.",
    repositories: [],
  },
  {
    title: "Pase a operación TI/OT", area: "Operaciones y OT", type: "Servicio",
    tools: ["diagrams.net", "GLPI"],
    summary: "Prepara el expediente y las aprobaciones para transferir un servicio a operación.",
    includes: ["SAD y dependencias", "SLA, RFC, QA, rollback y runbook", "Conformidad operativa según criticidad"],
    qualification: "Confirmar si el destino es TI, cloud u OT, criticidad, responsables y ventanas de mantenimiento.",
    quote: "Separar documentación, ensayos, coordinación y acompañamiento. En OT incluir validación de planta y FAT/SAT según alcance.",
    evidence: "Expediente revisado, aprobaciones registradas y traspaso a soporte. Probar en un entorno autorizado y aislado.",
    repositories: ["ninjatech-arquitectura"],
  },
  {
    title: "Automatización de entregables BIM", area: "Operaciones y OT", type: "Solución",
    tools: ["IFC", "IfcOpenShell"],
    summary: "Piloto para normalizar y revisar entregables BIM antes de emitirlos.",
    includes: ["Reglas de nombres y entrega", "Validación sobre muestras", "Reporte de observaciones"],
    qualification: "Confirmar formato, herramienta, parámetros y versiones de modelos aceptadas.",
    quote: "Cotizar reglas, volumen y compatibilidad por separado. Acordar revisión humana del resultado.",
    evidence: "Modelo de muestra, reporte reproducible y conformidad del responsable técnico.",
    repositories: ["ninjaauto-bim"],
  },
];

// Fichas de referencia. No se publican ni acreditan experiencia por sí mismas.
type Candidate = [AreaOferta, string, string, string[], string[], string, string, string, string?];
const candidates: Candidate[] = [
  ["Desarrollo", "Tienda virtual y pagos", "Catálogo con pedidos y confirmación de pago en un entorno de pruebas.",
    ["WooCommerce", "Culqi"], ["Catálogo y variantes", "Pedido y devolución", "Conciliación de pagos"], "¿Cómo controlan el stock y quién valida los pagos?", "Por variante, pasarela y conexión con almacén. Separar comisiones.", "Completar un pedido de prueba y devolverlo sin duplicar movimientos."],
  ["Desarrollo", "Integración de sistemas por API", "Sincroniza dos aplicaciones y permite rastrear las operaciones fallidas.",
    ["FastAPI", "OpenAPI", "PostgreSQL"], ["Contrato de datos", "Reintentos y duplicados", "Registro de errores"], "¿Qué sistema es la fuente de verdad y qué volumen procesa?", "Por operación y volumen. Separar el soporte.", "Repetir el mismo evento y comprobar que solo se registra una vez."],
  ["Desarrollo", "Automatización de pruebas web", "Protege los recorridos clave de venta y atención ante nuevas versiones.",
    ["Playwright", "GitHub Actions"], ["Casos críticos", "Datos de ensayo", "Informe reproducible"], "¿Qué errores detienen la operación y qué navegadores utiliza el cliente?", "Por recorrido y entorno de ejecución.", "Demostrar que una regresión controlada activa la alerta."],
  ["Desarrollo", "Aplicación móvil sin conexión", "Registro de campo con sincronización al recuperar señal.",
    ["Flutter", "SQLite"], ["Formularios locales", "Cola de envíos", "Resolución de conflictos"], "¿Cuánto tiempo debe operar sin señal?", "Por formulario, plataforma y reglas de conflicto.", "Recuperar la conexión y verificar la consistencia de los datos.", "Demostrar en dos dispositivos que un envío repetido conserva un solo registro."],
  ["Desarrollo", "Mantenimiento de aplicaciones", "Ordena soporte correctivo y cambios en acuerdos mensuales.",
    ["NinjaTech Plataforma", "GitHub"], ["Bolsa de horas", "Prioridades", "Reporte de consumo"], "¿Qué cobertura, garantía y primera respuesta han acordado?", "Por horas incluidas y exceso autorizado, sin sumar cambios fuera de alcance.", "Conciliar tareas, tickets, horas y respuestas al cierre del mes."],
  ["Infraestructura", "Cobertura Wi-Fi por sede", "Identifica zonas críticas y dimensiona los puntos de acceso.",
    ["UniFi Network", "WiFi Analyzer"], ["Plano de cobertura", "Capacidad por zona", "Prueba de itinerancia"], "¿Cuántos dispositivos concurren por piso y en qué horarios?", "Por sede, superficie y puntos de acceso.", "Comparar cobertura y estabilidad antes y después en zonas acordadas."],
  ["Infraestructura", "Respaldo y recuperación de datos", "Plan de copias con restauración comprobada y responsables.",
    ["Restic", "MinIO"], ["Inventario", "Retención", "Recuperación de muestra"], "¿Cuántos datos pueden perder y cuánto tiempo pueden esperar?", "Por volumen, frecuencia, retención y pruebas.", "Recuperar una copia en un destino aislado y verificar sus archivos."],
  ["Infraestructura", "Directorio e identidad corporativa", "Centraliza altas, bajas, dispositivos y grupos de trabajo.",
    ["Active Directory", "PowerShell"], ["Grupos y permisos", "Altas y retiros", "Inventario de cuentas"], "¿Qué aplicaciones y sedes dependen del directorio?", "Por usuarios y equipos. Detallar licencias.", "Probar el ciclo de una identidad de ensayo sin privilegios adicionales."],
  ["Infraestructura", "Alta disponibilidad de servidores", "Plan de continuidad ante caída de un nodo.",
    ["Proxmox VE", "Ceph"], ["Diseño de quórum", "Red de almacenamiento", "Ensayo de continuidad"], "¿Hay nodos y enlaces independientes?", "Por nodo, capacidad útil y ensayo.", "Documentar el tiempo de recuperación y la integridad de la réplica.", "Reproducir la pérdida de un nodo en laboratorio y recuperar el servicio sin perder una operación de prueba."],
  ["Cloud", "Costos y presupuestos cloud", "Atribuye consumo por área y alerta antes de exceder el presupuesto.",
    ["AWS Cost Explorer", "AWS Budgets"], ["Etiquetas", "Presupuesto mensual", "Alertas de consumo"], "¿Hay cuentas separadas por producto o ambiente?", "Por cuenta y frecuencia de análisis. Separar consumo cloud.", "Conciliar el total con un reporte de facturación autorizado."],
  ["Cloud", "Infraestructura como código", "Prepara entornos repetibles con revisión de cambios antes de aplicarlos.",
    ["OpenTofu", "GitHub Actions"], ["Módulos", "Plan revisable", "Documentación de reversión"], "¿Qué entornos y regiones se requieren?", "Por ambiente, proveedor y recurso administrado.", "Verificar que un segundo plan no proponga cambios inesperados."],
  ["Cloud", "Contenedores administrados", "Despliegues con versiones, salud y reversión de aplicaciones.",
    ["Kubernetes", "Helm", "Argo CD"], ["Manifiestos", "Límites de recursos", "Prueba de reversión"], "¿Existe soporte de guardia y presupuesto de operación?", "Por aplicación y clúster, con consumo aparte.", "Medir el tiempo de recuperación tras una versión de prueba defectuosa.", "Desplegar una aplicación de muestra y demostrar recuperación automática y reversión."],
  ["Cloud", "Recuperación entre regiones", "Prepara un entorno alternativo para interrupciones regionales.",
    ["AWS Backup", "OpenTofu"], ["Mapa de dependencias", "Copia regional", "Ejercicio de recuperación"], "¿Qué regiones y límites de residencia están permitidos?", "Por capacidad, tráfico y ejercicio.", "Comparar pérdida de datos y demora con los objetivos acordados.", "Recuperar el entorno en una región de ensayo y registrar tiempos y costos."],
  ["Seguridad", "Revisión de accesos y MFA", "Reduce permisos excedentes y mejora la recuperación de cuentas.",
    ["Microsoft Entra ID", "Microsoft Authenticator"], ["Cuentas y perfiles", "Cobertura de segundo factor", "Procedimiento de recuperación"], "¿Qué accesos son críticos y quién los aprueba?", "Por directorio, usuarios y aplicaciones.", "Verificar perfiles de ejemplo y recuperación controlada con el responsable."],
  ["Seguridad", "Gestión de actualizaciones", "Prioriza correcciones y ventanillas de mantenimiento por criticidad.",
    ["Ansible", "WSUS"], ["Inventario de versiones", "Grupo piloto", "Registro de cambios"], "¿Qué equipos admiten reinicios y cuál es el horario?", "Por plataforma y cantidad de equipos.", "Verificar versiones y funcionamiento del grupo piloto."],
  ["Seguridad", "Respuesta ante incidentes", "Define responsables y decisiones para contener y recuperar la operación.",
    ["TheHive", "Wazuh"], ["Guías de atención", "Canales de aviso", "Simulacro de mesa"], "¿Quién declara el incidente y autoriza acciones?", "Por escenario y participantes, sin prometer atención continua.", "Entregar cronología y acciones correctivas del ejercicio.", "Dirigir un simulacro con datos ficticios y evaluar tiempos de escalamiento."],
  ["Seguridad", "Evidencias de control y continuidad", "Organiza la evidencia de los controles priorizados sin ofrecer certificación.",
    ["NinjaTech Plataforma", "OWASP ASVS"], ["Dueños de control", "Evidencia vigente", "Plan de cierre"], "¿Qué políticas y auditorías internas existen?", "Por controles revisados y talleres.", "Comprobar que cada control tiene alcance, responsable y evidencia trazable."],
  ["Datos e IA", "Indicadores de negocio", "Transforma reportes dispersos en métricas verificables por área.",
    ["Metabase", "PostgreSQL"], ["Diccionario", "Modelo de consulta", "Panel por rol"], "¿Qué decisiones se toman y cómo se calculan hoy las cifras?", "Por fuente e indicador.", "Conciliar resultados con un periodo de referencia."],
  ["Datos e IA", "Transcripción y actas de reunión", "Convierte audio autorizado en acuerdos pendientes de revisión.",
    ["Whisper", "Ollama"], ["Transcripción local", "Acuerdos y responsables", "Descarte del audio"], "¿Existe consentimiento y cuánto tiempo se retienen archivos?", "Por hora de audio, idioma y nivel de revisión.", "Contrastar fragmentos con la grabación autorizada y validar el acta."],
  ["Datos e IA", "Asistente documental con citas", "Localiza respuestas con referencias y restricciones por equipo.",
    ["pgvector", "Ollama"], ["Índice de documentos", "Citas", "Pruebas de permisos"], "¿Quién autoriza los documentos y cuándo pierden vigencia?", "Por volumen, actualización y consumo del modelo.", "El asistente cita el documento permitido o indica falta de evidencia.", "Probar aislamiento de dos perfiles y medir respuestas correctas con un conjunto de preguntas."],
  ["Datos e IA", "Automatización de flujos internos", "Conecta formularios, aprobación humana y seguimiento.",
    ["n8n", "Webhooks"], ["Validación", "Aprobaciones", "Manejo de fallos"], "¿Quién aprueba y qué ocurre si el sistema externo falla?", "Por flujo, integraciones y licencias.", "Reprocesar un pedido de prueba sin crear duplicados."],
  ["Operaciones y OT", "Inventario de activos industriales", "Relaciona equipos con procesos a partir de información aprobada por planta.",
    ["NetBox", "diagrams.net"], ["Fuentes autorizadas", "Dependencias", "Responsables de activos"], "¿Qué documentación entregará el responsable de planta?", "Por línea, documentos y validación, sin intervención en planta.", "Conciliar una muestra de activos con el inventario del operador.", "Preparar el inventario de una línea simulada y conseguir revisión de un especialista OT."],
  ["Operaciones y OT", "Seguimiento de órdenes y tiempos", "Ordena responsables, avance y aceptación de cada trabajo.",
    ["NinjaTech Plataforma", "Excel"], ["Plantilla de carga", "Control de estado", "Informe de cierre"], "¿Quién registra y valida cada orden?", "Por flujo, perfiles e integraciones.", "Recorrer una orden de prueba desde la solicitud hasta el cierre."],
  ["Operaciones y OT", "Tablero de producción con datos históricos", "Visualiza paradas e indicadores desde extractos autorizados.",
    ["Grafana", "PostgreSQL"], ["Importación de extractos", "Cálculo de paradas", "Panel de turno"], "¿Qué fuentes y definiciones de parada se usan?", "Por línea, turno e indicador.", "Cuadrar un turno con el reporte de planta, sin acceder a maquinaria.", "Validar cálculos con datos sintéticos e identificar pérdidas de información."],
];
for (const [area, title, summary, tools, includes, qualification, quote, evidence, trainingGoal] of candidates) {
  OFERTAS.push({ area, title, type: "Servicio", summary, tools, includes, qualification, quote, evidence, trainingGoal, repositories: [] });
}

const packages: [AreaOferta, string, string[], string, string, string][] = [
  ["Cloud", "Nube con control de gasto", ["Infraestructura como código", "Costos y presupuestos cloud", "CI/CD y operación cloud"],
    "Una aplicación piloto con despliegue repetible, alertas de gasto y seguimiento.", "¿Quién controla la cuenta y acepta los límites de gasto?", "Comparar el plan con el entorno de prueba y recibir una alerta simulada."],
  ["Seguridad", "Protección de la oficina", ["Seguridad perimetral", "Revisión de accesos y MFA", "Gestión de actualizaciones"],
    "Protección de la red, cuentas y equipos en una sede.", "¿Cuántos accesos, equipos y sedes están autorizados?", "Validar acceso de un perfil permitido y recuperación de un equipo de prueba."],
  ["Datos e IA", "Reuniones con seguimiento", ["Transcripción y actas de reunión", "Automatización de flujos internos", "Indicadores de negocio"],
    "Del audio aprobado al seguimiento de compromisos.", "¿Quién consiente, valida y recibe el acta?", "Seguir un acuerdo de ejemplo desde el acta hasta el panel sin duplicarlo."],
  ["Operaciones y OT", "Trazabilidad de planta", ["Inventario de activos industriales", "Seguimiento de órdenes y tiempos", "Tablero de producción con datos históricos"],
    "Vincula activos, órdenes y reportes de turno a partir de datos autorizados.", "¿Qué información está autorizada para el piloto fuera de planta?", "Conciliar las órdenes, activos y horas de un turno simulado."],
  ["Desarrollo", "Aplicación con soporte", ["Integración de sistemas por API", "Automatización de pruebas web", "Mantenimiento de aplicaciones"],
    "Una integración con pruebas repetibles y soporte acordado por separado.", "¿Qué operaciones no pueden interrumpirse?", "Repetir la operación de prueba y documentar el proceso de soporte."],
  ["Infraestructura", "Continuidad de la sede", ["Respaldo y recuperación de datos", "Cobertura Wi-Fi por sede", "Directorio e identidad corporativa"],
    "Conectividad, accesos y continuidad del trabajo diario.", "¿Cuántas sedes, identidades y equipos abarca la intervención?", "Validar conectividad, acceso y restauración con muestras de la sede."],
];
for (const [area, title, names, summary, qualification, evidence] of packages) {
  const services = names.map((name) => OFERTAS.find((offer) => offer.title === name && offer.type === "Servicio")!);
  OFERTAS.push(bundle({ area, title, summary, qualification, evidence,
    trainingGoal: services.some((item) => item.trainingGoal) ? evidence : undefined,
    quote: "Desglosar cada servicio, sus licencias y las renovaciones. Confirmar dependencias y responsables antes de ofertar.",
    parts: services.map((item) => ({ title: item.title, tools: item.tools ?? [], quantity: 1, unit: "servicio" })),
  }));
}

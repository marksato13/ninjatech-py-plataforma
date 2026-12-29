export const AREAS_OFERTA = ["Desarrollo", "Infraestructura", "Cloud", "Seguridad", "Datos e IA", "Operaciones y OT"] as const;
export const TIPOS_OFERTA = ["Servicio", "SoluciÃ³n", "Producto", "Paquete"] as const;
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
    includes: ["PÃ¡gina web adaptada a celular", "Dominio .com por 1 aÃ±o", "Hosting por 1 aÃ±o", "5 correos corporativos con firma profesional", "SEO inicial", "BotÃ³n directo a WhatsApp", "1 ronda de cambios"],
    qualification: "Confirma pÃ¡ginas, contenido, marca, dueÃ±o del dominio y correo de contacto.",
    quote: "Separar diseÃ±o y puesta en marcha de la renovaciÃ³n anual. Acordar lÃ­mites de pÃ¡ginas y cuÃ¡ndo empieza el aÃ±o contratado.",
    evidence: "Probar mÃ³vil, formulario y correo. Entregar titularidad, fecha de renovaciÃ³n y guÃ­a de actualizaciÃ³n.",
    repositories: [],
  },
  {
    title: "RediseÃ±o web y accesibilidad", area: "Desarrollo", type: "Servicio",
    summary: "Mejora de un sitio existente a partir de un diagnÃ³stico de experiencia, contenido y accesibilidad.",
    includes: ["DiagnÃ³stico visual", "Prototipo y revisiÃ³n", "ImplementaciÃ³n y comparaciÃ³n antes/despuÃ©s"],
    qualification: "Pedir URL, pÃ¡ginas prioritarias, datos de conversiÃ³n disponibles y acceso a un entorno de prueba.",
    quote: "Cotizar por plantillas y pÃ¡ginas. Acordar el alcance de contenidos, migraciÃ³n y mediciÃ³n.",
    evidence: "Capturas comparables en mÃ³vil y escritorio, pruebas de teclado y resultados de aceptaciÃ³n.",
    repositories: [],
  },
  {
    title: "Portal o aplicaciÃ³n a medida", area: "Desarrollo", type: "SoluciÃ³n",
    summary: "AplicaciÃ³n para centralizar un proceso con perfiles, estados y trazabilidad.",
    includes: ["Mapa del proceso", "MVP por entregas", "Pruebas por rol y guÃ­a de operaciÃ³n"],
    qualification: "Identificar roles, entradas, integraciones, histÃ³rico y criterios de aceptaciÃ³n.",
    quote: "Cotizar descubrimiento y MVP por hitos. Estimar mantenimiento e integraciones como partidas separadas.",
    evidence: "Recorridos por rol, pruebas de aceptaciÃ³n y entrega de cÃ³digo y manuales acordados.",
    repositories: ["ninjatech-py-plataforma"],
  },
  {
    title: "ProgramaciÃ³n de ProducciÃ³n", area: "Desarrollo", type: "SoluciÃ³n",
    summary: "Organiza pedidos, programaciÃ³n y seguimiento de un Ã¡rea de producciÃ³n.",
    includes: ["Mapa de pedido a despacho", "ConfiguraciÃ³n del flujo", "Piloto con datos de ejemplo"],
    qualification: "Validar capacidad, turnos, prioridades, fuente de pedidos y quiÃ©n aprueba el plan.",
    quote: "Separar diagnÃ³stico, piloto y adopciÃ³n. Estimar ERP e importaciones segÃºn muestras.",
    evidence: "Conciliar un lote de pedidos con el plan, documentar excepciones y obtener aceptaciÃ³n.",
    repositories: ["ninjadev-py-programacion-produccion"],
  },
  {
    title: "NinjaTech Dojo", area: "Desarrollo", type: "Producto",
    summary: "Entorno de formaciÃ³n prÃ¡ctica con katas, escenarios y evidencia de aprendizaje.",
    includes: ["DemostraciÃ³n guiada", "SelecciÃ³n de katas por nivel", "Criterios de aprendizaje para un piloto"],
    qualification: "Identificar audiencia, equipos disponibles, objetivos y acompaÃ±amiento.",
    quote: "Definir alcance del piloto, nÃºmero de participantes y soporte antes de comprometer modalidad comercial.",
    evidence: "Practicar una kata, registrar su evidencia y revisar resultados de la cohorte.",
    repositories: [],
  },
  {
    title: "Red y monitoreo inicial", area: "Infraestructura", type: "Paquete",
    summary: "Paquete para poner bajo control equipos, enlaces y alertas de una primera sede.",
    includes: ["Inventario y topologÃ­a", "RevisiÃ³n de switches, routers y Wi-Fi", "Monitoreo base", "Runbook de atenciÃ³n"],
    qualification: "Pedir nÃºmero de sedes y equipos, horario disponible y responsable de atenciÃ³n.",
    quote: "Separar diagnÃ³stico, instalaciÃ³n, licencias y operaciÃ³n. Cotizar ampliaciones por sede o dispositivo.",
    evidence: "Inventario aprobado, diagrama, alerta de prueba y responsables de escalamiento.",
    repositories: [],
  },
  {
    title: "VirtualizaciÃ³n y recuperaciÃ³n", area: "Infraestructura", type: "SoluciÃ³n",
    summary: "DiseÃ±o de una plataforma de mÃ¡quinas virtuales con respaldo y restauraciÃ³n comprobada.",
    includes: ["Capacidad y dependencias", "DiseÃ±o de virtualizaciÃ³n", "Respaldo y ensayo de recuperaciÃ³n"],
    qualification: "Levantar cargas, licencias, retenciÃ³n y los objetivos RPO y RTO.",
    quote: "Separar licencias, almacenamiento, migraciÃ³n por ola y pruebas de recuperaciÃ³n.",
    evidence: "Restaurar una carga de prueba y medir los tiempos y la pÃ©rdida admisible de datos.",
    repositories: [],
  },
  {
    title: "Mesa de ayuda e inventario TI", area: "Infraestructura", type: "SoluciÃ³n",
    summary: "Centraliza activos, responsables y solicitudes de soporte.",
    includes: ["Inventario y responsables", "Colas y prioridades", "GuÃ­a de soporte y escalamiento"],
    qualification: "Medir cantidad de activos, sedes, agentes de atenciÃ³n y fuentes de datos.",
    quote: "Cotizar implantaciÃ³n, carga inicial y operaciÃ³n segÃºn volumen y horario.",
    evidence: "Registrar un activo, abrir un ticket y verificar el cumplimiento del flujo.",
    repositories: [],
  },
  {
    title: "Base cloud y migraciÃ³n piloto", area: "Cloud", type: "SoluciÃ³n",
    summary: "Prepara una cuenta cloud con accesos, entornos, presupuesto y una carga piloto.",
    includes: ["DiseÃ±o de cuenta, red y accesos", "Presupuesto y alertas", "MigraciÃ³n piloto y reversiÃ³n"],
    qualification: "Confirmar proveedor, residencia de datos, criticidad y consumo actual.",
    quote: "Separar implementaciÃ³n del consumo del proveedor y documentar supuestos de capacidad.",
    evidence: "Inventario cloud, revisiÃ³n de accesos y comparaciÃ³n de costo estimado con el piloto.",
    repositories: [],
  },
  {
    title: "CI/CD y operaciÃ³n cloud", area: "Cloud", type: "Servicio",
    summary: "Estandariza el camino desde la integraciÃ³n de cÃ³digo hasta el despliegue aprobado.",
    includes: ["Pipeline y artefactos", "Ambientes y aprobaciones", "Monitoreo y plan de reversiÃ³n"],
    qualification: "Confirmar repositorios, flujo de ramas, proveedor, horarios y responsables.",
    quote: "Cotizar por aplicaciÃ³n y ambiente. Separar runners, infraestructura y operaciÃ³n recurrente.",
    evidence: "ConstrucciÃ³n reproducible, ejecuciÃ³n en QA, smoke test y rollback ensayado.",
    repositories: [],
  },
  {
    title: "Seguridad perimetral", area: "Seguridad", type: "Servicio",
    summary: "RevisiÃ³n autorizada del perÃ­metro y priorizaciÃ³n de mejoras de configuraciÃ³n.",
    includes: ["Inventario del perÃ­metro", "RevisiÃ³n defensiva de accesos", "Matriz de comunicaciones y plan de mejora"],
    qualification: "Acordar equipos, alcance de solo lectura, dueÃ±o de cada sistema y responsables de aprobaciÃ³n.",
    quote: "Cotizar segÃºn sedes, equipos y complejidad. Las correcciones se presupuestan tras el diagnÃ³stico.",
    evidence: "Hallazgos priorizados, comunicaciones justificadas y acta de revisiÃ³n.",
    repositories: [],
  },
  {
    title: "NinjaSec Solution", area: "Seguridad", type: "Producto",
    summary: "Centraliza inventario y evidencias defensivas para preparar reportes de infraestructura y seguridad.",
    includes: ["DemostraciÃ³n con datos ficticios", "Mapeo de equipos y fuentes", "Reporte piloto"],
    qualification: "Inventariar fabricantes, fuentes autorizadas y destinatarios del reporte. Confirmar versiÃ³n del conector.",
    quote: "Separar piloto e integraciÃ³n. Cotizar soporte y conectores tras validar compatibilidad.",
    evidence: "Comparar un reporte con su fuente y registrar alcance y cobertura por equipo.",
    repositories: [],
  },
  {
    title: "Monitoreo de seguridad", area: "Seguridad", type: "SoluciÃ³n",
    summary: "Centraliza eventos defensivos y define cÃ³mo se revisan, notifican y escalan.",
    includes: ["Fuentes y retenciÃ³n", "Panel y alertas de prueba", "Runbook de triage"],
    qualification: "Medir volumen de eventos y acordar criticidad, horario y responsabilidades de respuesta.",
    quote: "Separar implantaciÃ³n, consumo, retenciÃ³n y cobertura operativa. Definir quÃ© incluye el SLA.",
    evidence: "Generar un evento benigno y verificar su recepciÃ³n, aviso y escalamiento.",
    repositories: [],
  },
  {
    title: "DiagnÃ³stico SGSI y hoja de ruta", area: "Seguridad", type: "Servicio",
    summary: "Ordena alcance, inventario, riesgos y evidencias para preparar un SGSI.",
    includes: ["Entrevistas y alcance", "Brechas y prioridades", "Plan de tratamiento y responsables"],
    qualification: "Validar sedes, procesos, alcance, patrocinador y fecha objetivo.",
    quote: "Separar diagnÃ³stico y acompaÃ±amiento de la auditorÃ­a o certificaciÃ³n externa.",
    evidence: "Inventario de brechas, responsables y aceptaciÃ³n de la hoja de ruta.",
    repositories: [],
  },
  {
    title: "AutomatizaciÃ³n documental con IA", area: "Datos e IA", type: "SoluciÃ³n",
    summary: "Piloto para buscar y resumir informaciÃ³n autorizada con fuentes y revisiÃ³n humana.",
    includes: ["SelecciÃ³n de fuentes", "Flujo con citas y revisiÃ³n", "MediciÃ³n de calidad y costo"],
    qualification: "Confirmar clasificaciÃ³n de datos, permisos, volumen y criterio para validar respuestas.",
    quote: "Separar piloto, conectores y operaciÃ³n. Estimar costos por ejecuciÃ³n y revisiÃ³n humana.",
    evidence: "Evaluar respuestas con citas verificables, aislamiento de datos y casos sin evidencia.",
    repositories: [],
  },
  {
    title: "Pase a operaciÃ³n TI/OT", area: "Operaciones y OT", type: "Servicio",
    summary: "Prepara el expediente y las aprobaciones para transferir un servicio a operaciÃ³n.",
    includes: ["SAD y dependencias", "SLA, RFC, QA, rollback y runbook", "Conformidad operativa segÃºn criticidad"],
    qualification: "Confirmar si el destino es TI, cloud u OT, criticidad, responsables y ventanas de mantenimiento.",
    quote: "Separar documentaciÃ³n, ensayos, coordinaciÃ³n y acompaÃ±amiento. En OT incluir validaciÃ³n de planta y FAT/SAT segÃºn alcance.",
    evidence: "Expediente revisado, aprobaciones registradas y traspaso a soporte. Probar en un entorno autorizado y aislado.",
    repositories: ["ninjatech-arquitectura"],
  },
  {
    title: "AutomatizaciÃ³n de entregables BIM", area: "Operaciones y OT", type: "SoluciÃ³n",
    summary: "Piloto para normalizar y revisar entregables BIM antes de emitirlos.",
    includes: ["Reglas de nombres y entrega", "ValidaciÃ³n sobre muestras", "Reporte de observaciones"],
    qualification: "Confirmar formato, herramienta, parÃ¡metros y versiones de modelos aceptadas.",
    quote: "Cotizar reglas, volumen y compatibilidad por separado. Acordar revisiÃ³n humana del resultado.",
    evidence: "Modelo de muestra, reporte reproducible y conformidad del responsable tÃ©cnico.",
    repositories: ["ninjaauto-bim"],
  },
];

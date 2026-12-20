"""26-P2 · requisito 10: los 40 objetivos de gobierno y gestión de COBIT 2019.

Catálogo fijo en código, como el del Anexo A de ISO 27001 en
`compliance/iso27001_2022.py`: no cambia por cliente y no necesita tabla.

⚠️ Códigos y títulos escritos de memoria del modelo, no copiados de la
publicación de ISACA. Verificarlos contra el marco oficial antes de usarlos en
un encargo real.
"""

from __future__ import annotations

DOMINIOS = {
    "EDM": "Evaluar, dirigir y monitorizar",
    "APO": "Alinear, planificar y organizar",
    "BAI": "Construir, adquirir e implementar",
    "DSS": "Entregar, dar servicio y soporte",
    "MEA": "Monitorizar, evaluar y valorar",
}

# (código, título oficial en inglés)
OBJETIVOS: list[tuple[str, str]] = [
    ("EDM01", "Ensured Governance Framework Setting and Maintenance"),
    ("EDM02", "Ensured Benefits Delivery"),
    ("EDM03", "Ensured Risk Optimization"),
    ("EDM04", "Ensured Resource Optimization"),
    ("EDM05", "Ensured Stakeholder Engagement"),
    ("APO01", "Managed I&T Management Framework"),
    ("APO02", "Managed Strategy"),
    ("APO03", "Managed Enterprise Architecture"),
    ("APO04", "Managed Innovation"),
    ("APO05", "Managed Portfolio"),
    ("APO06", "Managed Budget and Costs"),
    ("APO07", "Managed Human Resources"),
    ("APO08", "Managed Relationships"),
    ("APO09", "Managed Service Agreements"),
    ("APO10", "Managed Vendors"),
    ("APO11", "Managed Quality"),
    ("APO12", "Managed Risk"),
    ("APO13", "Managed Security"),
    ("APO14", "Managed Data"),
    ("BAI01", "Managed Programs"),
    ("BAI02", "Managed Requirements Definition"),
    ("BAI03", "Managed Solutions Identification and Build"),
    ("BAI04", "Managed Availability and Capacity"),
    ("BAI05", "Managed Organizational Change"),
    ("BAI06", "Managed IT Changes"),
    ("BAI07", "Managed IT Change Acceptance and Transitioning"),
    ("BAI08", "Managed Knowledge"),
    ("BAI09", "Managed Assets"),
    ("BAI10", "Managed Configuration"),
    ("BAI11", "Managed Projects"),
    ("DSS01", "Managed Operations"),
    ("DSS02", "Managed Service Requests and Incidents"),
    ("DSS03", "Managed Problems"),
    ("DSS04", "Managed Continuity"),
    ("DSS05", "Managed Security Services"),
    ("DSS06", "Managed Business Process Controls"),
    ("MEA01", "Managed Performance and Conformance Monitoring"),
    ("MEA02", "Managed System of Internal Control"),
    ("MEA03", "Managed Compliance With External Requirements"),
    ("MEA04", "Managed Assurance"),
]

POR_CODIGO = dict(OBJETIVOS)

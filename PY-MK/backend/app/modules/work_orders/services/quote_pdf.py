"""Cotización en PDF (D-40).

Recibe la misma cotización que entrega `GET /quotes/{id}` (`QuoteDetailOut`): los
importes son los que el servidor guardó al calcularla, no se vuelven a calcular
aquí. Un borrador lleva la marca en cada página. Las descripciones son párrafos
dentro de la tabla, así que un texto largo se parte en líneas y la tabla pasa de
página repitiendo su cabecera.
"""

from __future__ import annotations

import io
from datetime import date, datetime, timedelta
from decimal import Decimal
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.modules.work_orders.schemas.work_order import QuoteDetailOut

_DARK = colors.HexColor("#1E293B")
_MUTED = colors.HexColor("#64748B")
_BORDER = colors.HexColor("#CBD5E1")
_ALT = colors.HexColor("#F1F5F9")
_ROJO = colors.HexColor("#B91C1C")

MARCA = "NinjaTech"
_ITEM = {"labor": "Mano de obra", "material": "Material", "travel": "Traslado"}
_ESTADO = {
    "draft": "Borrador", "sent": "Esperando respuesta", "approved": "Aprobada", "rejected": "Rechazada",
    "expired": "Vencida", "superseded": "Reemplazada",
}
_SIMBOLO = {"PEN": "S/", "USD": "US$"}
_MONEDA = {"PEN": "Soles (PEN)", "USD": "Dólares estadounidenses (USD)"}
_LIMA = timedelta(hours=-5)


def dinero(monto: Decimal, moneda: str) -> str:
    """Como la pantalla (`Intl.NumberFormat("es-PE")`): «S/ 1,234.56»."""
    return f"{_SIMBOLO.get(moneda, moneda)} {monto:,.2f}"


def _cantidad(n: Decimal) -> str:
    return f"{n.normalize():f}" if n == n.to_integral() else f"{n:,.2f}"


def _dia(d: date | None) -> str:
    return d.strftime("%d/%m/%Y") if d else "—"


def _dia_lima(instante: datetime | None) -> date | None:
    return (instante + _LIMA).date() if instante else None


def _estilos() -> dict[str, ParagraphStyle]:
    base = {"fontName": "Helvetica", "textColor": _DARK, "fontSize": 9.5, "leading": 13}
    return {
        "marca": ParagraphStyle("marca", **{**base, "fontName": "Helvetica-Bold", "fontSize": 11, "textColor": _MUTED}),
        "titulo": ParagraphStyle("titulo", **{**base, "fontName": "Helvetica-Bold", "fontSize": 18, "leading": 22}),
        "sub": ParagraphStyle("sub", **{**base, "textColor": _MUTED}),
        "celda": ParagraphStyle("celda", **base),
        "cabecera": ParagraphStyle("cabecera", **{**base, "fontName": "Helvetica-Bold", "textColor": colors.white}),
        "num": ParagraphStyle("num", **{**base, "alignment": 2}),
        "borrador": ParagraphStyle("borrador", **{**base, "fontName": "Helvetica-Bold", "textColor": _ROJO,
                                                  "borderColor": _ROJO, "borderWidth": 1, "borderPadding": 6,
                                                  "spaceBefore": 8, "spaceAfter": 8}),
    }


def build_quote_pdf(q: QuoteDetailOut, *, cliente: str, asunto: str) -> bytes:
    borrador = q.status == "draft"
    e = _estilos()
    p = lambda texto, estilo="celda": Paragraph(escape(str(texto)), e[estilo])  # noqa: E731

    def pie(canvas, doc) -> None:
        canvas.saveState()
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(_MUTED)
        canvas.drawString(18 * mm, 10 * mm, f"{MARCA} · Cotización {q.number} · versión {q.version}")
        canvas.drawRightString(doc.pagesize[0] - 18 * mm, 10 * mm, f"Página {doc.page}")
        if borrador:
            canvas.setFont("Helvetica-Bold", 60)
            canvas.setFillColor(colors.Color(0.73, 0.11, 0.11, alpha=0.12))
            canvas.translate(doc.pagesize[0] / 2, doc.pagesize[1] / 2)
            canvas.rotate(35)
            canvas.drawCentredString(0, 0, "BORRADOR")
        canvas.restoreState()

    historia: list = [p(MARCA, "marca"), p(f"Cotización {q.number}", "titulo"), p(f"Versión {q.version}", "sub")]
    if borrador:
        historia.append(p("BORRADOR: todavía no se ha enviado al cliente y no es una cotización válida.", "borrador"))
    historia.append(Spacer(1, 6 * mm))

    datos = [
        ("Cliente", cliente), ("Asunto", asunto), ("Estado", _ESTADO.get(q.status, q.status)),
        ("Emitida", _dia(_dia_lima(q.sent_at))), ("Vigente hasta", _dia(q.valid_until)),
        ("Moneda", _MONEDA.get(q.currency, q.currency)),
    ]
    tabla_datos = Table([[p(k, "sub"), p(v)] for k, v in datos], colWidths=[32 * mm, None])
    tabla_datos.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))
    historia += [tabla_datos, Spacer(1, 6 * mm)]

    if offer := q.catalog_snapshot:
        edition = f"revisión {offer.revision}" if offer.revision else "ficha inicial"
        historia.append(p(f"Oferta de referencia · {offer.title} · {edition}", "sub"))
        if offer.summary:
            historia.append(p(offer.summary))
        for part in offer.components:
            term = f" · {part.duration_months} meses" if part.duration_months else ""
            historia.append(p(f"{part.title} · {part.quantity} {part.unit}{term}"))
        historia.append(p("El alcance contratado se detalla en las partidas incluidas."))
        historia.append(Spacer(1, 3 * mm))
    labels = {"setup": "Puesta en marcha", "renewal": "Renovación", "optional": "Opcional, fuera del total"}
    filas = [[p(t, "cabecera") for t in ("Tipo", "Descripción", "Cantidad", "Precio unitario", "Importe")]]
    for item in q.items:
        label = labels.get(item.billing)
        detail = f"{label} · {item.description}" if label else item.description
        filas.append([p(_ITEM.get(item.kind, item.kind)), p(detail), p(_cantidad(item.quantity), "num"),
                      p(dinero(item.unit_price, q.currency), "num"), p(dinero(item.line_total, q.currency), "num")])
    tabla = Table(filas, colWidths=[26 * mm, None, 20 * mm, 30 * mm, 30 * mm], repeatRows=1)
    tabla.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), _DARK),
        ("GRID", (0, 0), (-1, -1), 0.5, _BORDER),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        *[("BACKGROUND", (0, i), (-1, i), _ALT) for i in range(2, len(filas), 2)],
    ]))
    historia += [tabla, Spacer(1, 5 * mm)]

    impuesto = ("IGV (18 %)", dinero(q.tax, q.currency)) if q.tax > 0 else ("Sin IGV", dinero(q.tax, q.currency))
    totales = Table([[p("Subtotal"), p(dinero(q.subtotal, q.currency), "num")],
                     [p(impuesto[0]), p(impuesto[1], "num")],
                     [Paragraph("<b>Total</b>", e["celda"]),
                      Paragraph(f"<b>{escape(dinero(q.total, q.currency))}</b>", e["num"])]],
                    colWidths=[40 * mm, 40 * mm], hAlign="RIGHT")
    totales.setStyle(TableStyle([("LINEABOVE", (0, 2), (-1, 2), 1, _DARK)]))
    historia.append(totales)

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm,
                            topMargin=18 * mm, bottomMargin=18 * mm,
                            title=f"Cotización {q.number} v{q.version}", author=MARCA)
    doc.build(historia, onFirstPage=pie, onLaterPages=pie)
    return buffer.getvalue()

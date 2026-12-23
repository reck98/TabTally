"""Export service for generating CSV and PDF expense reports."""
from __future__ import annotations

import csv
import io
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.calculations.engine import from_minor_units


def format_currency(amount_minor: int, currency: str = "INR") -> str:
    symbol = "₹" if currency.upper() == "INR" else f"{currency.upper()} "
    val = from_minor_units(abs(amount_minor))
    prefix = "-" if amount_minor < 0 else ""
    return f"{prefix}{symbol}{val}"


def format_currency_pdf(amount_minor: int, currency: str = "INR") -> str:
    # Helvetica in ReportLab does not embed ₹ glyph reliably, use INR prefix cleanly
    code = currency.upper()
    val = from_minor_units(abs(amount_minor))
    prefix = "-" if amount_minor < 0 else ""
    return f"{prefix}{code} {val}"


def generate_csv_report(outing: dict[str, Any], expenses: list[dict[str, Any]], summary: dict[str, Any]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    currency = outing.get("currency", "INR")

    writer.writerow(["TabTally Expense Report"])
    writer.writerow(["Outing", outing["name"]])
    writer.writerow(["Date", outing["date"]])
    if outing.get("location"):
        writer.writerow(["Location", outing["location"]])
    writer.writerow(["Currency", currency])
    writer.writerow(["Grand Total", from_minor_units(summary["grand_total_minor"])])
    writer.writerow([])

    writer.writerow(["Expenses"])
    writer.writerow(["Date", "Description", "Category", "Qty", "Amount", "Payer", "Split Method", "Beneficiaries"])
    for exp in expenses:
        beneficiaries = "; ".join(
            f"{a['participant_name']}: {from_minor_units(a['amount_minor'])}"
            for a in exp.get("allocations", [])
        )
        writer.writerow([
            exp["date"],
            exp["description"],
            exp["category"],
            exp["quantity"],
            from_minor_units(exp["total_amount_minor"]),
            exp["payer_name"],
            exp["split_method"],
            beneficiaries,
        ])

    writer.writerow([])
    writer.writerow(["Participant Summary"])
    writer.writerow(["Name", "Consumed", "Paid", "Payments Made", "Payments Received", "Net Balance"])
    for p in summary["participant_balances"]:
        writer.writerow([
            p["name"],
            from_minor_units(p["consumed_minor"]),
            from_minor_units(p["paid_minor"]),
            from_minor_units(p["payments_made_minor"]),
            from_minor_units(p["payments_received_minor"]),
            from_minor_units(p["net_balance_minor"]),
        ])

    writer.writerow([])
    writer.writerow(["Pending Settlements"])
    writer.writerow(["From", "To", "Amount"])
    for s in summary["suggested_settlements"]:
        writer.writerow([s["from_name"], s["to_name"], from_minor_units(s["amount_minor"])])

    return buf.getvalue()


def generate_pdf_report(outing: dict[str, Any], expenses: list[dict[str, Any]], summary: dict[str, Any]) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
    )
    styles = getSampleStyleSheet()
    currency = outing.get("currency", "INR")

    burgundy = colors.HexColor("#810B38")
    deep_brown = colors.HexColor("#541A1A")
    cream = colors.HexColor("#F1E2D1")
    beige = colors.HexColor("#DCC3AA")

    title_style = ParagraphStyle(
        "TabTallyTitle",
        parent=styles["Heading1"],
        fontSize=20,
        textColor=deep_brown,
        spaceAfter=4,
    )
    subtitle_style = ParagraphStyle(
        "TabTallySub",
        parent=styles["Normal"],
        fontSize=10,
        textColor=colors.HexColor("#6B4F4A"),
        spaceAfter=12,
    )
    heading_style = ParagraphStyle(
        "TabTallyHeading",
        parent=styles["Heading2"],
        fontSize=13,
        textColor=deep_brown,
        spaceBefore=12,
        spaceAfter=6,
    )

    elements = []
    elements.append(Paragraph(f"TabTally — {outing['name']}", title_style))
    meta_parts = [f"Date: {outing['date']}"]
    if outing.get("location"):
        meta_parts.append(f"Location: {outing['location']}")
    meta_parts.append(f"Grand Total: {format_currency_pdf(summary['grand_total_minor'], currency)}")
    elements.append(Paragraph("  |  ".join(meta_parts), subtitle_style))

    # Participant Balances
    elements.append(Paragraph("Participant Summary", heading_style))
    bal_data = [["Participant", "Consumed", "Paid", "Settled Net", "Balance"]]
    for p in summary["participant_balances"]:
        settled_delta = p["payments_made_minor"] - p["payments_received_minor"]
        bal_data.append([
            p["name"],
            format_currency_pdf(p["consumed_minor"], currency),
            format_currency_pdf(p["paid_minor"], currency),
            format_currency_pdf(settled_delta, currency),
            format_currency_pdf(p["net_balance_minor"], currency),
        ])
    bal_table = Table(bal_data, colWidths=[56 * mm, 30 * mm, 30 * mm, 30 * mm, 32 * mm])
    bal_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), burgundy),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, cream]),
        ("GRID", (0, 0), (-1, -1), 0.5, beige),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    elements.append(bal_table)

    # Settlements
    elements.append(Paragraph("Suggested Settlements", heading_style))
    if summary["suggested_settlements"]:
        set_data = [["From", "To", "Amount"]]
        for s in summary["suggested_settlements"]:
            set_data.append([s["from_name"], s["to_name"], format_currency_pdf(s["amount_minor"], currency)])
        set_table = Table(set_data, colWidths=[64 * mm, 64 * mm, 50 * mm])
        set_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), deep_brown),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 9),
            ("ALIGN", (2, 0), (2, -1), "RIGHT"),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, cream]),
            ("GRID", (0, 0), (-1, -1), 0.5, beige),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ]))
        elements.append(set_table)
    else:
        elements.append(Paragraph("All balances are settled.", styles["Normal"]))

    # Itemized expenses
    elements.append(Paragraph("Itemized Expenses", heading_style))
    exp_data = [["Date", "Item", "Category", "Payer", "Amount"]]
    for e in expenses:
        exp_data.append([
            e["date"],
            e["description"][:36],
            e["category"],
            e["payer_name"][:18],
            format_currency_pdf(e["total_amount_minor"], currency),
        ])
    exp_table = Table(exp_data, colWidths=[24 * mm, 64 * mm, 26 * mm, 32 * mm, 32 * mm])
    exp_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), burgundy),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("ALIGN", (4, 0), (4, -1), "RIGHT"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, cream]),
        ("GRID", (0, 0), (-1, -1), 0.5, beige),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    elements.append(exp_table)

    elements.append(Spacer(1, 10))
    elements.append(Paragraph("Generated by TabTally — Every outing. Every expense. Fairly split.", subtitle_style))

    doc.build(elements)
    return buf.getvalue()

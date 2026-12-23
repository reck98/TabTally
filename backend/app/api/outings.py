"""Outings, participants, itemized expenses, flexible splitting, summaries,
settlements, partial payments, secure read-only share links, and PDF/CSV exports.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, Response, status

from app.api.deps import get_current_user, get_database, get_owned_outing
from app.calculations.engine import (
    AllocationInput,
    ExpenseItem,
    PaymentRecord,
    calculate_outing_finances,
    compute_expense_allocations,
    from_minor_units,
    to_minor_units,
)
from app.core.database import DatabaseClient
from app.core.exceptions import BadRequestError, ForbiddenError, NotFoundError
from app.schemas.outing import (
    ExpenseCreate,
    ExpenseUpdate,
    OutingCreate,
    OutingUpdate,
    ParticipantCreate,
    ParticipantUpdate,
    PaymentCreate,
)
from app.security.crypto import (
    generate_opaque_token,
    hash_secret_value,
    new_id,
    utcnow,
    utcnow_iso,
)
from app.services.export_service import generate_csv_report, generate_pdf_report

router = APIRouter(prefix="/api/v1", tags=["outings"])


def _load_outing_details(db: DatabaseClient, outing: dict) -> dict[str, Any]:
    outing_id = outing["id"]
    participants = [
        dict(r)
        for r in db.fetchall(
            "SELECT * FROM participants WHERE outing_id = ? ORDER BY created_at ASC",
            (outing_id,),
        )
    ]
    part_map = {p["id"]: p["name"] for p in participants}

    expense_rows = [
        dict(r)
        for r in db.fetchall(
            "SELECT * FROM expenses WHERE outing_id = ? ORDER BY date DESC, created_at DESC",
            (outing_id,),
        )
    ]
    expenses: list[dict[str, Any]] = []
    calc_expenses: list[ExpenseItem] = []

    if expense_rows:
        exp_ids = [e["id"] for e in expense_rows]
        placeholders = ",".join("?" for _ in exp_ids)
        alloc_rows = db.fetchall(
            f"SELECT * FROM expense_allocations WHERE expense_id IN ({placeholders})",
            tuple(exp_ids),
        )
        allocs_by_exp: dict[str, list[dict[str, Any]]] = {}
        for a in alloc_rows:
            d = dict(a)
            d["participant_name"] = part_map.get(d["participant_id"], "Unknown")
            d["amount"] = float(from_minor_units(d["amount_minor"]))
            allocs_by_exp.setdefault(d["expense_id"], []).append(d)

        payer_rows = db.fetchall(
            f"SELECT * FROM expense_payers WHERE expense_id IN ({placeholders})",
            tuple(exp_ids),
        )
        payers_by_exp: dict[str, list[dict[str, Any]]] = {}
        for pr in payer_rows:
            d = dict(pr)
            d["participant_name"] = part_map.get(d["participant_id"], "Unknown")
            d["amount"] = float(from_minor_units(d["amount_minor"]))
            payers_by_exp.setdefault(d["expense_id"], []).append(d)

        for e in expense_rows:
            e_allocs = allocs_by_exp.get(e["id"], [])
            e_payers = payers_by_exp.get(e["id"], [])
            if not e_payers:
                e_payers = [{
                    "participant_id": e["payer_participant_id"],
                    "participant_name": part_map.get(e["payer_participant_id"], "Unknown"),
                    "amount_minor": int(e["total_amount_minor"]),
                    "amount": float(from_minor_units(int(e["total_amount_minor"]))),
                }]
            e["payer_name"] = part_map.get(e["payer_participant_id"], "Unknown")
            e["amount"] = float(from_minor_units(int(e["total_amount_minor"])))
            e["is_adjustment"] = bool(e["is_adjustment"])
            e["is_tax_inclusive"] = bool(e["is_tax_inclusive"])
            e["allocations"] = e_allocs
            e["payers"] = e_payers
            expenses.append(e)

            calc_expenses.append(
                ExpenseItem(
                    id=e["id"],
                    total_amount_minor=int(e["total_amount_minor"]),
                    payers=[(p["participant_id"], int(p["amount_minor"])) for p in e_payers],
                    allocations=[(a["participant_id"], int(a["amount_minor"])) for a in e_allocs],
                    is_adjustment=bool(e["is_adjustment"]),
                    is_tax_inclusive=bool(e["is_tax_inclusive"]),
                )
            )

    payment_rows = [
        dict(r)
        for r in db.fetchall(
            "SELECT * FROM payments WHERE outing_id = ? ORDER BY payment_date DESC, created_at DESC",
            (outing_id,),
        )
    ]
    payments: list[dict[str, Any]] = []
    calc_payments: list[PaymentRecord] = []
    for pay in payment_rows:
        pay["payer_name"] = part_map.get(pay["payer_participant_id"], "Unknown")
        pay["receiver_name"] = part_map.get(pay["receiver_participant_id"], "Unknown")
        pay["amount"] = float(from_minor_units(int(pay["amount_minor"])))
        payments.append(pay)
        calc_payments.append(
            PaymentRecord(
                id=pay["id"],
                payer_participant_id=pay["payer_participant_id"],
                receiver_participant_id=pay["receiver_participant_id"],
                amount_minor=int(pay["amount_minor"]),
                status=pay["status"],
            )
        )

    calc = calculate_outing_finances(
        participants=[(p["id"], p["name"]) for p in participants],
        expenses=calc_expenses,
        payments=calc_payments,
    )

    summary = {
        "total_expense_minor": calc.total_expense_minor,
        "total_adjustments_minor": calc.total_adjustments_minor,
        "grand_total_minor": calc.grand_total_minor,
        "total_paid_minor": calc.total_paid_minor,
        "total_settled_minor": calc.total_settled_minor,
        "balance_sum_minor": calc.balance_sum_minor,
        "is_settled": calc.is_settled,
        "participant_count": len(participants),
        "expense_count": len(expenses),
        "participant_balances": [
            {
                "participant_id": b.participant_id,
                "name": b.name,
                "consumed_minor": b.consumed_minor,
                "paid_minor": b.paid_minor,
                "final_share_minor": b.final_share_minor,
                "payments_made_minor": b.payments_made_minor,
                "payments_received_minor": b.payments_received_minor,
                "raw_balance_minor": b.raw_balance_minor,
                "net_balance_minor": b.net_balance_minor,
            }
            for b in calc.participant_balances
        ],
        "suggested_settlements": [
            {
                "from_participant_id": s.from_participant_id,
                "from_name": s.from_name,
                "to_participant_id": s.to_participant_id,
                "to_name": s.to_name,
                "amount_minor": s.amount_minor,
            }
            for s in calc.suggested_settlements
        ],
    }

    return {
        "outing": outing,
        "participants": participants,
        "expenses": expenses,
        "payments": payments,
        "summary": summary,
    }


def _validate_participants_belong(db: DatabaseClient, outing_id: str, participant_ids: list[str]) -> None:
    if not participant_ids:
        raise BadRequestError("At least one participant is required.")
    unique_ids = list(set(participant_ids))
    placeholders = ",".join("?" for _ in unique_ids)
    rows = db.fetchall(
        f"SELECT id FROM participants WHERE outing_id = ? AND id IN ({placeholders})",
        (outing_id, *unique_ids),
    )
    found = {r["id"] for r in rows}
    missing = [pid for pid in unique_ids if pid not in found]
    if missing:
        raise BadRequestError("One or more participants do not belong to this outing.")


def _validate_and_build_payers(
    db: DatabaseClient,
    outing_id: str,
    total_amount_minor: int,
    default_payer_id: str,
    payers_input: Optional[list[Any]],
) -> list[tuple[str, int]]:
    if not payers_input:
        _validate_participants_belong(db, outing_id, [default_payer_id])
        return [(default_payer_id, total_amount_minor)]

    payer_ids = [p.participant_id for p in payers_input]
    _validate_participants_belong(db, outing_id, payer_ids)
    result = [(p.participant_id, to_minor_units(p.amount)) for p in payers_input]
    paid_sum = sum(amt for _, amt in result)
    if paid_sum != abs(total_amount_minor) and paid_sum != total_amount_minor:
        raise BadRequestError(
            f"Payer amounts ({from_minor_units(paid_sum)}) must equal total expense ({from_minor_units(total_amount_minor)})."
        )
    if total_amount_minor < 0 and paid_sum > 0:
        result = [(pid, -amt) for pid, amt in result]
    return result


# ─── Dashboard Aggregate ───────────────────────────────────────────

@router.get("/dashboard")
def get_dashboard(
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    outing_rows = [
        dict(r)
        for r in db.fetchall(
            "SELECT * FROM outings WHERE owner_id = ? ORDER BY date DESC, created_at DESC",
            (user["id"],),
        )
    ]
    previews = []
    total_expenditure_minor = 0
    total_pending_settlements_minor = 0
    active_count = 0
    completed_count = 0

    for o in outing_rows:
        details = _load_outing_details(db, o)
        s = details["summary"]
        if o["status"] == "active":
            active_count += 1
        elif o["status"] == "completed":
            completed_count += 1
        total_expenditure_minor += s["grand_total_minor"]
        pending_amt = sum(tr["amount_minor"] for tr in s["suggested_settlements"])
        total_pending_settlements_minor += pending_amt
        previews.append({
            **o,
            "participant_count": s["participant_count"],
            "expense_count": s["expense_count"],
            "grand_total_minor": s["grand_total_minor"],
            "pending_settlement_minor": pending_amt,
            "is_settled": s["is_settled"],
        })

    return {
        "stats": {
            "total_outings": len(outing_rows),
            "active_outings": active_count,
            "completed_outings": completed_count,
            "total_expenditure_minor": total_expenditure_minor,
            "pending_settlement_minor": total_pending_settlements_minor,
        },
        "outings": previews,
    }


# ─── Outings CRUD ──────────────────────────────────────────────────

@router.get("/outings")
def list_outings(
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    rows = [
        dict(r)
        for r in db.fetchall(
            "SELECT * FROM outings WHERE owner_id = ? ORDER BY date DESC, created_at DESC",
            (user["id"],),
        )
    ]
    result = []
    for o in rows:
        details = _load_outing_details(db, o)
        s = details["summary"]
        pending_amt = sum(tr["amount_minor"] for tr in s["suggested_settlements"])
        result.append({
            **o,
            "participant_count": s["participant_count"],
            "expense_count": s["expense_count"],
            "grand_total_minor": s["grand_total_minor"],
            "pending_settlement_minor": pending_amt,
            "is_settled": s["is_settled"],
        })
    return result


@router.post("/outings", status_code=status.HTTP_201_CREATED)
def create_outing(
    body: OutingCreate,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    outing_id = new_id()
    now = utcnow_iso()
    db.execute(
        """
        INSERT INTO outings (id, owner_id, name, date, location, currency, description, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
        """,
        (
            outing_id,
            user["id"],
            body.name.strip(),
            body.date.strip(),
            (body.location or "").strip() or None,
            body.currency.upper(),
            (body.description or "").strip() or None,
            now,
            now,
        ),
    )
    outing = dict(db.fetchone("SELECT * FROM outings WHERE id = ?", (outing_id,)))
    return {**outing, "participant_count": 0, "expense_count": 0, "grand_total_minor": 0, "pending_settlement_minor": 0, "is_settled": True}


@router.get("/outings/{outing_id}")
def get_outing(
    outing_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    outing = get_owned_outing(outing_id, user, db)
    details = _load_outing_details(db, outing)
    share_links = [
        {
            "id": r["id"],
            "expires_at": r["expires_at"],
            "revoked_at": r["revoked_at"],
            "created_at": r["created_at"],
        }
        for r in db.fetchall(
            "SELECT id, expires_at, revoked_at, created_at FROM shared_links WHERE outing_id = ? AND revoked_at IS NULL ORDER BY created_at DESC",
            (outing_id,),
        )
    ]
    details["share_links"] = share_links
    return details


@router.patch("/outings/{outing_id}")
def update_outing(
    outing_id: str,
    body: OutingUpdate,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    outing = get_owned_outing(outing_id, user, db)
    fields = {
        "name": body.name.strip() if body.name is not None else outing["name"],
        "date": body.date.strip() if body.date is not None else outing["date"],
        "location": (body.location.strip() or None) if body.location is not None else outing["location"],
        "currency": body.currency.upper() if body.currency is not None else outing["currency"],
        "description": (body.description.strip() or None) if body.description is not None else outing["description"],
        "status": body.status if body.status is not None else outing["status"],
        "updated_at": utcnow_iso(),
    }
    db.execute(
        """
        UPDATE outings
        SET name = ?, date = ?, location = ?, currency = ?, description = ?, status = ?, updated_at = ?
        WHERE id = ?
        """,
        (
            fields["name"],
            fields["date"],
            fields["location"],
            fields["currency"],
            fields["description"],
            fields["status"],
            fields["updated_at"],
            outing_id,
        ),
    )
    updated = dict(db.fetchone("SELECT * FROM outings WHERE id = ?", (outing_id,)))
    return updated


@router.delete("/outings/{outing_id}", status_code=status.HTTP_200_OK)
def delete_outing(
    outing_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    get_owned_outing(outing_id, user, db)
    db.execute("DELETE FROM outings WHERE id = ?", (outing_id,))
    return {"message": "Outing deleted successfully."}


# ─── Participants ──────────────────────────────────────────────────

@router.get("/outings/{outing_id}/participants")
def list_participants(
    outing_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    get_owned_outing(outing_id, user, db)
    return [
        dict(r)
        for r in db.fetchall(
            "SELECT * FROM participants WHERE outing_id = ? ORDER BY created_at ASC",
            (outing_id,),
        )
    ]


@router.post("/outings/{outing_id}/participants", status_code=status.HTTP_201_CREATED)
def add_participant(
    outing_id: str,
    body: ParticipantCreate,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    get_owned_outing(outing_id, user, db)
    pid = new_id()
    now = utcnow_iso()
    db.execute(
        """
        INSERT INTO participants (id, outing_id, name, email, phone, avatar, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            pid,
            outing_id,
            body.name.strip(),
            str(body.email).lower() if body.email else None,
            (body.phone or "").strip() or None,
            (body.avatar or "").strip() or None,
            (body.notes or "").strip() or None,
            now,
        ),
    )
    return dict(db.fetchone("SELECT * FROM participants WHERE id = ?", (pid,)))


@router.patch("/participants/{participant_id}")
def update_participant(
    participant_id: str,
    body: ParticipantUpdate,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    part = db.fetchone("SELECT * FROM participants WHERE id = ?", (participant_id,))
    if not part:
        raise NotFoundError("Participant not found.")
    get_owned_outing(part["outing_id"], user, db)

    db.execute(
        """
        UPDATE participants
        SET name = ?, email = ?, phone = ?, avatar = ?, notes = ?
        WHERE id = ?
        """,
        (
            body.name.strip() if body.name is not None else part["name"],
            str(body.email).lower() if body.email is not None else part["email"],
            (body.phone.strip() or None) if body.phone is not None else part["phone"],
            (body.avatar.strip() or None) if body.avatar is not None else part["avatar"],
            (body.notes.strip() or None) if body.notes is not None else part["notes"],
            participant_id,
        ),
    )
    return dict(db.fetchone("SELECT * FROM participants WHERE id = ?", (participant_id,)))


@router.delete("/participants/{participant_id}")
def delete_participant(
    participant_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    part = db.fetchone("SELECT * FROM participants WHERE id = ?", (participant_id,))
    if not part:
        raise NotFoundError("Participant not found.")
    get_owned_outing(part["outing_id"], user, db)

    in_exp = db.fetchone(
        "SELECT id FROM expenses WHERE payer_participant_id = ? LIMIT 1", (participant_id,)
    )
    in_alloc = db.fetchone(
        "SELECT id FROM expense_allocations WHERE participant_id = ? LIMIT 1", (participant_id,)
    )
    in_pay = db.fetchone(
        "SELECT id FROM payments WHERE payer_participant_id = ? OR receiver_participant_id = ? LIMIT 1",
        (participant_id, participant_id),
    )
    if in_exp or in_alloc or in_pay:
        raise BadRequestError(
            "Cannot remove a participant who is linked to existing expenses or settlements."
        )

    db.execute("DELETE FROM participants WHERE id = ?", (participant_id,))
    return {"message": "Participant removed."}


# ─── Expenses ──────────────────────────────────────────────────────

@router.get("/outings/{outing_id}/expenses")
def list_expenses(
    outing_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    outing = get_owned_outing(outing_id, user, db)
    return _load_outing_details(db, outing)["expenses"]


@router.post("/outings/{outing_id}/expenses", status_code=status.HTTP_201_CREATED)
def create_expense(
    outing_id: str,
    body: ExpenseCreate,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    outing = get_owned_outing(outing_id, user, db)
    total_minor = to_minor_units(body.amount)
    if total_minor < 0 and not body.is_adjustment:
        raise BadRequestError("Negative amounts are only allowed for discounts/adjustments.")

    beneficiary_ids = [a.participant_id for a in body.allocations]
    _validate_participants_belong(db, outing_id, beneficiary_ids)
    payers = _validate_and_build_payers(db, outing_id, total_minor, body.payer_participant_id, body.payers)

    try:
        computed_allocs = compute_expense_allocations(
            total_amount_minor=total_minor,
            split_method=body.split_method,
            allocations=[AllocationInput(participant_id=a.participant_id, value=a.value) for a in body.allocations],
        )
    except ValueError as exc:
        raise BadRequestError(str(exc), code="invalid_split")

    expense_id = new_id()
    now = utcnow_iso()
    primary_payer = payers[0][0]

    with db.transaction():
        db.execute(
            """
            INSERT INTO expenses (
                id, outing_id, description, category, total_amount_minor, quantity,
                payer_participant_id, split_method, is_adjustment, adjustment_type,
                is_tax_inclusive, date, notes, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                expense_id,
                outing_id,
                body.description.strip(),
                body.category,
                total_minor,
                body.quantity,
                primary_payer,
                body.split_method,
                1 if body.is_adjustment else 0,
                body.adjustment_type,
                1 if body.is_tax_inclusive else 0,
                body.date.strip(),
                (body.notes or "").strip() or None,
                now,
                now,
            ),
        )
        for p_id, p_amt in payers:
            db.execute(
                """
                INSERT INTO expense_payers (id, expense_id, participant_id, amount_minor, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (new_id(), expense_id, p_id, p_amt, now),
            )
        for ca in computed_allocs:
            db.execute(
                """
                INSERT INTO expense_allocations (
                    id, expense_id, participant_id, amount_minor, allocation_type, share_value, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (new_id(), expense_id, ca.participant_id, ca.amount_minor, ca.allocation_type, ca.share_value, now),
            )

    details = _load_outing_details(db, outing)
    created = next((e for e in details["expenses"] if e["id"] == expense_id), None)
    return {"expense": created, "summary": details["summary"]}


@router.patch("/expenses/{expense_id}")
def update_expense(
    expense_id: str,
    body: ExpenseUpdate,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    existing = db.fetchone("SELECT * FROM expenses WHERE id = ?", (expense_id,))
    if not existing:
        raise NotFoundError("Expense not found.")
    outing = get_owned_outing(existing["outing_id"], user, db)
    outing_id = outing["id"]

    is_adjustment = body.is_adjustment if body.is_adjustment is not None else bool(existing["is_adjustment"])
    total_minor = to_minor_units(body.amount) if body.amount is not None else int(existing["total_amount_minor"])
    if total_minor < 0 and not is_adjustment:
        raise BadRequestError("Negative amounts are only allowed for discounts/adjustments.")

    split_method = body.split_method or existing["split_method"]
    default_payer = body.payer_participant_id or existing["payer_participant_id"]
    now = utcnow_iso()

    if body.allocations is not None:
        beneficiary_ids = [a.participant_id for a in body.allocations]
        _validate_participants_belong(db, outing_id, beneficiary_ids)
        alloc_inputs = [AllocationInput(participant_id=a.participant_id, value=a.value) for a in body.allocations]
    else:
        existing_allocs = db.fetchall("SELECT * FROM expense_allocations WHERE expense_id = ?", (expense_id,))
        alloc_inputs = [
            AllocationInput(
                participant_id=a["participant_id"],
                value=None if split_method in ("equal", "shared") else a["share_value"],
            )
            for a in existing_allocs
        ]

    try:
        computed_allocs = compute_expense_allocations(
            total_amount_minor=total_minor,
            split_method=split_method,
            allocations=alloc_inputs,
        )
    except ValueError as exc:
        raise BadRequestError(str(exc), code="invalid_split")

    payers = _validate_and_build_payers(db, outing_id, total_minor, default_payer, body.payers)
    primary_payer = payers[0][0]

    with db.transaction():
        db.execute(
            """
            UPDATE expenses
            SET description = ?, category = ?, total_amount_minor = ?, quantity = ?,
                payer_participant_id = ?, split_method = ?, is_adjustment = ?, adjustment_type = ?,
                is_tax_inclusive = ?, date = ?, notes = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                body.description.strip() if body.description is not None else existing["description"],
                body.category or existing["category"],
                total_minor,
                body.quantity if body.quantity is not None else existing["quantity"],
                primary_payer,
                split_method,
                1 if is_adjustment else 0,
                body.adjustment_type if body.adjustment_type is not None else existing["adjustment_type"],
                1 if (body.is_tax_inclusive if body.is_tax_inclusive is not None else bool(existing["is_tax_inclusive"])) else 0,
                body.date.strip() if body.date is not None else existing["date"],
                (body.notes.strip() or None) if body.notes is not None else existing["notes"],
                now,
                expense_id,
            ),
        )
        db.execute("DELETE FROM expense_payers WHERE expense_id = ?", (expense_id,))
        for p_id, p_amt in payers:
            db.execute(
                "INSERT INTO expense_payers (id, expense_id, participant_id, amount_minor, created_at) VALUES (?, ?, ?, ?, ?)",
                (new_id(), expense_id, p_id, p_amt, now),
            )
        db.execute("DELETE FROM expense_allocations WHERE expense_id = ?", (expense_id,))
        for ca in computed_allocs:
            db.execute(
                """
                INSERT INTO expense_allocations (
                    id, expense_id, participant_id, amount_minor, allocation_type, share_value, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (new_id(), expense_id, ca.participant_id, ca.amount_minor, ca.allocation_type, ca.share_value, now),
            )

    details = _load_outing_details(db, outing)
    updated = next((e for e in details["expenses"] if e["id"] == expense_id), None)
    return {"expense": updated, "summary": details["summary"]}


@router.delete("/expenses/{expense_id}")
def delete_expense(
    expense_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    existing = db.fetchone("SELECT * FROM expenses WHERE id = ?", (expense_id,))
    if not existing:
        raise NotFoundError("Expense not found.")
    outing = get_owned_outing(existing["outing_id"], user, db)
    db.execute("DELETE FROM expenses WHERE id = ?", (expense_id,))
    details = _load_outing_details(db, outing)
    return {"message": "Expense deleted.", "summary": details["summary"]}


# ─── Summary & Settlements ─────────────────────────────────────────

@router.get("/outings/{outing_id}/summary")
def get_summary(
    outing_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    outing = get_owned_outing(outing_id, user, db)
    return _load_outing_details(db, outing)["summary"]


@router.get("/outings/{outing_id}/settlements")
def get_settlements(
    outing_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    outing = get_owned_outing(outing_id, user, db)
    details = _load_outing_details(db, outing)
    return {
        "suggested_settlements": details["summary"]["suggested_settlements"],
        "participant_balances": details["summary"]["participant_balances"],
        "payments": details["payments"],
        "is_settled": details["summary"]["is_settled"],
    }


@router.get("/outings/{outing_id}/settlement-history")
def get_settlement_history(
    outing_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    outing = get_owned_outing(outing_id, user, db)
    return _load_outing_details(db, outing)["payments"]


@router.post("/outings/{outing_id}/settlements", status_code=status.HTTP_201_CREATED)
def record_settlement_payment(
    outing_id: str,
    body: PaymentCreate,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    outing = get_owned_outing(outing_id, user, db)
    if body.payer_participant_id == body.receiver_participant_id:
        raise BadRequestError("Payer and receiver cannot be the same participant.")
    _validate_participants_belong(db, outing_id, [body.payer_participant_id, body.receiver_participant_id])

    amount_minor = to_minor_units(body.amount)
    if amount_minor <= 0:
        raise BadRequestError("Payment amount must be greater than zero.")

    # Check current net balance to prevent overpayment
    current_details = _load_outing_details(db, outing)
    bal_map = {b["participant_id"]: b["net_balance_minor"] for b in current_details["summary"]["participant_balances"]}
    payer_bal = bal_map.get(body.payer_participant_id, 0)
    receiver_bal = bal_map.get(body.receiver_participant_id, 0)

    if payer_bal >= 0:
        raise BadRequestError("This participant does not currently owe money.")
    if receiver_bal <= 0:
        raise BadRequestError("This receiver is not currently owed money.")

    max_allowed = min(-payer_bal, receiver_bal)
    if amount_minor > max_allowed:
        raise BadRequestError(
            f"Payment exceeds remaining owed balance ({from_minor_units(max_allowed)})."
        )

    payment_status = "partial" if amount_minor < max_allowed else body.status
    payment_id = new_id()
    now = utcnow_iso()
    db.execute(
        """
        INSERT INTO payments (
            id, outing_id, payer_participant_id, receiver_participant_id,
            amount_minor, payment_date, reference, status, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            payment_id,
            outing_id,
            body.payer_participant_id,
            body.receiver_participant_id,
            amount_minor,
            body.payment_date.strip(),
            (body.reference or "").strip() or None,
            payment_status,
            now,
        ),
    )
    updated = _load_outing_details(db, outing)
    payment = next((p for p in updated["payments"] if p["id"] == payment_id), None)
    return {"payment": payment, "summary": updated["summary"]}


# ─── Sharing & Exports ─────────────────────────────────────────────

@router.post("/outings/{outing_id}/share", status_code=status.HTTP_201_CREATED)
def create_share_link(
    outing_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    get_owned_outing(outing_id, user, db)
    raw_token = generate_opaque_token(32)
    token_hash = hash_secret_value(raw_token)
    share_id = new_id()
    now = utcnow()
    expires_at = (now + timedelta(days=30)).isoformat()

    db.execute(
        """
        INSERT INTO shared_links (id, outing_id, token_hash, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?)
        """,
        (share_id, outing_id, token_hash, expires_at, now.isoformat()),
    )
    return {
        "id": share_id,
        "token": raw_token,
        "expires_at": expires_at,
        "created_at": now.isoformat(),
    }


@router.delete("/share/{share_id}")
def revoke_share_link(
    share_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    row = db.fetchone("SELECT * FROM shared_links WHERE id = ?", (share_id,))
    if not row:
        raise NotFoundError("Share link not found.")
    get_owned_outing(row["outing_id"], user, db)
    db.execute("UPDATE shared_links SET revoked_at = ? WHERE id = ?", (utcnow_iso(), share_id))
    return {"message": "Share link revoked."}


@router.get("/shared/{token}")
def get_shared_outing(
    token: str,
    db: DatabaseClient = Depends(get_database),
):
    token_hash = hash_secret_value(token.strip())
    link = db.fetchone("SELECT * FROM shared_links WHERE token_hash = ?", (token_hash,))
    if not link or link.get("revoked_at"):
        raise NotFoundError("Shared link is invalid or has been revoked.")

    if link.get("expires_at"):
        exp = datetime.fromisoformat(link["expires_at"])
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp <= utcnow():
            raise ForbiddenError("This shared link has expired.")

    outing = db.fetchone(
        "SELECT id, name, date, location, currency, description, status FROM outings WHERE id = ?",
        (link["outing_id"],),
    )
    if not outing:
        raise NotFoundError("Outing not found.")

    details = _load_outing_details(db, dict(outing))
    # Strip private contact details from shared read-only view
    public_participants = [
        {"id": p["id"], "name": p["name"], "avatar": p["avatar"]}
        for p in details["participants"]
    ]
    return {
        "outing": details["outing"],
        "participants": public_participants,
        "expenses": details["expenses"],
        "summary": details["summary"],
        "read_only": True,
    }


@router.get("/outings/{outing_id}/export/csv")
def export_outing_csv(
    outing_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    outing = get_owned_outing(outing_id, user, db)
    details = _load_outing_details(db, outing)
    csv_data = generate_csv_report(outing, details["expenses"], details["summary"])
    safe_name = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in outing["name"])[:40]
    return Response(
        content=csv_data,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="tabtally_{safe_name}.csv"'},
    )


@router.get("/outings/{outing_id}/export/pdf")
def export_outing_pdf(
    outing_id: str,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    outing = get_owned_outing(outing_id, user, db)
    details = _load_outing_details(db, outing)
    pdf_bytes = generate_pdf_report(outing, details["expenses"], details["summary"])
    safe_name = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in outing["name"])[:40]
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="tabtally_{safe_name}.pdf"'},
    )

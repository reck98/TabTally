"""Pure, independently testable financial calculation engine for TabTally.

All monetary values are represented as integer minor currency units (e.g., paise for INR:
₹92.50 = 9250) to eliminate floating-point drift.

Core invariants:
1. Who consumed an item and who paid for it are strictly separated.
2. Sum of allocations for every expense equals its total_amount_minor exactly.
3. Sum of net balances across all participants always equals zero (before and after payments).
4. Rounding is deterministic (largest remainder method, tie-broken by participant_id).
5. Settlement algorithm minimizes transactions greedily and deterministically.
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal, Optional, Sequence

SplitMethod = Literal[
    "equal",
    "unequal",
    "percentage",
    "quantity",
    "individual",
    "shared",
]


@dataclass(frozen=True)
class AllocationInput:
    participant_id: str
    value: Optional[float] = None  # amount_minor for unequal/individual, % for percentage, qty for quantity


@dataclass(frozen=True)
class CalculatedAllocation:
    participant_id: str
    amount_minor: int
    allocation_type: str
    share_value: Optional[float] = None


@dataclass(frozen=True)
class ExpenseItem:
    id: str
    total_amount_minor: int
    payers: Sequence[tuple[str, int]]  # (participant_id, paid_amount_minor)
    allocations: Sequence[tuple[str, int]]  # (participant_id, consumed_amount_minor)
    is_adjustment: bool = False
    is_tax_inclusive: bool = False


@dataclass(frozen=True)
class PaymentRecord:
    id: str
    payer_participant_id: str
    receiver_participant_id: str
    amount_minor: int
    status: str = "completed"


@dataclass(frozen=True)
class ParticipantBalance:
    participant_id: str
    name: str
    consumed_minor: int
    paid_minor: int
    final_share_minor: int
    payments_made_minor: int
    payments_received_minor: int
    net_balance_minor: int  # positive => owed money; negative => owes money
    raw_balance_minor: int  # before settlements: paid - final_share


@dataclass(frozen=True)
class SettlementTransfer:
    from_participant_id: str
    from_name: str
    to_participant_id: str
    to_name: str
    amount_minor: int


@dataclass(frozen=True)
class OutingCalculationResult:
    total_expense_minor: int
    total_adjustments_minor: int
    grand_total_minor: int
    total_paid_minor: int
    total_settled_minor: int
    participant_balances: list[ParticipantBalance]
    suggested_settlements: list[SettlementTransfer]
    balance_sum_minor: int  # invariant check: must be 0
    is_settled: bool


def to_minor_units(amount_major: float | int | str | Decimal) -> int:
    """Convert a major currency unit (e.g. 92.50 INR) to integer minor units (9250 paise)."""
    d = Decimal(str(amount_major)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return int(d * 100)


def from_minor_units(amount_minor: int) -> str:
    """Format integer minor units to 2-decimal string."""
    d = Decimal(amount_minor) / Decimal(100)
    return f"{d:.2f}"


def allocate_proportionally(
    total_amount_minor: int,
    weights: Sequence[tuple[str, Decimal]],
) -> list[tuple[str, int]]:
    """Deterministically split an integer amount proportionally using largest-remainder method.
    Supports negative totals (e.g., discounts) as well as positive totals.
    """
    if not weights:
        raise ValueError("At least one beneficiary is required for allocation.")
    if total_amount_minor == 0:
        return [(pid, 0) for pid, _ in weights]

    total_weight = sum(w for _, w in weights)
    if total_weight <= 0:
        raise ValueError("Total split weight must be greater than zero.")

    sign = -1 if total_amount_minor < 0 else 1
    abs_total = abs(total_amount_minor)

    exact_shares: list[tuple[str, int, Decimal]] = []
    floor_sum = 0
    for pid, w in weights:
        exact = (Decimal(abs_total) * w) / total_weight
        floored = int(exact)  # non-negative
        remainder = exact - Decimal(floored)
        floor_sum += floored
        exact_shares.append((pid, floored, remainder))

    leftover = abs_total - floor_sum
    # Deterministic tie-breaking: largest remainder desc, then participant_id asc
    ranked_indices = sorted(
        range(len(exact_shares)),
        key=lambda i: (-exact_shares[i][2], exact_shares[i][0]),
    )
    bonus = [0] * len(exact_shares)
    for idx in ranked_indices[:leftover]:
        bonus[idx] = 1

    return [
        (pid, sign * (floored + bonus[i]))
        for i, (pid, floored, _) in enumerate(exact_shares)
    ]


def compute_expense_allocations(
    total_amount_minor: int,
    split_method: str,
    allocations: Sequence[AllocationInput],
) -> list[CalculatedAllocation]:
    """Compute exact integer-minor allocations for an expense based on split method."""
    if not allocations:
        raise ValueError("At least one beneficiary must be selected.")

    method = split_method.lower()

    if method in ("equal", "shared"):
        weights = [(a.participant_id, Decimal(1)) for a in allocations]
        split = allocate_proportionally(total_amount_minor, weights)
        return [
            CalculatedAllocation(
                participant_id=pid,
                amount_minor=amt,
                allocation_type=method,
                share_value=None,
            )
            for pid, amt in split
        ]

    if method in ("unequal", "individual"):
        if method == "individual" and len(allocations) == 1 and allocations[0].value is None:
            return [
                CalculatedAllocation(
                    participant_id=allocations[0].participant_id,
                    amount_minor=total_amount_minor,
                    allocation_type="individual",
                    share_value=total_amount_minor / 100.0,
                )
            ]
        result: list[CalculatedAllocation] = []
        running_sum = 0
        for a in allocations:
            if a.value is None:
                raise ValueError(f"Explicit amount is required for {method} split.")
            # `value` is passed in major currency units by callers (e.g. 100.00) or converted before calling
            amt_minor = to_minor_units(a.value)
            running_sum += amt_minor
            result.append(
                CalculatedAllocation(
                    participant_id=a.participant_id,
                    amount_minor=amt_minor,
                    allocation_type=method,
                    share_value=float(a.value),
                )
            )
        if running_sum != total_amount_minor:
            raise ValueError(
                f"Split amounts ({from_minor_units(running_sum)}) must equal total expense ({from_minor_units(total_amount_minor)})."
            )
        return result

    if method == "percentage":
        pct_sum = Decimal(0)
        weights = []
        for a in allocations:
            if a.value is None or a.value < 0:
                raise ValueError("Each participant must have a non-negative percentage.")
            d_val = Decimal(str(a.value))
            pct_sum += d_val
            weights.append((a.participant_id, d_val))
        if abs(pct_sum - Decimal(100)) > Decimal("0.01"):
            raise ValueError(f"Percentages must sum to 100% (got {pct_sum}%).")
        split = allocate_proportionally(total_amount_minor, weights)
        return [
            CalculatedAllocation(
                participant_id=pid,
                amount_minor=amt,
                allocation_type="percentage",
                share_value=float(allocations[i].value or 0),
            )
            for i, (pid, amt) in enumerate(split)
        ]

    if method == "quantity":
        weights = []
        for a in allocations:
            if a.value is None or a.value < 0:
                raise ValueError("Each participant must have a non-negative quantity.")
            weights.append((a.participant_id, Decimal(str(a.value))))
        split = allocate_proportionally(total_amount_minor, weights)
        return [
            CalculatedAllocation(
                participant_id=pid,
                amount_minor=amt,
                allocation_type="quantity",
                share_value=float(allocations[i].value or 0),
            )
            for i, (pid, amt) in enumerate(split)
        ]

    raise ValueError(f"Unsupported split method: {split_method}")


def compute_minimal_settlements(
    balances: dict[str, int],
    names: dict[str, str],
) -> list[SettlementTransfer]:
    """Compute a deterministic, minimal set of settlement transfers.
    Positive balance = creditor (should receive).
    Negative balance = debtor (should pay).
    """
    creditors: list[list] = [
        [pid, amt] for pid, amt in balances.items() if amt > 0
    ]
    debtors: list[list] = [
        [pid, -amt] for pid, amt in balances.items() if amt < 0
    ]

    # Deterministic ordering: largest amount first, tie-break by participant_id
    creditors.sort(key=lambda x: (-x[1], x[0]))
    debtors.sort(key=lambda x: (-x[1], x[0]))

    transfers: list[SettlementTransfer] = []
    i, j = 0, 0
    while i < len(debtors) and j < len(creditors):
        d_pid, d_amt = debtors[i]
        c_pid, c_amt = creditors[j]
        settle_amt = min(d_amt, c_amt)
        if settle_amt > 0:
            transfers.append(
                SettlementTransfer(
                    from_participant_id=d_pid,
                    from_name=names.get(d_pid, d_pid),
                    to_participant_id=c_pid,
                    to_name=names.get(c_pid, c_pid),
                    amount_minor=settle_amt,
                )
            )
        debtors[i][1] -= settle_amt
        creditors[j][1] -= settle_amt
        if debtors[i][1] == 0:
            i += 1
        if creditors[j][1] == 0:
            j += 1

    return transfers


def calculate_outing_finances(
    participants: Sequence[tuple[str, str]],  # (participant_id, name)
    expenses: Sequence[ExpenseItem],
    payments: Sequence[PaymentRecord] = (),
) -> OutingCalculationResult:
    """Calculate full per-person summary and net settlements for an outing."""
    names = {pid: name for pid, name in participants}
    consumed: dict[str, int] = {pid: 0 for pid, _ in participants}
    paid: dict[str, int] = {pid: 0 for pid, _ in participants}
    payments_made: dict[str, int] = {pid: 0 for pid, _ in participants}
    payments_received: dict[str, int] = {pid: 0 for pid, _ in participants}

    total_expense_minor = 0
    total_adjustments_minor = 0

    for exp in expenses:
        if exp.is_tax_inclusive:
            # Tax-inclusive entries are informational only and must not double-count
            continue
        if exp.is_adjustment:
            total_adjustments_minor += exp.total_amount_minor
        else:
            total_expense_minor += exp.total_amount_minor

        for p_id, p_amt in exp.payers:
            if p_id in paid:
                paid[p_id] += p_amt
        for a_id, a_amt in exp.allocations:
            if a_id in consumed:
                consumed[a_id] += a_amt

    total_settled_minor = 0
    for pay in payments:
        if pay.status == "pending":
            continue
        if pay.payer_participant_id in payments_made and pay.receiver_participant_id in payments_received:
            payments_made[pay.payer_participant_id] += pay.amount_minor
            payments_received[pay.receiver_participant_id] += pay.amount_minor
            total_settled_minor += pay.amount_minor

    participant_balances: list[ParticipantBalance] = []
    net_map: dict[str, int] = {}

    for pid, name in participants:
        raw_balance = paid[pid] - consumed[pid]
        # Paying a settlement increases debtor's balance toward 0;
        # receiving a settlement decreases creditor's balance toward 0.
        net_balance = raw_balance + payments_made[pid] - payments_received[pid]
        net_map[pid] = net_balance
        participant_balances.append(
            ParticipantBalance(
                participant_id=pid,
                name=name,
                consumed_minor=consumed[pid],
                paid_minor=paid[pid],
                final_share_minor=consumed[pid],
                payments_made_minor=payments_made[pid],
                payments_received_minor=payments_received[pid],
                net_balance_minor=net_balance,
                raw_balance_minor=raw_balance,
            )
        )

    balance_sum = sum(net_map.values())
    suggested = compute_minimal_settlements(net_map, names)
    grand_total = total_expense_minor + total_adjustments_minor
    total_paid = sum(paid.values())
    is_settled = len(suggested) == 0

    return OutingCalculationResult(
        total_expense_minor=total_expense_minor,
        total_adjustments_minor=total_adjustments_minor,
        grand_total_minor=grand_total,
        total_paid_minor=total_paid,
        total_settled_minor=total_settled_minor,
        participant_balances=participant_balances,
        suggested_settlements=suggested,
        balance_sum_minor=balance_sum,
        is_settled=is_settled,
    )

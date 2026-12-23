from app.calculations.engine import (
    AllocationInput,
    ExpenseItem,
    PaymentRecord,
    allocate_proportionally,
    calculate_outing_finances,
    compute_expense_allocations,
    to_minor_units,
)
from decimal import Decimal
import pytest


def test_three_friends_restaurant_bill_equal_split():
    participants = [("a", "Aashish"), ("b", "Ranjan"), ("c", "Vikram")]
    allocs = compute_expense_allocations(to_minor_units(900), "equal", [AllocationInput(pid) for pid, _ in participants])
    assert sum(a.amount_minor for a in allocs) == 90000
    assert all(a.amount_minor == 30000 for a in allocs)

    exp = ExpenseItem(
        id="e1",
        total_amount_minor=90000,
        payers=[("a", 90000)],
        allocations=[(a.participant_id, a.amount_minor) for a in allocs],
    )
    res = calculate_outing_finances(participants, [exp])
    assert res.balance_sum_minor == 0
    assert res.grand_total_minor == 90000
    bal = {b.participant_id: b.net_balance_minor for b in res.participant_balances}
    assert bal == {"a": 60000, "b": -30000, "c": -30000}
    assert len(res.suggested_settlements) == 2


def test_multiple_payers_and_separate_consumption():
    participants = [("a", "Aashish"), ("r", "Ranjan")]
    # Prompt example: Aashish consumed 900, paid 1200 => +300; Ranjan consumed 500, paid 200 => -300
    e1 = ExpenseItem(
        id="e1",
        total_amount_minor=140000,
        payers=[("a", 120000), ("r", 20000)],
        allocations=[("a", 90000), ("r", 50000)],
    )
    res = calculate_outing_finances(participants, [e1])
    assert res.balance_sum_minor == 0
    bal = {b.participant_id: b for b in res.participant_balances}
    assert bal["a"].consumed_minor == 90000
    assert bal["a"].paid_minor == 120000
    assert bal["a"].net_balance_minor == 30000
    assert bal["r"].consumed_minor == 50000
    assert bal["r"].paid_minor == 20000
    assert bal["r"].net_balance_minor == -30000
    assert res.suggested_settlements[0].from_participant_id == "r"
    assert res.suggested_settlements[0].to_participant_id == "a"
    assert res.suggested_settlements[0].amount_minor == 30000


def test_selected_dish_and_mixed_split_methods():
    participants = [("a", "A"), ("b", "B"), ("c", "C")]
    # Shared dish of 100 among 3 => deterministic rounding: 3334, 3333, 3333
    shared = compute_expense_allocations(10000, "equal", [AllocationInput("a"), AllocationInput("b"), AllocationInput("c")])
    assert [x.amount_minor for x in shared] == [3334, 3333, 3333]
    assert sum(x.amount_minor for x in shared) == 10000

    # Percentage split: 50 / 30 / 20 of 500
    pct = compute_expense_allocations(
        50000,
        "percentage",
        [AllocationInput("a", 50), AllocationInput("b", 30), AllocationInput("c", 20)],
    )
    assert [x.amount_minor for x in pct] == [25000, 15000, 10000]

    # Quantity split: 2 : 1 of 300
    qty = compute_expense_allocations(
        30000,
        "quantity",
        [AllocationInput("a", 2), AllocationInput("b", 1)],
    )
    assert [x.amount_minor for x in qty] == [20000, 10000]

    # Unequal split: 100 and 200 of 300
    unequal = compute_expense_allocations(
        30000,
        "unequal",
        [AllocationInput("a", 100), AllocationInput("b", 200)],
    )
    assert [x.amount_minor for x in unequal] == [10000, 20000]


def test_gst_and_discount_and_partial_settlement():
    participants = [("a", "Aashish"), ("b", "Ranjan")]
    items = [
        ExpenseItem("food", 100000, [("a", 100000)], [("a", 60000), ("b", 40000)]),
        ExpenseItem("gst", 5000, [("a", 5000)], [("a", 3000), ("b", 2000)], is_adjustment=True),
        ExpenseItem("disc", -10000, [("a", -10000)], [("a", -6000), ("b", -4000)], is_adjustment=True),
    ]
    # Ranjan owes 400 + 20 - 40 = 380
    res_before = calculate_outing_finances(participants, items)
    assert res_before.grand_total_minor == 95000
    assert res_before.balance_sum_minor == 0
    assert res_before.suggested_settlements[0].amount_minor == 38000

    # Partial payment of 200
    res_after = calculate_outing_finances(
        participants,
        items,
        payments=[PaymentRecord("p1", "b", "a", 20000, "partial")],
    )
    assert res_after.balance_sum_minor == 0
    assert res_after.suggested_settlements[0].amount_minor == 18000
    assert not res_after.is_settled


def test_tax_inclusive_not_double_counted():
    participants = [("a", "A"), ("b", "B")]
    items = [
        ExpenseItem("food", 50000, [("a", 50000)], [("a", 25000), ("b", 25000)]),
        ExpenseItem("gst_incl", 2500, [("a", 2500)], [("a", 1250), ("b", 1250)], is_adjustment=True, is_tax_inclusive=True),
    ]
    res = calculate_outing_finances(participants, items)
    assert res.grand_total_minor == 50000
    assert res.suggested_settlements[0].amount_minor == 25000


def test_zero_consumption_payer():
    participants = [("payer", "Mom"), ("c1", "Kid 1"), ("c2", "Kid 2")]
    exp = ExpenseItem("e1", 60000, [("payer", 60000)], [("c1", 30000), ("c2", 30000)])
    res = calculate_outing_finances(participants, [exp])
    bal = {b.participant_id: b for b in res.participant_balances}
    assert bal["payer"].consumed_minor == 0
    assert bal["payer"].net_balance_minor == 60000
    assert res.balance_sum_minor == 0


def test_invalid_unequal_and_percentage_raise():
    with pytest.raises(ValueError):
        compute_expense_allocations(30000, "unequal", [AllocationInput("a", 100), AllocationInput("b", 150)])
    with pytest.raises(ValueError):
        compute_expense_allocations(30000, "percentage", [AllocationInput("a", 60), AllocationInput("b", 30)])


def test_deterministic_rounding_tie_break():
    split1 = allocate_proportionally(100, [("z", Decimal(1)), ("a", Decimal(1)), ("m", Decimal(1))])
    split2 = allocate_proportionally(100, [("m", Decimal(1)), ("z", Decimal(1)), ("a", Decimal(1))])
    assert dict(split1) == dict(split2)
    assert dict(split1)["a"] == 34  # earliest participant_id gets the extra minor unit
    assert sum(v for _, v in split1) == 100

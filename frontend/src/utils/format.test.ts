import { describe, expect, it } from 'vitest';
import { buildSettlementInstructions, formatMoney, getInitials } from './format';

describe('format utilities', () => {
  it('formats INR minor units accurately', () => {
    expect(formatMoney(9250, 'INR')).toBe('₹92.50');
    expect(formatMoney(120000, 'INR')).toBe('₹1,200.00');
    expect(formatMoney(-30000, 'INR')).toBe('-₹300.00');
  });

  it('extracts clean initials', () => {
    expect(getInitials('Aashish')).toBe('AA');
    expect(getInitials('Ranjan Kumar')).toBe('RK');
  });

  it('builds readable WhatsApp settlement instructions', () => {
    const text = buildSettlementInstructions(
      'Dinner at XYZ',
      'INR',
      {
        total_expense_minor: 90000,
        total_adjustments_minor: 0,
        grand_total_minor: 90000,
        total_paid_minor: 90000,
        total_settled_minor: 0,
        balance_sum_minor: 0,
        is_settled: false,
        participant_count: 2,
        expense_count: 1,
        participant_balances: [],
        suggested_settlements: [],
      },
      [
        {
          from_participant_id: 'r',
          from_name: 'Ranjan',
          to_participant_id: 'a',
          to_name: 'Aashish',
          amount_minor: 30000,
        },
      ]
    );
    expect(text).toContain('Dinner at XYZ');
    expect(text).toContain('Ranjan pays Aashish: ₹300.00');
  });
});

import type { OutingSummary, SettlementTransfer } from '../types';

export function formatMoney(amountMinor: number, currency = 'INR'): string {
  const absMajor = Math.abs(amountMinor) / 100;
  const code = currency.toUpperCase();
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(absMajor);
  const symbol = code === 'INR' ? '₹' : code === 'USD' ? '$' : code === 'EUR' ? '€' : code === 'GBP' ? '£' : `${code} `;
  return `${amountMinor < 0 ? '-' : ''}${symbol}${formatted}`;
}

export function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function buildSettlementInstructions(
  outingName: string,
  currency: string,
  summary: OutingSummary,
  settlements: SettlementTransfer[]
): string {
  const lines = [
    `TabTally — ${outingName}`,
    `Total: ${formatMoney(summary.grand_total_minor, currency)}`,
    '',
  ];
  if (settlements.length === 0) {
    lines.push('All balances are settled.');
  } else {
    lines.push('Pending settlements:');
    for (const s of settlements) {
      lines.push(`• ${s.from_name} pays ${s.to_name}: ${formatMoney(s.amount_minor, currency)}`);
    }
  }
  return lines.join('\n');
}

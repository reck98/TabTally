export interface User {
  id: string;
  username: string;
  email: string;
  email_verified: boolean;
  created_at: string;
}

export interface AuthResponse {
  user: User;
  access_token: string;
  token_type: string;
  expires_in: number;
}

export interface MessageResponse {
  message: string;
  requires_verification?: boolean;
  dev_code?: string | null;
}

export type OutingStatus = 'active' | 'completed' | 'archived';

export interface OutingSummaryPreview {
  id: string;
  name: string;
  date: string;
  location?: string | null;
  currency: string;
  description?: string | null;
  status: OutingStatus;
  participant_count: number;
  expense_count: number;
  grand_total_minor: number;
  pending_settlement_minor: number;
  is_settled: boolean;
  created_at: string;
  updated_at: string;
}

export interface DashboardResponse {
  stats: {
    total_outings: number;
    active_outings: number;
    completed_outings: number;
    total_expenditure_minor: number;
    pending_settlement_minor: number;
  };
  outings: OutingSummaryPreview[];
}

export interface Participant {
  id: string;
  outing_id?: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  avatar?: string | null;
  notes?: string | null;
  created_at?: string;
}

export type ExpenseCategory =
  | 'Food'
  | 'Drinks'
  | 'Transport'
  | 'Accommodation'
  | 'Entertainment'
  | 'Shopping'
  | 'Miscellaneous';

export type SplitMethod =
  | 'equal'
  | 'unequal'
  | 'percentage'
  | 'quantity'
  | 'individual'
  | 'shared';

export interface ExpenseAllocation {
  id: string;
  expense_id: string;
  participant_id: string;
  participant_name: string;
  amount_minor: number;
  amount: number;
  allocation_type: string;
  share_value?: number | null;
}

export interface ExpensePayer {
  participant_id: string;
  participant_name: string;
  amount_minor: number;
  amount: number;
}

export interface Expense {
  id: string;
  outing_id: string;
  description: string;
  category: ExpenseCategory;
  total_amount_minor: number;
  amount: number;
  quantity: number;
  payer_participant_id: string;
  payer_name: string;
  payers: ExpensePayer[];
  split_method: SplitMethod;
  is_adjustment: boolean;
  adjustment_type?: string | null;
  is_tax_inclusive: boolean;
  date: string;
  notes?: string | null;
  allocations: ExpenseAllocation[];
  created_at: string;
  updated_at: string;
}

export interface ParticipantBalance {
  participant_id: string;
  name: string;
  consumed_minor: number;
  paid_minor: number;
  final_share_minor: number;
  payments_made_minor: number;
  payments_received_minor: number;
  raw_balance_minor: number;
  net_balance_minor: number;
}

export interface SettlementTransfer {
  from_participant_id: string;
  from_name: string;
  to_participant_id: string;
  to_name: string;
  amount_minor: number;
}

export interface PaymentRecord {
  id: string;
  outing_id: string;
  payer_participant_id: string;
  payer_name: string;
  receiver_participant_id: string;
  receiver_name: string;
  amount_minor: number;
  amount: number;
  payment_date: string;
  reference?: string | null;
  status: 'completed' | 'partial' | 'pending';
  created_at: string;
}

export interface OutingSummary {
  total_expense_minor: number;
  total_adjustments_minor: number;
  grand_total_minor: number;
  total_paid_minor: number;
  total_settled_minor: number;
  balance_sum_minor: number;
  is_settled: boolean;
  participant_count: number;
  expense_count: number;
  participant_balances: ParticipantBalance[];
  suggested_settlements: SettlementTransfer[];
}

export interface ShareLinkMeta {
  id: string;
  expires_at?: string | null;
  revoked_at?: string | null;
  created_at: string;
}

export interface OutingDetailResponse {
  outing: OutingSummaryPreview;
  participants: Participant[];
  expenses: Expense[];
  payments: PaymentRecord[];
  summary: OutingSummary;
  share_links?: ShareLinkMeta[];
  read_only?: boolean;
}

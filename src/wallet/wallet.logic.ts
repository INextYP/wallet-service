export class InvalidAmountError extends Error {
  constructor() {
    super('Amount must be a positive number with at most two decimal places');
    this.name = 'InvalidAmountError';
  }
}

const MAX_FRACTION_DIGITS = 2;
const MINOR_UNITS_PER_UNIT = 100;

export function amountToCents(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new InvalidAmountError();
  }
  const scaled = amount * MINOR_UNITS_PER_UNIT;
  const cents = Math.round(scaled);
  if (Math.abs(scaled - cents) > 1e-6) {
    throw new InvalidAmountError();
  }
  if (!Number.isSafeInteger(cents)) {
    throw new InvalidAmountError();
  }
  return cents;
}

export function centsToAmount(cents: number | bigint | string): number {
  return Number(cents) / MINOR_UNITS_PER_UNIT;
}

export function toNumber(value: number | bigint | string): number {
  return Number(value);
}

export interface AccountMoney {
  balance: number;
  available: number;
}

export interface AccountSummaryRow {
  accountId: number;
  balanceCents: number | bigint | string;
  openHoldCents: number | bigint | string;
}

export function toAccountMoney(row: AccountSummaryRow): AccountMoney {
  return {
    balance: centsToAmount(toNumber(row.balanceCents)),
    available: centsToAmount(toAvailableCents(row)),
  };
}

export function toAvailableCents(row: AccountSummaryRow): number {
  return toNumber(row.balanceCents) - toNumber(row.openHoldCents);
}

export interface StoredOperation {
  accountFromId: number | null;
  accountToId: number | null;
  amountCents: number | bigint | string;
}

export interface ExpectedOperation {
  accountFromId: number | null;
  accountToId: number | null;
  amountCents: number;
}

export function isSameOperation(
  stored: StoredOperation,
  expected: ExpectedOperation,
): boolean {
  return (
    stored.accountFromId === expected.accountFromId &&
    stored.accountToId === expected.accountToId &&
    toNumber(stored.amountCents) === expected.amountCents
  );
}

export function primaryCurrency(
  accounts: { currency: string }[],
): string | null {
  return accounts.length > 0 ? accounts[0].currency : null;
}

export interface TransactionRow {
  id: number;
  accountFromId: number | null;
  accountToId: number | null;
  amount: number | bigint | string;
  status: string;
  createdAt: Date;
}

export interface TransactionView {
  id: number;
  amount: number;
  status: string;
  createdAt: Date;
}

export function toTransactionView(row: TransactionRow): TransactionView {
  return {
    id: row.id,
    amount: centsToAmount(row.amount),
    status: row.status,
    createdAt: row.createdAt,
  };
}

export interface StatsRow {
  month: string;
  income: number | bigint | string;
  expense: number | bigint | string;
  count: number | bigint | string;
}

export interface MonthlyStatsView {
  month: string;
  income: number;
  expense: number;
  count: number;
}

export function toMonthlyStatsView(row: StatsRow): MonthlyStatsView {
  return {
    month: row.month,
    income: centsToAmount(row.income),
    expense: centsToAmount(row.expense),
    count: toNumber(row.count),
  };
}

export const FRACTION_DIGITS_LIMIT = MAX_FRACTION_DIGITS;

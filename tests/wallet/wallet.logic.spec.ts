import { describe, expect, it } from '@jest/globals';
import {
  InvalidAmountError,
  amountToCents,
  centsToAmount,
  isSameOperation,
  primaryCurrency,
  toAccountMoney,
  toAvailableCents,
  toMonthlyStatsView,
  toNumber,
  toTransactionView,
} from '../../src/wallet/wallet.logic.js';

describe('amountToCents', () => {
  it('converts whole and fractional amounts to cents', () => {
    expect(amountToCents(100.5)).toBe(10050);
    expect(amountToCents(0.1)).toBe(10);
    expect(amountToCents(2500.1)).toBe(250010);
  });

  it('keeps sums exact where doubles would drift', () => {
    expect(amountToCents(0.1) + amountToCents(0.2)).toBe(30);
    expect(0.1 + 0.2).not.toBe(0.3);
  });

  it.each([0, -1, -0.01, NaN, Infinity, 10.005, 0.001])(
    'rejects invalid amount %p',
    (amount) => {
      expect(() => amountToCents(amount)).toThrow(InvalidAmountError);
    },
  );
});

describe('centsToAmount', () => {
  it('accepts numbers, strings and bigints from the driver', () => {
    expect(centsToAmount(250010)).toBeCloseTo(2500.1, 10);
    expect(centsToAmount('250010')).toBeCloseTo(2500.1, 10);
    expect(centsToAmount(250010n)).toBeCloseTo(2500.1, 10);
  });
});

describe('account money', () => {
  it('subtracts open holds from available only', () => {
    const row = {
      accountId: 101,
      balanceCents: 572368,
      openHoldCents: 30000,
    };
    expect(toAccountMoney(row)).toEqual({
      balance: 5723.68,
      available: 5423.68,
    });
    expect(toAvailableCents(row)).toBe(542368);
  });

  it('keeps available equal to balance without holds', () => {
    expect(
      toAccountMoney({ accountId: 1, balanceCents: 10000, openHoldCents: 0 }),
    ).toEqual({ balance: 100, available: 100 });
  });
});

describe('isSameOperation', () => {
  const stored = { accountFromId: 101, accountToId: 201, amountCents: 5000 };

  it('matches identical operation fields', () => {
    expect(
      isSameOperation(stored, {
        accountFromId: 101,
        accountToId: 201,
        amountCents: 5000,
      }),
    ).toBe(true);
  });

  it('rejects a different amount or accounts', () => {
    expect(
      isSameOperation(stored, {
        accountFromId: 101,
        accountToId: 201,
        amountCents: 5001,
      }),
    ).toBe(false);
    expect(
      isSameOperation(stored, {
        accountFromId: 201,
        accountToId: 201,
        amountCents: 5000,
      }),
    ).toBe(false);
  });

  it('compares amounts stored as bigint', () => {
    expect(
      isSameOperation(
        { accountFromId: null, accountToId: 101, amountCents: 10050n },
        { accountFromId: null, accountToId: 101, amountCents: 10050 },
      ),
    ).toBe(true);
  });
});

describe('primaryCurrency', () => {
  it('takes the first account currency', () => {
    expect(primaryCurrency([{ currency: 'USD' }, { currency: 'EUR' }])).toBe(
      'USD',
    );
  });

  it('returns null for a user without accounts', () => {
    expect(primaryCurrency([])).toBeNull();
  });
});

describe('row mapping', () => {
  it('maps a transaction row to a GraphQL view', () => {
    const createdAt = new Date('2026-01-02T10:00:00.000Z');
    expect(
      toTransactionView({
        id: 2,
        accountFromId: null,
        accountToId: 101,
        amount: '10',
        status: 'COMPLETED',
        createdAt,
      }),
    ).toEqual({ id: 2, amount: 0.1, status: 'COMPLETED', createdAt });
  });

  it('maps a monthly stats row to unit values', () => {
    expect(
      toMonthlyStatsView({
        month: '2026-01',
        income: '255040',
        expense: '26566',
        count: 7,
      }),
    ).toEqual({ month: '2026-01', income: 2550.4, expense: 265.66, count: 7 });
  });

  it('coerces numeric strings', () => {
    expect(toNumber('827614')).toBe(827614);
  });
});

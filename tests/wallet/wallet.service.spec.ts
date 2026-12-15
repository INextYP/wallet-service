import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

jest.unstable_mockModule('../../src/wallet/wallet.repository.js', () => ({
  WalletRepository: class WalletRepository {},
}));

const { WalletService } = await import('../../src/wallet/wallet.service.js');

interface FakeAccount {
  id: number;
  currency: string;
}

interface FakeRow {
  id: number;
  accountFromId: number | null;
  accountToId: number | null;
  amount: bigint;
  status: string;
  idempotencyKey: string | null;
}

class FakeRepository {
  accounts: FakeAccount[] = [];
  rows: FakeRow[] = [];
  private nextId = 1;

  transaction<T>(work: (db: unknown) => Promise<T>): Promise<T> {
    return work({});
  }

  findUser(name: string) {
    if (name !== 'Alice') {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      id: 1,
      name,
      accounts: this.accounts.map((account) => ({
        id: account.id,
        currency: account.currency,
      })),
    });
  }

  lockAccounts(_db: unknown, ids: number[]): Promise<FakeAccount[]> {
    return Promise.resolve(
      this.accounts.filter((account) => ids.includes(account.id)),
    );
  }

  findByIdempotencyKey(_db: unknown, key: string) {
    const row = this.rows.find((item) => item.idempotencyKey === key);
    if (!row) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      id: row.id,
      accountFromId: row.accountFromId,
      accountToId: row.accountToId,
      amount: row.amount,
      status: row.status,
    });
  }

  accountSummaries(ids: number[]) {
    return Promise.resolve(
      ids.map((accountId) => {
        let balance = 0n;
        let hold = 0n;
        for (const row of this.rows) {
          if (row.status === 'COMPLETED') {
            if (row.accountToId === accountId) {
              balance += row.amount;
            }
            if (row.accountFromId === accountId) {
              balance -= row.amount;
            }
          } else if (row.status === 'HELD' && row.accountFromId === accountId) {
            hold += row.amount;
          }
        }
        return {
          accountId,
          balanceCents: Number(balance),
          openHoldCents: Number(hold),
        };
      }),
    );
  }

  createTransaction(
    _db: unknown,
    data: {
      accountFromId: number | null;
      accountToId: number | null;
      amount: number;
      status: string;
      idempotencyKey: string;
    },
  ): Promise<number> {
    const id = this.nextId++;
    this.rows.push({
      id,
      accountFromId: data.accountFromId,
      accountToId: data.accountToId,
      amount: BigInt(data.amount),
      status: data.status,
      idempotencyKey: data.idempotencyKey,
    });
    return Promise.resolve(id);
  }
}

function makeService(repo: FakeRepository) {
  return new WalletService(
    repo as unknown as ConstructorParameters<typeof WalletService>[0],
  );
}

function seedRow(
  repo: FakeRepository,
  row: Omit<FakeRow, 'id' | 'idempotencyKey'>,
): void {
  repo.rows.push({ ...row, id: repo.rows.length + 1, idempotencyKey: null });
}

describe('WalletService', () => {
  let repo: FakeRepository;
  let service: ReturnType<typeof makeService>;

  beforeEach(() => {
    repo = new FakeRepository();
    repo.accounts.push(
      { id: 101, currency: 'USD' },
      { id: 102, currency: 'GBP' },
      { id: 201, currency: 'USD' },
    );
    service = makeService(repo);
  });

  describe('topUp', () => {
    it('credits the account and stores the amount in cents', async () => {
      const view = await service.topUp(102, 100.5, 'topup-1');

      expect(view).toEqual({
        id: 102,
        currency: 'GBP',
        balance: 100.5,
        available: 100.5,
      });
      expect(repo.rows).toHaveLength(1);
      expect(repo.rows[0]).toMatchObject({
        accountFromId: null,
        accountToId: 102,
        amount: 10050n,
        status: 'COMPLETED',
        idempotencyKey: 'topup-1',
      });
    });

    it('returns the original result when the key is replayed', async () => {
      const first = await service.topUp(102, 100.5, 'topup-1');
      const second = await service.topUp(102, 100.5, 'topup-1');

      expect(second).toEqual(first);
      expect(repo.rows).toHaveLength(1);
    });

    it('rejects an unknown account', async () => {
      await expect(service.topUp(999, 10, 'topup-x')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it.each([0, -5, 10.005, Number.NaN])(
      'rejects invalid amount %p',
      async (amount) => {
        await expect(
          service.topUp(101, amount, 'topup-bad'),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(repo.rows).toHaveLength(0);
      },
    );

    it('rejects an empty idempotency key', async () => {
      await expect(service.topUp(101, 10, '   ')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('withdraw', () => {
    beforeEach(() => {
      seedRow(repo, {
        accountFromId: null,
        accountToId: 101,
        amount: 10000n,
        status: 'COMPLETED',
      });
      seedRow(repo, {
        accountFromId: 101,
        accountToId: null,
        amount: 3000n,
        status: 'HELD',
      });
    });

    it('checks available funds after subtracting open holds', async () => {
      await expect(service.withdraw(101, 70.01, 'w1')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(repo.rows).toHaveLength(2);
    });

    it('debits an account when available covers the amount', async () => {
      const view = await service.withdraw(101, 70, 'w2');

      expect(view.balance).toBe(30);
      expect(view.available).toBe(0);
      expect(repo.rows).toHaveLength(3);
      expect(repo.rows[2]).toMatchObject({
        accountFromId: 101,
        accountToId: null,
        amount: 7000n,
        status: 'COMPLETED',
        idempotencyKey: 'w2',
      });
    });

    it('does not debit twice on an idempotent retry', async () => {
      const first = await service.withdraw(101, 25, 'w3');
      const second = await service.withdraw(101, 25, 'w3');

      expect(second).toEqual(first);
      expect(repo.rows).toHaveLength(3);
    });

    it('rejects reusing a key with different parameters', async () => {
      await service.withdraw(101, 25, 'w4');

      await expect(service.withdraw(101, 26, 'w4')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(repo.rows).toHaveLength(3);
    });
  });

  describe('transfer', () => {
    beforeEach(() => {
      seedRow(repo, {
        accountFromId: null,
        accountToId: 101,
        amount: 10000n,
        status: 'COMPLETED',
      });
    });

    it('moves funds between accounts in the same currency', async () => {
      const view = await service.transfer(101, 201, 40, 'tr-1');

      expect(view.balance).toBe(60);
      expect(view.available).toBe(60);
      expect(repo.rows).toHaveLength(2);
      expect(repo.rows[1]).toMatchObject({
        accountFromId: 101,
        accountToId: 201,
        amount: 4000n,
        status: 'COMPLETED',
      });
      const destination = await repo.accountSummaries([201]);
      expect(destination[0].balanceCents).toBe(4000);
    });

    it('rejects a transfer between different currencies', async () => {
      await expect(service.transfer(101, 102, 10, 'tr-2')).rejects.toThrow(
        /Currency mismatch/,
      );
      expect(repo.rows).toHaveLength(1);
    });

    it('rejects a transfer to the same account', async () => {
      await expect(
        service.transfer(101, 101, 10, 'tr-3'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a transfer that overdraws the account', async () => {
      await expect(
        service.transfer(101, 201, 100.01, 'tr-4'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.rows).toHaveLength(1);
    });

    it('rejects an unknown destination account', async () => {
      await expect(
        service.transfer(101, 999, 1, 'tr-5'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('is idempotent on retry', async () => {
      const first = await service.transfer(101, 201, 10, 'tr-6');
      const second = await service.transfer(101, 201, 10, 'tr-6');

      expect(second).toEqual(first);
      expect(repo.rows).toHaveLength(2);
    });

    it('rejects a key reused for a different destination', async () => {
      await service.transfer(101, 201, 10, 'tr-7');

      await expect(
        service.transfer(101, 201, 11, 'tr-7'),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('read path', () => {
    it('returns null for an unknown user', async () => {
      expect(await service.getUser('Nobody')).toBeNull();
    });

    it('returns accounts with balance and available attached', async () => {
      seedRow(repo, {
        accountFromId: null,
        accountToId: 101,
        amount: 12500n,
        status: 'COMPLETED',
      });

      const user = await service.getUser('Alice');

      expect(user?.name).toBe('Alice');
      expect(user?.accounts).toContainEqual({
        id: 101,
        currency: 'USD',
        balance: 125,
        available: 125,
      });
      expect(user?.accounts).toContainEqual({
        id: 102,
        currency: 'GBP',
        balance: 0,
        available: 0,
      });
    });
  });
});

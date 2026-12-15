import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  InvalidAmountError,
  amountToCents,
  isSameOperation,
  primaryCurrency,
  toAccountMoney,
  toAvailableCents,
  toMonthlyStatsView,
  type AccountSummaryRow,
  type ExpectedOperation,
  type MonthlyStatsView,
  type TransactionRow,
} from './wallet.logic.js';
import {
  WalletRepository,
  type Db,
  type IdempotencyRecord,
  type LockedAccount,
} from './wallet.repository.js';

export interface AccountView {
  id: number;
  currency: string;
  balance: number;
  available: number;
}

export interface UserView {
  id: number;
  name: string;
  accounts: AccountView[];
}

@Injectable()
export class WalletService {
  constructor(private readonly repo: WalletRepository) {}

  async getUser(name: string): Promise<UserView | null> {
    const user = await this.repo.findUser(name);
    if (!user) {
      return null;
    }
    const summaries = await this.repo.accountSummaries(
      user.accounts.map((account) => account.id),
    );
    const byAccountId = new Map<number, AccountSummaryRow>(
      summaries.map((summary) => [summary.accountId, summary]),
    );
    return {
      id: user.id,
      name: user.name,
      accounts: user.accounts.map((account) => {
        const summary = byAccountId.get(account.id);
        const money = summary
          ? toAccountMoney(summary)
          : { balance: 0, available: 0 };
        return {
          id: account.id,
          currency: account.currency,
          ...money,
        };
      }),
    };
  }

  async accountTransactionsForLoader(
    accountIds: number[],
  ): Promise<TransactionRow[]> {
    return this.repo.transactionsForAccounts(accountIds);
  }

  async monthlyStatsForUser(
    user: Pick<UserView, 'id' | 'accounts'>,
  ): Promise<MonthlyStatsView[]> {
    const currency = primaryCurrency(user.accounts);
    if (!currency) {
      return [];
    }
    const rows = await this.repo.monthlyStats(user.id, currency);
    return rows.map(toMonthlyStatsView);
  }

  async topUp(
    accountId: number,
    amount: number,
    idempotencyKey: string,
  ): Promise<AccountView> {
    const cents = this.parseCents(amount);
    const key = this.requireKey(idempotencyKey);
    const expected: ExpectedOperation = {
      accountFromId: null,
      accountToId: accountId,
      amountCents: cents,
    };
    return this.runMutation(key, expected, async (db) => {
      const account = await this.lockAccount(db, accountId);
      const existing = await this.repo.findByIdempotencyKey(db, key);
      if (existing) {
        this.assertSameOperation(existing, expected);
        return this.loadAccountView(db, account);
      }
      await this.repo.createTransaction(db, {
        accountFromId: null,
        accountToId: accountId,
        amount: cents,
        status: 'COMPLETED',
        idempotencyKey: key,
      });
      return this.loadAccountView(db, account);
    });
  }

  async withdraw(
    accountId: number,
    amount: number,
    idempotencyKey: string,
  ): Promise<AccountView> {
    const cents = this.parseCents(amount);
    const key = this.requireKey(idempotencyKey);
    const expected: ExpectedOperation = {
      accountFromId: accountId,
      accountToId: null,
      amountCents: cents,
    };
    return this.runMutation(key, expected, async (db) => {
      const account = await this.lockAccount(db, accountId);
      const existing = await this.repo.findByIdempotencyKey(db, key);
      if (existing) {
        this.assertSameOperation(existing, expected);
        return this.loadAccountView(db, account);
      }
      const summary = await this.summaryFor(db, accountId);
      if (toAvailableCents(summary) < cents) {
        throw new BadRequestException('Insufficient funds');
      }
      await this.repo.createTransaction(db, {
        accountFromId: accountId,
        accountToId: null,
        amount: cents,
        status: 'COMPLETED',
        idempotencyKey: key,
      });
      return this.loadAccountView(db, account);
    });
  }

  async transfer(
    fromAccountId: number,
    toAccountId: number,
    amount: number,
    idempotencyKey: string,
  ): Promise<AccountView> {
    if (fromAccountId === toAccountId) {
      throw new BadRequestException('Cannot transfer to the same account');
    }
    const cents = this.parseCents(amount);
    const key = this.requireKey(idempotencyKey);
    const expected: ExpectedOperation = {
      accountFromId: fromAccountId,
      accountToId: toAccountId,
      amountCents: cents,
    };
    return this.runMutation(key, expected, async (db) => {
      // Lock in ascending id order so opposite-direction transfers cannot
      // deadlock each other.
      const locked = await this.repo.lockAccounts(db, [
        fromAccountId,
        toAccountId,
      ]);
      const from = locked.find((account) => account.id === fromAccountId);
      const to = locked.find((account) => account.id === toAccountId);
      if (!from) {
        throw new NotFoundException(`Account ${fromAccountId} not found`);
      }
      if (!to) {
        throw new NotFoundException(`Account ${toAccountId} not found`);
      }
      const existing = await this.repo.findByIdempotencyKey(db, key);
      if (existing) {
        this.assertSameOperation(existing, expected);
        return this.loadAccountView(db, from);
      }
      if (from.currency !== to.currency) {
        throw new BadRequestException(
          `Currency mismatch: ${from.currency} to ${to.currency}`,
        );
      }
      const summary = await this.summaryFor(db, fromAccountId);
      if (toAvailableCents(summary) < cents) {
        throw new BadRequestException('Insufficient funds');
      }
      await this.repo.createTransaction(db, {
        accountFromId: fromAccountId,
        accountToId: toAccountId,
        amount: cents,
        status: 'COMPLETED',
        idempotencyKey: key,
      });
      return this.loadAccountView(db, from);
    });
  }

  private runMutation(
    key: string,
    expected: ExpectedOperation,
    work: (db: Db) => Promise<AccountView>,
  ): Promise<AccountView> {
    return this.repo.transaction(work).catch((error: unknown) => {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          `Idempotency key "${key}" is already in use`,
        );
      }
      throw error;
    });
  }

  private parseCents(amount: number): number {
    try {
      return amountToCents(amount);
    } catch (error) {
      if (error instanceof InvalidAmountError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  private requireKey(idempotencyKey: string): string {
    const key = idempotencyKey.trim();
    if (key.length === 0) {
      throw new BadRequestException('idempotencyKey must not be empty');
    }
    return key;
  }

  private async lockAccount(db: Db, accountId: number): Promise<LockedAccount> {
    const locked = await this.repo.lockAccounts(db, [accountId]);
    const account = locked.find((row) => row.id === accountId);
    if (!account) {
      throw new NotFoundException(`Account ${accountId} not found`);
    }
    return account;
  }

  private async summaryFor(
    db: Db,
    accountId: number,
  ): Promise<AccountSummaryRow> {
    const summaries = await this.repo.accountSummaries([accountId], db);
    const summary = summaries[0];
    if (!summary) {
      throw new NotFoundException(`Account ${accountId} not found`);
    }
    return summary;
  }

  private async loadAccountView(
    db: Db,
    account: LockedAccount,
  ): Promise<AccountView> {
    const summaries = await this.repo.accountSummaries([account.id], db);
    const summary = summaries[0];
    const money = summary
      ? toAccountMoney(summary)
      : { balance: 0, available: 0 };
    return {
      id: account.id,
      currency: account.currency,
      ...money,
    };
  }

  private assertSameOperation(
    existing: IdempotencyRecord,
    expected: ExpectedOperation,
  ): void {
    const stored = {
      accountFromId: existing.accountFromId,
      accountToId: existing.accountToId,
      amountCents: existing.amount,
    };
    if (!isSameOperation(stored, expected)) {
      throw new ConflictException(
        'Idempotency key was already used for a different operation',
      );
    }
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

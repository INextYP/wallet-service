import { Injectable } from '@nestjs/common';
import { Prisma, TransactionStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type AccountSummaryRow, type StatsRow } from './wallet.logic.js';

export type Db = Prisma.TransactionClient;

export interface UserWithAccounts {
  id: number;
  name: string;
  accounts: { id: number; currency: string }[];
}

export interface LockedAccount {
  id: number;
  currency: string;
}

export interface TransactionEntity {
  id: number;
  accountFromId: number | null;
  accountToId: number | null;
  amount: bigint;
  status: string;
  createdAt: Date;
}

export interface IdempotencyRecord {
  id: number;
  accountFromId: number | null;
  accountToId: number | null;
  amount: bigint;
  status: string;
}

interface AccountSummarySqlRow {
  accountId: number;
  balanceCents: unknown;
  openHoldCents: unknown;
}

interface TransactionSqlRow {
  id: number;
  accountFromId: number | null;
  accountToId: number | null;
  amount: bigint | string;
  status: string;
  createdAt: Date;
}

@Injectable()
export class WalletRepository {
  constructor(private readonly prisma: PrismaService) {}

  private get db(): Db {
    return this.prisma;
  }

  transaction<R>(fn: (db: Db) => Promise<R>): Promise<R> {
    return this.prisma.$transaction(fn);
  }

  async findUser(name: string): Promise<UserWithAccounts | null> {
    const user = await this.prisma.user.findFirst({
      where: { name },
      select: {
        id: true,
        name: true,
        accounts: {
          orderBy: { id: 'asc' },
          select: { id: true, currency: true },
        },
      },
    });
    if (!user) {
      return null;
    }
    return {
      id: user.id,
      name: user.name,
      accounts: user.accounts,
    };
  }

  async accountSummaries(
    accountIds: number[],
    db: Db = this.db,
  ): Promise<AccountSummaryRow[]> {
    if (accountIds.length === 0) {
      return [];
    }
    const rows = await db.$queryRaw<AccountSummarySqlRow[]>`
      SELECT
        a.id AS "accountId",
        COALESCE((
          SELECT SUM(CASE WHEN t.account_to = a.id THEN t.amount ELSE -t.amount END)
          FROM transactions t
          WHERE t.status = 'COMPLETED' AND (t.account_to = a.id OR t.account_from = a.id)
        ), 0)::bigint AS "balanceCents",
        COALESCE((
          SELECT SUM(t.amount)
          FROM transactions t
          WHERE t.status = 'HELD' AND t.account_from = a.id
            AND NOT EXISTS (SELECT 1 FROM transactions c WHERE c.parent_id = t.id)
        ), 0)::bigint AS "openHoldCents"
      FROM accounts a
      WHERE a.id IN (${Prisma.join(accountIds)})
    `;
    return rows.map((row) => ({
      accountId: row.accountId,
      balanceCents: Number(row.balanceCents),
      openHoldCents: Number(row.openHoldCents),
    }));
  }

  async transactionsForAccounts(
    accountIds: number[],
    db: Db = this.db,
  ): Promise<TransactionEntity[]> {
    if (accountIds.length === 0) {
      return [];
    }
    const rows = await db.$queryRaw<TransactionSqlRow[]>`
      SELECT
        id,
        account_from AS "accountFromId",
        account_to AS "accountToId",
        amount,
        status,
        created_at AS "createdAt"
      FROM transactions
      WHERE account_from IN (${Prisma.join(accountIds)})
         OR account_to IN (${Prisma.join(accountIds)})
      ORDER BY created_at DESC, id DESC
    `;
    return rows.map((row) => ({
      id: row.id,
      accountFromId: row.accountFromId,
      accountToId: row.accountToId,
      amount: BigInt(row.amount),
      status: row.status,
      createdAt: row.createdAt,
    }));
  }

  async monthlyStats(userId: number, currency: string): Promise<StatsRow[]> {
    const rows = await this.prisma.$queryRaw<
      {
        month: string;
        income: unknown;
        expense: unknown;
        count: unknown;
      }[]
    >`
      WITH accts AS (
        SELECT id FROM accounts WHERE user_id = ${userId} AND currency = ${currency}
      )
      SELECT
        to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS "month",
        COALESCE(SUM(CASE WHEN t.account_to IN (SELECT id FROM accts) THEN t.amount ELSE 0 END), 0)::bigint AS "income",
        COALESCE(SUM(CASE WHEN t.account_from IN (SELECT id FROM accts) THEN t.amount ELSE 0 END), 0)::bigint AS "expense",
        COUNT(*)::int AS "count"
      FROM transactions t
      WHERE t.status = 'COMPLETED'
        AND (t.account_from IN (SELECT id FROM accts) OR t.account_to IN (SELECT id FROM accts))
        AND NOT EXISTS (
          SELECT 1 FROM accounts af, accounts at
          WHERE af.id = t.account_from AND at.id = t.account_to AND af.user_id = at.user_id
        )
      GROUP BY 1
      ORDER BY 1
    `;
    return rows.map((row) => ({
      month: row.month,
      income: Number(row.income),
      expense: Number(row.expense),
      count: Number(row.count),
    }));
  }

  async lockAccounts(db: Db, accountIds: number[]): Promise<LockedAccount[]> {
    const rows = await db.$queryRaw<{ id: number; currency: string }[]>`
      SELECT id, currency::text AS "currency"
      FROM accounts
      WHERE id IN (${Prisma.join(accountIds)})
      ORDER BY id
      FOR UPDATE
    `;
    return rows.map((row) => ({ id: row.id, currency: row.currency }));
  }

  async findByIdempotencyKey(
    db: Db,
    key: string,
  ): Promise<IdempotencyRecord | null> {
    const row = await db.$queryRaw<
      {
        id: number;
        accountFromId: number | null;
        accountToId: number | null;
        amount: unknown;
        status: string;
      }[]
    >`
      SELECT
        id,
        account_from AS "accountFromId",
        account_to AS "accountToId",
        amount,
        status::text AS "status"
      FROM transactions
      WHERE idempotency_key = ${key}
      LIMIT 1
    `;
    if (row.length === 0) {
      return null;
    }
    return {
      id: row[0].id,
      accountFromId: row[0].accountFromId,
      accountToId: row[0].accountToId,
      amount: BigInt(row[0].amount as bigint | string),
      status: row[0].status,
    };
  }

  async createTransaction(
    db: Db,
    data: {
      accountFromId: number | null;
      accountToId: number | null;
      amount: number;
      status: string;
      idempotencyKey: string;
    },
  ): Promise<number> {
    const created = await db.transaction.create({
      data: {
        accountFromId: data.accountFromId,
        accountToId: data.accountToId,
        amount: BigInt(data.amount),
        status: data.status as TransactionStatus,
        idempotencyKey: data.idempotencyKey,
        createdAt: new Date(),
      },
      select: { id: true },
    });
    return created.id;
  }
}

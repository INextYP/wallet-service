import { Injectable } from '@nestjs/common';
import {
  primaryCurrency,
  toAccountMoney,
  toMonthlyStatsView,
  type AccountSummaryRow,
  type MonthlyStatsView,
  type TransactionRow,
} from './wallet.logic.js';
import { WalletRepository } from './wallet.repository.js';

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
}

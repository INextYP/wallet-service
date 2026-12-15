import DataLoader from 'dataloader';
import { TransactionStatus, type Transaction } from './wallet.models.js';
import { toTransactionView } from './wallet.logic.js';
import type { WalletService } from './wallet.service.js';

export interface WalletLoaders {
  transactionsByAccount: DataLoader<number, Transaction[]>;
}

export interface GraphqlContext {
  loaders: WalletLoaders;
}

export function createWalletLoaders(wallet: WalletService): WalletLoaders {
  return {
    transactionsByAccount: new DataLoader<number, Transaction[]>(
      async (accountIds) => {
        const rows = await wallet.accountTransactionsForLoader(
          Array.from(new Set(accountIds)),
        );
        const byAccount = new Map<number, Transaction[]>(
          [...new Set(accountIds)].map((id) => [id, []]),
        );
        for (const row of rows) {
          const view = toTransactionView(row);
          const tx: Transaction = {
            id: view.id,
            amount: view.amount,
            status: view.status as TransactionStatus,
            createdAt: view.createdAt,
          };
          for (const accountId of accountIds) {
            if (
              row.accountFromId === accountId ||
              row.accountToId === accountId
            ) {
              byAccount.get(accountId)?.push(tx);
            }
          }
        }
        return accountIds.map((id) => byAccount.get(id) ?? []);
      },
      { name: 'transactionsByAccount' },
    ),
  };
}

import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { Account, Transaction } from './wallet.models.js';
import type { AccountView } from './wallet.service.js';
import type { GraphqlContext } from './wallet.loaders.js';

@Resolver(() => Account)
export class AccountResolver {
  @ResolveField(() => [Transaction], {
    description: 'Daily ledger entries for the account, newest first.',
  })
  transactions(
    @Parent() account: AccountView,
    @Context() ctx: GraphqlContext,
  ): Promise<Transaction[]> {
    return ctx.loaders.transactionsByAccount.load(account.id);
  }
}

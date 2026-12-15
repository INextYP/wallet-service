import { Args, Float, Int, Mutation, Resolver } from '@nestjs/graphql';
import { Account } from './wallet.models.js';
import { WalletService, type AccountView } from './wallet.service.js';

@Resolver()
export class WalletResolver {
  constructor(private readonly wallet: WalletService) {}

  @Mutation(() => Account, { description: 'Credits an account.' })
  topUp(
    @Args('accountId', { type: () => Int }) accountId: number,
    @Args('amount', { type: () => Float }) amount: number,
    @Args('idempotencyKey') idempotencyKey: string,
  ): Promise<AccountView> {
    return this.wallet.topUp(accountId, amount, idempotencyKey);
  }

  @Mutation(() => Account, { description: 'Debits an account.' })
  withdraw(
    @Args('accountId', { type: () => Int }) accountId: number,
    @Args('amount', { type: () => Float }) amount: number,
    @Args('idempotencyKey') idempotencyKey: string,
  ): Promise<AccountView> {
    return this.wallet.withdraw(accountId, amount, idempotencyKey);
  }

  @Mutation(() => Account, {
    description: 'Moves funds between two accounts in the same currency.',
  })
  transfer(
    @Args('fromAccountId', { type: () => Int }) fromAccountId: number,
    @Args('toAccountId', { type: () => Int }) toAccountId: number,
    @Args('amount', { type: () => Float }) amount: number,
    @Args('idempotencyKey') idempotencyKey: string,
  ): Promise<AccountView> {
    return this.wallet.transfer(
      fromAccountId,
      toAccountId,
      amount,
      idempotencyKey,
    );
  }
}

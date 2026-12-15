import { Args, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { MonthlyStats, User } from './wallet.models.js';
import { type MonthlyStatsView } from './wallet.logic.js';
import { WalletService, type UserView } from './wallet.service.js';

@Resolver(() => User)
export class UserResolver {
  constructor(private readonly wallet: WalletService) {}

  @Query(() => User, { nullable: true })
  user(@Args('name') name: string): Promise<UserView | null> {
    return this.wallet.getUser(name);
  }

  @ResolveField(() => [MonthlyStats])
  monthlyStats(@Parent() user: UserView): Promise<MonthlyStatsView[]> {
    return this.wallet.monthlyStatsForUser(user);
  }
}

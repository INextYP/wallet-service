import { Module } from '@nestjs/common';
import { AccountResolver } from './account.resolver.js';
import { UserResolver } from './user.resolver.js';
import { WalletRepository } from './wallet.repository.js';
import { WalletService } from './wallet.service.js';

@Module({
  providers: [WalletRepository, WalletService, UserResolver, AccountResolver],
  exports: [WalletService],
})
export class WalletModule {}

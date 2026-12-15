import { Module } from '@nestjs/common';
import { AccountResolver } from './account.resolver.js';
import { UserResolver } from './user.resolver.js';
import { WalletRepository } from './wallet.repository.js';
import { WalletResolver } from './wallet.resolver.js';
import { WalletService } from './wallet.service.js';

@Module({
  providers: [
    WalletRepository,
    WalletService,
    UserResolver,
    AccountResolver,
    WalletResolver,
  ],
  exports: [WalletService],
})
export class WalletModule {}

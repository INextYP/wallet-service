import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { AppResolver } from './app.resolver.js';
import { HealthController } from './health.controller.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { WalletModule } from './wallet/wallet.module.js';
import { WalletService } from './wallet/wallet.service.js';
import {
  createWalletLoaders,
  type GraphqlContext,
} from './wallet/wallet.loaders.js';

@Module({
  imports: [
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      imports: [WalletModule],
      inject: [WalletService],
      useFactory: (wallet: WalletService) => ({
        autoSchemaFile: true,
        playground: false,
        plugins: [ApolloServerPluginLandingPageLocalDefault()],
        // A fresh set of loaders per request keeps DataLoader caches scoped
        // to a single GraphQL operation instead of leaking across queries.
        context: (): GraphqlContext => ({
          loaders: createWalletLoaders(wallet),
        }),
      }),
    }),
    PrismaModule,
    WalletModule,
  ],
  controllers: [HealthController],
  providers: [AppResolver],
})
export class AppModule {}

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

const HTTP_STATUS_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
};

function errorCodeFor(originalError: unknown): string {
  if (
    typeof originalError === 'object' &&
    originalError !== null &&
    'statusCode' in originalError
  ) {
    const statusCode = (originalError as { statusCode?: number }).statusCode;
    if (typeof statusCode === 'number' && statusCode in HTTP_STATUS_CODES) {
      return HTTP_STATUS_CODES[statusCode];
    }
  }
  return 'INTERNAL_SERVER_ERROR';
}

@Module({
  imports: [
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      imports: [WalletModule],
      inject: [WalletService],
      useFactory: (wallet: WalletService) => ({
        autoSchemaFile: true,
        playground: false,
        includeStacktraceInErrorResponses: false,
        plugins: [ApolloServerPluginLandingPageLocalDefault()],
        // Translate Nest HTTP exceptions into explicit GraphQL error codes
        // instead of Apollo's generic INTERNAL_SERVER_ERROR.
        formatError: (formattedError, error) => {
          const original =
            typeof error === 'object' &&
            error !== null &&
            'originalError' in error
              ? (error as { originalError?: unknown }).originalError
              : undefined;
          const code = errorCodeFor(original);
          if (code === formattedError.extensions?.code) {
            return formattedError;
          }
          return {
            ...formattedError,
            extensions: { ...formattedError.extensions, code },
          };
        },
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

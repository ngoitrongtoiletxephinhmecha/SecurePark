import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient, UserRole } from '@prisma/client';

export interface RlsActorContext {
  userId: string;
  role: UserRole;
}

/**
 * Shared Prisma database client with NestJS lifecycle hooks and
 * PostgreSQL Row-Level Security (RLS) transaction context execution.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Executes a transaction under the restricted `securepark_app` (`NOBYPASSRLS`) PostgreSQL role
   * with transaction-local `app.current_user_id` and `app.current_user_role` settings.
   *
   * Both the role switch (`SET LOCAL ROLE`) and config variables (`is_local = true`) automatically
   * revert when the transaction commits or rolls back, keeping connection pooling 100% safe.
   */
  async runWithRlsContext<T>(
    actor: RlsActorContext,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_user_id', ${actor.userId}, true)`;
      await tx.$executeRaw`SELECT set_config('app.current_user_role', ${actor.role}, true)`;
      await tx.$executeRawUnsafe('SET LOCAL ROLE securepark_app');
      return operation(tx);
    });
  }
}

import { UserRole } from '@prisma/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SecurityService } from '../security/security.service';
import { PrismaService } from './prisma.service';

describe('PostgreSQL Row-Level Security (Mục 6)', () => {
  it('sets transaction-local app.current_user_id, app.current_user_role, and SET LOCAL ROLE securepark_app before executing callback', async () => {
    const executedStatements: string[] = [];

    const txMock = {
      $executeRaw: jest.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        executedStatements.push(`${strings.join('?')}|${values.join(',')}`);
        return 1;
      }),
      $executeRawUnsafe: jest.fn(async (sql: string) => {
        executedStatements.push(sql);
        return 0;
      }),
    };

    const service = Object.create(PrismaService.prototype) as PrismaService;
    (service as unknown as { $transaction: jest.Mock }).$transaction = jest.fn(
      async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock),
    );

    const result = await service.runWithRlsContext(
      { userId: '11111111-1111-1111-1111-111111111111', role: UserRole.CUSTOMER },
      async () => {
        executedStatements.push('CALLBACK_EXECUTED');
        return 'scoped-data';
      },
    );

    expect(result).toBe('scoped-data');
    expect(executedStatements).toHaveLength(4);
    expect(executedStatements[0]).toContain("set_config('app.current_user_id'");
    expect(executedStatements[0]).toContain('11111111-1111-1111-1111-111111111111');
    expect(executedStatements[1]).toContain("set_config('app.current_user_role'");
    expect(executedStatements[1]).toContain('CUSTOMER');
    expect(executedStatements[2]).toBe('SET LOCAL ROLE securepark_app');
    expect(executedStatements[3]).toBe('CALLBACK_EXECUTED');
  });

  it('reports active=true in SecurityService.getRlsStatus only when securepark_app is NOBYPASSRLS and all 3 tables enable RLS', async () => {
    const prismaMock = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([
          { rolname: 'securepark_app', rolsuper: false, rolbypassrls: false },
        ])
        .mockResolvedValueOnce([
          { relname: 'login_sessions', rls_enabled: true, rls_forced: false },
          { relname: 'parking_sessions', rls_enabled: true, rls_forced: false },
          { relname: 'vehicles', rls_enabled: true, rls_forced: false },
        ])
        .mockResolvedValueOnce([
          {
            tablename: 'vehicles',
            policyname: 'vehicles_select_policy',
            cmd: 'SELECT',
            roles: ['securepark_app'],
          },
        ]),
    };

    const securityService = new SecurityService(
      prismaMock as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const status = await securityService.getRlsStatus();

    expect(status.active).toBe(true);
    expect(status.appRole).toEqual({
      name: 'securepark_app',
      isSuperuser: false,
      canBypassRls: false,
    });
    expect(status.tables).toHaveLength(3);
    expect(status.policies).toHaveLength(1);
  });

  it('migration SQL enforces NOBYPASSRLS, fail-closed NULLIF UUID cast, and RLS on all 3 tables', () => {
    const sqlPath = resolve(
      __dirname,
      '../../prisma/migrations/20261215120000_postgres_row_level_security/migration.sql',
    );
    const sql = readFileSync(sqlPath, 'utf8');

    expect(sql).toContain('CREATE ROLE securepark_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS');
    expect(sql).toContain('ALTER TABLE "vehicles" ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('ALTER TABLE "parking_sessions" ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('ALTER TABLE "login_sessions" ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain("NULLIF(current_setting('app.current_user_id', true), '')::uuid");
  });
});

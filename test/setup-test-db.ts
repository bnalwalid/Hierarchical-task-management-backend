import { execSync } from 'child_process';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import { buildDatabaseUrl } from '../src/config/database-url';

export const TEST_DB_NAME = process.env.TEST_POSTGRES_DB ?? 'dohainstitute_test';

const PG_DUPLICATE_DATABASE = '42P04';

// e2e tests run against a real Postgres, isolated in its own database so
// they never touch whatever the dev/seeded database has in it. Connects to
// Postgres's own always-present "postgres" maintenance database just to
// issue CREATE DATABASE, then runs real migrations against the test
// database - same schema-application path as production, no drift.
export async function ensureTestDatabase(): Promise<void> {
  const maintenanceUrl = buildDatabaseUrl({ ...process.env, POSTGRES_DB: 'postgres' });
  const maintenance = new PrismaClient({ datasources: { db: { url: maintenanceUrl } } });

  try {
    await maintenance.$executeRawUnsafe(`CREATE DATABASE "${TEST_DB_NAME}"`);
  } catch (err: any) {
    const isDuplicate =
      err?.meta?.code === PG_DUPLICATE_DATABASE || String(err?.message).includes('already exists');
    if (!isDuplicate) throw err;
  } finally {
    await maintenance.$disconnect();
  }

  const testUrl = buildDatabaseUrl({ ...process.env, POSTGRES_DB: TEST_DB_NAME });
  execSync('npx prisma migrate deploy', {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'inherit',
  });
}

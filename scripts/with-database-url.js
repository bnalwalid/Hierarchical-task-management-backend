#!/usr/bin/env node
// Prisma CLI commands (migrate/generate/studio) read DATABASE_URL as a
// literal env var at schema-parse time - unlike the app and the seeder,
// they can't take a code-computed override via the Prisma Client
// constructor. This composes the same connection string from the separate
// POSTGRES_* vars (see src/config/database-url.ts) and injects it just for
// the wrapped command, so nobody has to hand-assemble DATABASE_URL.
require('dotenv').config();

const path = require('path');

// When this script runs through `npm run`, npm puts node_modules/.bin on
// PATH for us. When it runs directly (e.g. the Docker CMD calls it via
// `sh -c`, not `npm run`), that never happens - so `prisma` alone would
// 404 with ENOENT. Prepending the local .bin here makes the wrapper work
// identically in both contexts.
const localBin = path.join(__dirname, '..', 'node_modules', '.bin');

function buildDatabaseUrl(env) {
  const {
    POSTGRES_USER = 'postgres',
    POSTGRES_PASSWORD = 'postgres',
    POSTGRES_HOST = 'localhost',
    POSTGRES_PORT = '5432',
    POSTGRES_DB = 'dohainstitute',
    POSTGRES_SCHEMA = 'public',
  } = env;

  const user = encodeURIComponent(POSTGRES_USER);
  const password = encodeURIComponent(POSTGRES_PASSWORD);

  return `postgresql://${user}:${password}@${POSTGRES_HOST}:${POSTGRES_PORT}/${POSTGRES_DB}?schema=${POSTGRES_SCHEMA}`;
}

const { spawnSync } = require('child_process');
const [cmd, ...args] = process.argv.slice(2);

if (!cmd) {
  console.error('Usage: node scripts/with-database-url.js <command> [args...]');
  process.exit(1);
}

const result = spawnSync(cmd, args, {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: {
    ...process.env,
    PATH: `${localBin}${path.delimiter}${process.env.PATH}`,
    DATABASE_URL: process.env.DATABASE_URL || buildDatabaseUrl(process.env),
  },
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(result.status ?? 0);

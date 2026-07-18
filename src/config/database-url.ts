// Postgres connection details live as separate env vars (POSTGRES_HOST,
// POSTGRES_PORT, ...) rather than one opaque DATABASE_URL - this composes
// them into the connection string Prisma actually wants. User/password are
// encoded since either can contain characters that aren't valid in a URL.
export function buildDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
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

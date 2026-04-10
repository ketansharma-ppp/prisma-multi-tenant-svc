import { env } from '../config/process-env.js';

export const DEFAULT_POSTGRES_SCHEMA = 'public';

export function withPostgresSchema(connectionString: string, schema: string = DEFAULT_POSTGRES_SCHEMA): string {
  const url = new URL(connectionString);
  url.searchParams.set('schema', schema);
  return url.toString();
}

export function buildPostgresUrl(databaseName: string, schema: string = DEFAULT_POSTGRES_SCHEMA): string {
  const user = encodeURIComponent(env.POSTGRES_USER);
  const password = encodeURIComponent(env.POSTGRES_PASSWORD);
  const baseUrl = `postgresql://${user}:${password}@${env.POSTGRES_HOST}:${env.POSTGRES_PORT}/${databaseName}`;

  return withPostgresSchema(baseUrl, schema);
}

export function buildMasterDatabaseUrl(schema: string = DEFAULT_POSTGRES_SCHEMA): string {
  return withPostgresSchema(env.PRISMA_DATABASE_URL, schema);
}

export function buildTenantDatabaseUrl(databaseName: string): string {
  return buildPostgresUrl(databaseName, DEFAULT_POSTGRES_SCHEMA);
}

export function buildSchemaDatasourceUrl(schemaName: string): string {
  return buildMasterDatabaseUrl(schemaName);
}

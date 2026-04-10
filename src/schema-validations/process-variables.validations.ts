import { type Static, Type } from '@sinclair/typebox';

export const ProcessEnvKeysSchema = Type.Object({
  NODE_ENV: Type.String({ minLength: 1 }),

  PRISMA_DATABASE_URL: Type.String({ minLength: 1 }),

  POSTGRES_USER: Type.String({ minLength: 1 }),
  POSTGRES_PASSWORD: Type.String({ minLength: 1 }),
  POSTGRES_HOST: Type.String({ minLength: 1 }),
  POSTGRES_PORT: Type.String({ minLength: 1 }),

  SENTRY_DSN: Type.String({ minLength: 10 }),
});

// Infer TypeScript type from schema
export type EnvSchema = Static<typeof ProcessEnvKeysSchema>;

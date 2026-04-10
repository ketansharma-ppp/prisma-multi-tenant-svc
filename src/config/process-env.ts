import { Value } from '@sinclair/typebox/value';
import dotenv from 'dotenv';

import { type EnvSchema, ProcessEnvKeysSchema } from '../schema-validations/process-variables.validations.js';

const envConfig = dotenv.config();
if (envConfig.parsed) {
  Object.assign(process.env, envConfig.parsed);
}

export const loadEnvConfig = (): Promise<void> => {
  return new Promise((resolve, reject) => {
    try {
      // Then validate against the schema
      const isValid = Value.Check(ProcessEnvKeysSchema, env);
      if (!isValid) {
        const errors = [...Value.Errors(ProcessEnvKeysSchema, env)];
        throw new Error(
          `❌ Environment variables validation failed:\n${errors.map((error) => `- ${error.path}: ${error.message}`).join('\n')}`,
        );
      }

      console.warn('✅ Environment variables loaded and validated successfully');
      resolve();
    } catch (error: unknown) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
};

export const env: EnvSchema = {
  NODE_ENV: process.env.NODE_ENV ?? 'development',

  PRISMA_DATABASE_URL: process.env.PRISMA_DATABASE_URL ?? '',

  POSTGRES_USER: process.env.POSTGRES_USER ?? '',
  POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD ?? '',
  POSTGRES_HOST: process.env.POSTGRES_HOST ?? 'localhost',
  POSTGRES_PORT: process.env.POSTGRES_PORT ?? '5432',

  // Sentry
  SENTRY_DSN: process.env.SENTRY_DSN ?? '',
};

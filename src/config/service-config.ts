// ❌ This file should never import any other file or package to avoid circular dependencies ❌

export const SERVICE_CONFIG = {
  name: 'prisma-multi-tenant-svc',
  port: 4201,
  isSentryDebug: false,
  logLevel: 'debug', // possible values: "fatal" | "error" | "warn" | "info" | "debug" | "trace"

  apiPrefix: '/_api',
  masterDbName: 'fly_master',
  dbNamePrefix: 'fly_',
} as const;

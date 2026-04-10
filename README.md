# prisma-multi-tenant-svc

Fastify + TypeScript + Prisma backend that demonstrates two PostgreSQL multi-tenant approaches in the same codebase:

- `db-tenant`: one database per tenant
- `schema-tenant`: one schema per tenant in the master database

The project includes:

- tenant provisioning APIs
- tenant seed APIs
- connection managers for both tenancy modes
- utility endpoints for metrics and bulk operations
- stress test scripts for both modes

## What This Project Does

The service keeps a master registry database and lets you test two tenancy models side by side.

### Database-per-tenant

- tenant metadata stored in `DbTenant`
- each tenant gets its own PostgreSQL database
- runtime clients are managed by `src/database/prisma-db.connection.ts`

### Schema-per-tenant

- tenant metadata stored in `SchemaTenant`
- each tenant gets its own PostgreSQL schema
- runtime clients are managed by `src/database/prisma-schema.connection.ts`

## Tech Stack

- Node.js `>=24`
- TypeScript
- Fastify
- Prisma ORM with `@prisma/adapter-pg`
- PostgreSQL
- Pino
- Sentry

## Important Paths

- routes: `src/api/routes`
- services: `src/api/services`
- db connection managers: `src/database`
- Prisma schema root: `prisma/schema`
- stress tests: `src/scripts`

## Route Prefixes

Base URL:

```text
http://localhost:4201/_api
```

Registered route groups:

- `/_api/db-tenant`
- `/_api/schema-tenant`
- `/_api/utility`

## Environment Variables

Required:

```env
NODE_ENV=development
PRISMA_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/fly_master
POSTGRES_USER=postgres
POSTGRES_PASSWORD=postgres
POSTGRES_HOST=localhost
POSTGRES_PORT=5432
SENTRY_DSN=https://examplePublicKey@example.ingest.sentry.io/123456
```

Notes:

- `PRISMA_DATABASE_URL` should point to the master database.
- `POSTGRES_*` is used to build per-tenant database URLs for the database-per-tenant flow.
- schema-tenant URLs are derived from `PRISMA_DATABASE_URL`.

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure `.env`

Make sure `PRISMA_DATABASE_URL` points to `fly_master` and the configured PostgreSQL user has permission to create databases.

### 3. Initialize Prisma and the master database

```bash
npm run prisma
```

This runs `prisma migrate dev` and is the simplest local setup path for this project. It will create the master database and apply migrations if your PostgreSQL user has the required privileges.

## Run The App

### Development

```bash
npm run start:dev
```

This script does:

- `prisma generate`
- `npm run lint:fix`
- `npm run format`
- `tsc --noEmit`
- `tsx watch src/index.ts`

### Production-style run

```bash
npm run start:prod
```

## API Summary

### Database tenant routes

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/_api/db-tenant` | List registered database tenants |
| `POST` | `/_api/db-tenant` | Create tenant database and register it in master |
| `POST` | `/_api/db-tenant/seed-tenant-data` | Seed sample item/contact data in a tenant database |

List DB tenants:

```bash
curl http://localhost:4201/_api/db-tenant
```

Create DB tenant:

```bash
curl -X POST http://localhost:4201/_api/db-tenant \
  -H "Content-Type: application/json" \
  -d '{
    "tenantBusinessName": "Business One",
    "tenantDbName": "bizone"
  }'
```

Seed DB tenant:

```bash
curl -X POST http://localhost:4201/_api/db-tenant/seed-tenant-data \
  -H "Content-Type: application/json" \
  -d '{
    "tenantId": "<db-tenant-id>",
    "businessId": "business-one"
  }'
```

### Schema tenant routes

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/_api/schema-tenant` | List registered schema tenants |
| `POST` | `/_api/schema-tenant` | Create tenant schema and register it in master |
| `POST` | `/_api/schema-tenant/seed-tenant-data` | Seed sample item/contact data in a tenant schema |

List schema tenants:

```bash
curl http://localhost:4201/_api/schema-tenant
```

Create schema tenant:

```bash
curl -X POST http://localhost:4201/_api/schema-tenant \
  -H "Content-Type: application/json" \
  -d '{
    "tenantBusinessName": "Schema Business One",
    "tenantSchemaName": "schema_bizone"
  }'
```

Seed schema tenant:

```bash
curl -X POST http://localhost:4201/_api/schema-tenant/seed-tenant-data \
  -H "Content-Type: application/json" \
  -d '{
    "tenantId": "<schema-tenant-id>",
    "businessId": "schema-business-one"
  }'
```

### Utility routes

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/_api/utility/health-check` | Basic app health + DB-manager metrics |
| `GET` | `/_api/utility/db-metrics` | Database-tenant manager metrics |
| `GET` | `/_api/utility/schema-db-metrics` | Schema-tenant manager metrics |
| `GET` | `/_api/utility/tenant-migrate` | Apply migrations to all active DB tenants |
| `GET` | `/_api/utility/schema-tenant-migrate` | Apply migrations to all active schema tenants |
| `GET` | `/_api/utility/modify-data-for-all-tenants` | Bulk update across DB tenants |
| `GET` | `/_api/utility/modify-data-for-all-schema-tenants` | Bulk update across schema tenants |

Examples:

```bash
curl http://localhost:4201/_api/utility/health-check
curl http://localhost:4201/_api/utility/db-metrics
curl http://localhost:4201/_api/utility/schema-db-metrics
```

## Developer Workflow

### Create and test database tenants

1. Start the app.
2. List existing DB tenants:

```bash
curl http://localhost:4201/_api/db-tenant
```

3. Create one or more DB tenants.
4. List DB tenants again and copy a `tenantId`.
5. Seed tenant data using `/_api/db-tenant/seed-tenant-data`.
6. Run the DB load test.

### Create and test schema tenants

1. List existing schema tenants:

```bash
curl http://localhost:4201/_api/schema-tenant
```

2. Create one or more schema tenants.
3. List schema tenants again and copy a `tenantId`.
4. Seed tenant data using `/_api/schema-tenant/seed-tenant-data`.
5. Run the schema load test.

## Stress Tests

Two scripts are available:

- `npm run load-test:tenants`
- `npm run load-test:schemas`

Default behavior:

- discovers active tenants from master
- runs mixed read/write operations
- samples connection-manager metrics
- prints latency and health summaries

Common options:

```bash
npm run load-test:tenants -- \
  --tenant-limit=20 \
  --concurrency=8 \
  --operations=500 \
  --metrics-poll-ms=1000
```

```bash
npm run load-test:schemas -- \
  --tenant-limit=20 \
  --concurrency=8 \
  --operations=500 \
  --metrics-poll-ms=1000
```

Supported flags:

- `--tenant-limit`
- `--concurrency`
- `--operations`
- `--metrics-poll-ms`
- `--disconnect-after-operation`
- `--tenant-prefix`

Useful summary fields:

- `operationSummary`
- `peakUtilizationPercent`
- `peakEstimatedPostgresConnections`
- `latestMetrics`
- `postDisconnectMetrics`
- `failureSamples`
- `healthFailures`

## NPM Scripts

| Script | Purpose |
|---|---|
| `npm run build` | Compile TypeScript |
| `npm run clean` | Remove `dist` |
| `npm run format` | Run Prettier |
| `npm run lint` | Run ESLint |
| `npm run lint:fix` | Run ESLint autofix |
| `npm run load-test:tenants` | Run DB-tenant stress test |
| `npm run load-test:schemas` | Run schema-tenant stress test |
| `npm run prisma` | Alias for `prisma migrate dev` |
| `npm run start:dev` | Dev startup flow |
| `npm run start:prod` | Build and run production-style |
| `npm test` | Run automated tests |

## Validation Before Commit

```bash
npm run lint
npm test
npm run build
```

## Current Internal Structure

### Routes

- `src/api/routes/db-tenant.route.ts`
- `src/api/routes/schema-tenant.route.ts`
- `src/api/routes/utility.route.ts`
- `src/api/routes/index.route.ts`

### Services

- `src/api/services/db-tenant.service.ts`
- `src/api/services/schema-tenant.service.ts`

### Connection managers

- `src/database/prisma-db.connection.ts`
- `src/database/prisma-schema.connection.ts`
- `src/database/tenant-storage.util.ts`

## Notes

- The master DB connection is initialized on app startup.
- The schema connection manager is initialized lazily for tenant schema work.
- DB and schema approaches use separate connection managers and separate stress-test scripts.
- Utility routes are intended for development and operational testing.

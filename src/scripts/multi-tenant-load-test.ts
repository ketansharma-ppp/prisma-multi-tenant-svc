import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { loadEnvConfig } from '../config/process-env.js';
import { prismaClientManager } from '../database/prisma-db.connection.js';
import { Prisma, PG_EntrySource, PG_SyncStatus } from '../generated/prisma/client.js';
import { evaluateLoadTestHealth } from './load-test-evaluation.util.js';
import { logger } from '../shared/logger.js';

import type { PrismaClient } from '../generated/prisma/client.js';
import type { LoadTestMetricsSnapshot } from './load-test-evaluation.util.js';

interface LoadTestConfig {
  tenantLimit: number;
  concurrency: number;
  totalOperations: number;
  metricsPollIntervalMs: number;
  disconnectAfterOperation: boolean;
  tenantNamePrefix?: string;
}

interface TenantDescriptor {
  id: string;
  dbName: string;
  businessName: string;
}

interface TenantContext extends TenantDescriptor {
  businessId?: string;
}

interface OperationStat {
  name: OperationName;
  durationMs: number;
  success: boolean;
  tenantDbName: string;
  error?: string;
}

interface OperationAggregate {
  count: number;
  successCount: number;
  failureCount: number;
  totalDurationMs: number;
  maxDurationMs: number;
  durations: number[];
}

interface ParsedCliArgs {
  'tenant-limit'?: string;
  concurrency?: string;
  operations?: string;
  'metrics-poll-ms'?: string;
  'disconnect-after-operation'?: boolean;
  'tenant-prefix'?: string;
  help?: boolean;
}

type OperationName = 'read-counts' | 'read-page' | 'raw-aggregate' | 'transaction-mixed' | 'update-batch' | 'insert-batch';

const OPERATION_WEIGHTS: readonly OperationName[] = [
  'read-counts',
  'read-counts',
  'read-page',
  'read-page',
  'raw-aggregate',
  'transaction-mixed',
  'update-batch',
  'insert-batch',
] as const;

const BUSINESS_ID_CACHE = new Map<string, string>();

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function percentile(sortedValues: readonly number[], percentileRank: number): number {
  if (sortedValues.length === 0) return 0;
  const index = Math.min(sortedValues.length - 1, Math.ceil((percentileRank / 100) * sortedValues.length) - 1);
  return sortedValues.at(index) ?? 0;
}

function parsePositiveInteger(value: string | undefined, fallback: number, fieldName: string): number {
  if (!value) return fallback;

  const parsedValue = Number(value);
  if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
    throw new Error(`Invalid ${fieldName}: "${value}"`);
  }

  return Math.floor(parsedValue);
}

function getConfig(): LoadTestConfig | null {
  const { values } = parseArgs({
    options: {
      'tenant-limit': { type: 'string' },
      concurrency: { type: 'string' },
      operations: { type: 'string' },
      'metrics-poll-ms': { type: 'string' },
      'disconnect-after-operation': { type: 'boolean' },
      'tenant-prefix': { type: 'string' },
      help: { type: 'boolean' },
    },
    allowPositionals: false,
  });

  const parsedArgs = values as ParsedCliArgs;

  if (parsedArgs.help) {
    logger.warn(
      [
        'Usage: npm run load-test:tenants -- [options]',
        '--tenant-limit=20',
        '--concurrency=8',
        '--operations=500',
        '--metrics-poll-ms=1000',
        '--disconnect-after-operation',
        '--tenant-prefix=fly_',
      ].join('\n'),
    );
    return null;
  }

  return {
    tenantLimit: parsePositiveInteger(parsedArgs['tenant-limit'], 20, 'tenant-limit'),
    concurrency: parsePositiveInteger(parsedArgs.concurrency, 8, 'concurrency'),
    totalOperations: parsePositiveInteger(parsedArgs.operations, 500, 'operations'),
    metricsPollIntervalMs: parsePositiveInteger(parsedArgs['metrics-poll-ms'], 1000, 'metrics-poll-ms'),
    disconnectAfterOperation: parsedArgs['disconnect-after-operation'] ?? false,
    ...(parsedArgs['tenant-prefix'] ? { tenantNamePrefix: parsedArgs['tenant-prefix'] } : {}),
  };
}

function logJson(message: string, payload: unknown): void {
  logger.info(`${message}\n${JSON.stringify(payload, null, 2)}`);
}

function randomInt(maxExclusive: number): number {
  return Math.floor(Math.random() * maxExclusive);
}

function pickRandom<T>(values: readonly T[]): T {
  const value = values.at(randomInt(values.length));
  if (value === undefined) {
    throw new Error('Cannot pick from an empty array');
  }

  return value;
}

function buildOperationAggregates(): Record<OperationName, OperationAggregate> {
  return {
    'read-counts': { count: 0, successCount: 0, failureCount: 0, totalDurationMs: 0, maxDurationMs: 0, durations: [] },
    'read-page': { count: 0, successCount: 0, failureCount: 0, totalDurationMs: 0, maxDurationMs: 0, durations: [] },
    'raw-aggregate': { count: 0, successCount: 0, failureCount: 0, totalDurationMs: 0, maxDurationMs: 0, durations: [] },
    'transaction-mixed': { count: 0, successCount: 0, failureCount: 0, totalDurationMs: 0, maxDurationMs: 0, durations: [] },
    'update-batch': { count: 0, successCount: 0, failureCount: 0, totalDurationMs: 0, maxDurationMs: 0, durations: [] },
    'insert-batch': { count: 0, successCount: 0, failureCount: 0, totalDurationMs: 0, maxDurationMs: 0, durations: [] },
  };
}

function updateAggregate(aggregate: OperationAggregate, stat: OperationStat): void {
  aggregate.count++;
  aggregate.totalDurationMs += stat.durationMs;
  aggregate.maxDurationMs = Math.max(aggregate.maxDurationMs, stat.durationMs);
  aggregate.durations.push(stat.durationMs);

  if (stat.success) {
    aggregate.successCount++;
    return;
  }

  aggregate.failureCount++;
}

async function discoverTenants(tenantLimit: number, tenantNamePrefix?: string): Promise<TenantContext[]> {
  const tenants = await prismaClientManager.getMasterClient().dbTenant.findMany({
    where: {
      isActive: true,
      ...(tenantNamePrefix ? { dbName: { startsWith: tenantNamePrefix } } : {}),
    },
    orderBy: {
      createdAt: 'asc',
    },
    take: tenantLimit,
    select: {
      id: true,
      dbName: true,
      businessName: true,
    },
  });

  return tenants;
}

async function resolveBusinessId(tenant: TenantContext, tenantDb: PrismaClient): Promise<string> {
  if (tenant.businessId) {
    return tenant.businessId;
  }

  const cachedValue = BUSINESS_ID_CACHE.get(tenant.dbName);
  if (cachedValue) {
    tenant.businessId = cachedValue;
    return cachedValue;
  }

  const item = await tenantDb.item.findFirst({
    select: {
      businessId: true,
    },
    orderBy: {
      createdAt: 'desc',
    },
  });

  if (item?.businessId) {
    BUSINESS_ID_CACHE.set(tenant.dbName, item.businessId);
    tenant.businessId = item.businessId;
    return item.businessId;
  }

  const contact = await tenantDb.contact.findFirst({
    select: {
      businessId: true,
    },
    orderBy: {
      createdAt: 'desc',
    },
  });

  if (contact?.businessId) {
    BUSINESS_ID_CACHE.set(tenant.dbName, contact.businessId);
    tenant.businessId = contact.businessId;
    return contact.businessId;
  }

  const fallbackBusinessId = `stress-business-${tenant.id}`;
  BUSINESS_ID_CACHE.set(tenant.dbName, fallbackBusinessId);
  tenant.businessId = fallbackBusinessId;
  return fallbackBusinessId;
}

async function readCounts(tenant: TenantContext): Promise<void> {
  await prismaClientManager.withTenantClient(tenant.dbName, async (tenantDb) => {
    const businessId = await resolveBusinessId(tenant, tenantDb);

    await Promise.all([tenantDb.item.count({ where: { businessId } }), tenantDb.contact.count({ where: { businessId } })]);
  });
}

async function readPage(tenant: TenantContext): Promise<void> {
  await prismaClientManager.withTenantClient(tenant.dbName, async (tenantDb) => {
    const businessId = await resolveBusinessId(tenant, tenantDb);

    await Promise.all([
      tenantDb.item.findMany({
        where: { businessId },
        select: {
          id: true,
          name: true,
          isSold: true,
          updatedAt: true,
        },
        orderBy: {
          updatedAt: 'desc',
        },
        take: 25,
      }),
      tenantDb.contact.findMany({
        where: { businessId },
        select: {
          id: true,
          name: true,
          isCustomer: true,
          updatedAt: true,
        },
        orderBy: {
          updatedAt: 'desc',
        },
        take: 25,
      }),
    ]);
  });
}

async function rawAggregate(tenant: TenantContext): Promise<void> {
  await prismaClientManager.withTenantClient(tenant.dbName, async (tenantDb) => {
    const businessId = await resolveBusinessId(tenant, tenantDb);

    await tenantDb.$queryRaw<{ itemCount: bigint; soldCount: bigint; contactCount: bigint }[]>(Prisma.sql`
      SELECT
        (SELECT COUNT(*)::bigint FROM "Item" WHERE "businessId" = ${businessId}) AS "itemCount",
        (SELECT COUNT(*)::bigint FROM "Item" WHERE "businessId" = ${businessId} AND "isSold" = true) AS "soldCount",
        (SELECT COUNT(*)::bigint FROM "Contact" WHERE "businessId" = ${businessId}) AS "contactCount"
    `);
  });
}

async function transactionMixed(tenant: TenantContext): Promise<void> {
  await prismaClientManager.withTenantClient(tenant.dbName, async (tenantDb) => {
    const businessId = await resolveBusinessId(tenant, tenantDb);

    await tenantDb.$transaction(async (tx) => {
      const latestItem = await tx.item.findFirst({
        where: { businessId },
        select: {
          id: true,
          isSold: true,
        },
        orderBy: {
          updatedAt: 'desc',
        },
      });

      if (latestItem) {
        await tx.item.update({
          where: { id: latestItem.id },
          data: {
            isSold: !latestItem.isSold,
          },
        });
      }

      await tx.contact.count({
        where: { businessId },
      });

      await tx.$queryRaw(Prisma.sql`SELECT COUNT(*)::bigint FROM "Item" WHERE "businessId" = ${businessId}`);
    });
  });
}

async function updateBatch(tenant: TenantContext): Promise<void> {
  await prismaClientManager.withTenantClient(tenant.dbName, async (tenantDb) => {
    const businessId = await resolveBusinessId(tenant, tenantDb);

    const items = await tenantDb.item.findMany({
      where: { businessId },
      select: {
        id: true,
      },
      orderBy: {
        updatedAt: 'desc',
      },
      take: 20,
    });

    const itemIds = items.map((item) => item.id);
    if (itemIds.length === 0) {
      return;
    }

    await tenantDb.item.updateMany({
      where: {
        id: {
          in: itemIds,
        },
      },
      data: {
        isSold: Math.random() >= 0.5,
        syncStatus: PG_SyncStatus.PENDING,
      },
    });
  });
}

async function insertBatch(tenant: TenantContext): Promise<void> {
  await prismaClientManager.withTenantClient(tenant.dbName, async (tenantDb) => {
    const businessId = await resolveBusinessId(tenant, tenantDb);
    const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    await tenantDb.$transaction([
      tenantDb.item.create({
        data: {
          businessId,
          externalId: `stress-item-${uniqueSuffix}`,
          name: `Stress Item ${uniqueSuffix}`,
          salePrice: new Prisma.Decimal('10.00'),
          purchasePrice: new Prisma.Decimal('6.00'),
          isSold: false,
          source: PG_EntrySource.MANUAL,
          syncStatus: PG_SyncStatus.PENDING,
        },
      }),
      tenantDb.contact.create({
        data: {
          businessId,
          externalId: `stress-contact-${uniqueSuffix}`,
          name: `Stress Contact ${uniqueSuffix}`,
          isCustomer: true,
          source: PG_EntrySource.MANUAL,
          syncStatus: PG_SyncStatus.PENDING,
        },
      }),
    ]);
  });
}

function pickRandomOperation(): OperationName {
  return pickRandom(OPERATION_WEIGHTS);
}

async function runOperationByName(operationName: OperationName, tenant: TenantContext): Promise<void> {
  switch (operationName) {
    case 'read-counts': {
      await readCounts(tenant);
      return;
    }
    case 'read-page': {
      await readPage(tenant);
      return;
    }
    case 'raw-aggregate': {
      await rawAggregate(tenant);
      return;
    }
    case 'transaction-mixed': {
      await transactionMixed(tenant);
      return;
    }
    case 'update-batch': {
      await updateBatch(tenant);
      return;
    }
    case 'insert-batch': {
      await insertBatch(tenant);
      return;
    }
    default: {
      return;
    }
  }
}

async function collectMetrics(abortSignal: AbortSignal, intervalMs: number): Promise<LoadTestMetricsSnapshot[]> {
  const snapshots: LoadTestMetricsSnapshot[] = [];

  while (!abortSignal.aborted) {
    const metrics = prismaClientManager.getMetrics();
    snapshots.push({
      recordedAt: new Date().toISOString(),
      tenancyMode: metrics.tenancyMode,
      utilizationPercent: metrics.utilizationPercent,
      healthStatus: metrics.healthStatus,
      totalTenantClientSlotsUsed: metrics.totalTenantClientSlotsUsed,
      maxTenantClients: metrics.maxTenantClients,
      activeTenantClients: metrics.activeTenantClients,
      activeTenantOperations: metrics.activeTenantOperations,
      pendingConnections: metrics.pendingConnections,
      pendingDisconnects: metrics.pendingDisconnects,
      estimatedPostgresConnectionsInUseUpperBound: metrics.estimatedPostgresConnectionsInUseUpperBound,
      estimatedMaxPostgresConnections: metrics.estimatedMaxPostgresConnections,
      activeTenantDatabases: metrics.activeTenantDatabases,
    });

    try {
      await sleep(intervalMs, undefined, { signal: abortSignal });
    } catch {
      break;
    }
  }

  return snapshots;
}

async function runSingleOperation(
  tenant: TenantContext,
  operationName: OperationName,
  disconnectAfterOperation: boolean,
): Promise<OperationStat> {
  const startedAt = performance.now();

  try {
    await runOperationByName(operationName, tenant);

    return {
      name: operationName,
      durationMs: round(performance.now() - startedAt),
      success: true,
      tenantDbName: tenant.dbName,
    };
  } catch (error) {
    return {
      name: operationName,
      durationMs: round(performance.now() - startedAt),
      success: false,
      tenantDbName: tenant.dbName,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (disconnectAfterOperation) {
      await prismaClientManager.disconnectTenantClient(tenant.dbName);
    }
  }
}

async function runOperations(
  tenants: readonly TenantContext[],
  totalOperations: number,
  concurrency: number,
  disconnectAfterOperation: boolean,
): Promise<OperationStat[]> {
  const operations = Array.from({ length: totalOperations }, (_, index) => index);
  const pendingOperations = [...operations];
  const results: OperationStat[] = [];

  async function runWorker(workerId: number): Promise<void> {
    while (pendingOperations.length > 0) {
      const operationIndex = pendingOperations.shift();
      if (operationIndex === undefined) {
        return;
      }

      const tenant = pickRandom(tenants);
      const operationName = pickRandomOperation();
      const result = await runSingleOperation(tenant, operationName, disconnectAfterOperation);

      results.push(result);

      if ((operationIndex + 1) % 50 === 0) {
        logger.info(
          `[worker=${workerId}] completed=${operationIndex + 1}/${totalOperations} tenant=${tenant.dbName} op=${operationName} success=${String(result.success)}`,
        );
      }
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, totalOperations));
  await Promise.all(Array.from({ length: workerCount }, (_, index) => runWorker(index + 1)));

  return results;
}

async function main(): Promise<void> {
  const config = getConfig();
  if (!config) {
    return;
  }

  await loadEnvConfig();

  await prismaClientManager.initializeMasterConnection();

  const tenants = await discoverTenants(config.tenantLimit, config.tenantNamePrefix);
  if (tenants.length === 0) {
    throw new Error('No active tenants found for the requested filters');
  }

  logJson('Starting multi-tenant query stress test with config:', {
    ...config,
    tenancyMode: prismaClientManager.getMetrics().tenancyMode,
    operationMix: OPERATION_WEIGHTS,
    tenants: tenants.map((tenant) => ({
      id: tenant.id,
      dbName: tenant.dbName,
      businessName: tenant.businessName,
    })),
  });

  const metricsAbortController = new AbortController();
  const metricsPromise = collectMetrics(metricsAbortController.signal, config.metricsPollIntervalMs);
  const overallStartedAt = performance.now();

  const operationResults = await runOperations(tenants, config.totalOperations, config.concurrency, config.disconnectAfterOperation);

  metricsAbortController.abort();
  const metricsSnapshots = await metricsPromise;
  const totalDurationMs = round(performance.now() - overallStartedAt);

  const aggregateByOperation = buildOperationAggregates();
  const aggregateByTenant = new Map<string, { count: number; failures: number }>();

  for (const result of operationResults) {
    updateAggregate(aggregateByOperation[result.name], result);

    const tenantAggregate = aggregateByTenant.get(result.tenantDbName) ?? { count: 0, failures: 0 };
    tenantAggregate.count++;
    if (!result.success) {
      tenantAggregate.failures++;
    }
    aggregateByTenant.set(result.tenantDbName, tenantAggregate);
  }

  const failedResults = operationResults.filter((result) => !result.success);

  const operationSummary = Object.fromEntries(
    Object.entries(aggregateByOperation).map(([name, aggregate]) => {
      const sortedDurations = aggregate.durations.toSorted((left, right) => left - right);

      return [
        name,
        {
          count: aggregate.count,
          successCount: aggregate.successCount,
          failureCount: aggregate.failureCount,
          avgDurationMs: aggregate.count === 0 ? 0 : round(aggregate.totalDurationMs / aggregate.count),
          p95DurationMs: round(percentile(sortedDurations, 95)),
          maxDurationMs: round(aggregate.maxDurationMs),
        },
      ];
    }),
  );

  await prismaClientManager.disconnectAll();
  const postDisconnectMetrics = prismaClientManager.getMetrics();
  const healthEvaluation = evaluateLoadTestHealth(metricsSnapshots, postDisconnectMetrics);

  logJson('Query stress test summary:', {
    tenancyMode: prismaClientManager.getMetrics().tenancyMode,
    tenantCount: tenants.length,
    totalOperationsRequested: config.totalOperations,
    totalOperationsCompleted: operationResults.length,
    concurrency: config.concurrency,
    disconnectAfterOperation: config.disconnectAfterOperation,
    durationMs: totalDurationMs,
    operationSummary,
    peakUtilizationPercent: healthEvaluation.peakUtilizationPercent,
    peakEstimatedPostgresConnections: healthEvaluation.peakEstimatedPostgresConnections,
    warningSampleCount: healthEvaluation.warningSampleCount,
    criticalSampleCount: healthEvaluation.criticalSampleCount,
    latestMetrics: metricsSnapshots.at(-1) ?? null,
    postDisconnectMetrics,
    tenantDistribution: Object.fromEntries(aggregateByTenant),
    failureSamples: failedResults.slice(0, 20),
    healthFailures: healthEvaluation.failures,
  });

  if (failedResults.length > 0 || healthEvaluation.failures.length > 0) {
    process.exitCode = 1;
  }
}

await main();

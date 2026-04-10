import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { PrismaPg } from '@prisma/adapter-pg';
import { env } from '../config/process-env.js';
import { SERVICE_CONFIG } from '../config/service-config.js';
import { prismaClientManager } from '../database/prisma.connection.js';
import { InternalServerError } from '../exception-handling/app.exception.js';
import { PrismaClient, Prisma } from '../generated/prisma/client.js';
import { printError, printInfo } from '../shared/logger.js';

import type { IResponseSchema } from '../interfaces-and-types/common.interface.js';

const execAsync = promisify(exec);

class TenantService {
  private _icon = '🏢';

  private get _masterDb() {
    return prismaClientManager.getMasterClient();
  }

  public async createTenant(dbName: string): Promise<void> {
    const logAction = 'CREATE-TENANT';
    let directDB: PrismaClient | null = null;
    let databaseCreated = false;

    try {
      if (!/^[a-zA-Z0-9_-]+$/.test(dbName)) {
        throw new Error(`Invalid database name format: ${dbName}`);
      }

      const encodedUser = encodeURIComponent(env.POSTGRES_USER);
      const encodedPassword = encodeURIComponent(env.POSTGRES_PASSWORD);
      const PG_DB_URL = `postgresql://${encodedUser}:${encodedPassword}@${env.POSTGRES_HOST}:${env.POSTGRES_PORT}`;
      const safeDbIdentifier = Prisma.raw(`"${dbName.replaceAll('"', '""')}"`);

      // DDL operations like CREATE DATABASE must go directly to PostgreSQL
      const directPostgresUrl = `${PG_DB_URL}/${SERVICE_CONFIG.masterDbName}`;
      const adapter = new PrismaPg({
        connectionString: directPostgresUrl,
        max: 1, // Single connection for DDL operations
        connectionTimeoutMillis: 30 * 1000,
        idleTimeoutMillis: 5 * 1000,
        allowExitOnIdle: true,
      });
      directDB = new PrismaClient({ adapter });

      printInfo(this._icon, logAction, dbName, '', 'Creating database...');

      // Create tenant database with proper escaping using validated name
      await directDB.$executeRaw(Prisma.sql`CREATE DATABASE ${safeDbIdentifier}`);
      databaseCreated = true;

      printInfo(this._icon, logAction, dbName, '', 'Database created, running migrations...');

      // Apply migrations to tenant database using async execution
      const tenantDbUrl = `${PG_DB_URL}/${encodeURIComponent(dbName)}`;

      // Use async exec to avoid blocking the event loop
      // Set a reasonable timeout for migrations (5 minutes)
      const { stdout, stderr } = await execAsync('npx prisma migrate deploy', {
        env: { ...process.env, PRISMA_DATABASE_URL: tenantDbUrl }, // eslint-disable-line no-restricted-syntax
        timeout: 5 * 60 * 1000, // 5 minutes timeout
        maxBuffer: 10 * 1024 * 1024, // 10MB buffer for output
      });

      // Log any warnings from stderr (Prisma often outputs info to stderr)
      if (stderr && !stderr.includes('Prisma schema loaded')) {
        printInfo(this._icon, logAction, dbName, 'MIGRATION-STDERR', stderr);
      }

      // Verify migration success
      if (!stdout.includes('All migrations have been successfully applied') && !stdout.includes('No pending migrations')) {
        printError(this._icon, logAction, dbName, '', `Migration output: ${stdout}`);
        throw new Error('Migration did not complete successfully');
      }

      printInfo(this._icon, logAction, dbName, '', 'Migration completed successfully');
    } catch (error) {
      const errorMessage = String(error);
      printError(this._icon, logAction, dbName, '', `Failed to create tenant: ${errorMessage}`);

      // Cleanup the created database if it was created but subsequent steps failed
      if (directDB && databaseCreated) {
        try {
          const safeDbIdentifier = Prisma.raw(`"${dbName.replaceAll('"', '""')}"`);
          await directDB.$executeRaw(Prisma.sql`DROP DATABASE IF EXISTS ${safeDbIdentifier}`);
          printInfo(this._icon, logAction, dbName, '', 'Cleaned up failed database');
        } catch (cleanupError) {
          printError(this._icon, logAction, dbName, '', `Failed to cleanup database: ${String(cleanupError)}`);
        }
      }

      throw new InternalServerError('Failed to create tenant database');
    } finally {
      // Always disconnect the direct connection
      if (directDB) {
        await directDB.$disconnect().catch((error: unknown) => {
          printError(this._icon, logAction, dbName, '', `Failed to disconnect: ${String(error)}`);
        });
      }
    }
  }

  // Apply migrations to all tenant databases
  public async applyMigrationsToAllTenants(): Promise<void> {
    const logAction = 'APPLY-MIGRATIONS';
    printInfo(this._icon, logAction, '', '', 'Starting migration for all tenants');

    // Fetch all active tenants from the master database
    const tenants = await this._masterDb.tenant.findMany({
      where: {
        isActive: true,
      },
      select: { id: true, dbName: true },
    });

    if (tenants.length === 0) {
      printInfo(this._icon, logAction, '', '', 'No active tenants found');
      return;
    }

    const PG_DB_URL = `postgresql://${env.POSTGRES_USER}:${env.POSTGRES_PASSWORD}@${env.POSTGRES_HOST}:${env.POSTGRES_PORT}`;

    // Process migrations sequentially to avoid overwhelming the database
    // Migrations are heavy operations and should not be parallelized
    let successCount = 0;
    let failureCount = 0;

    for (const tenant of tenants) {
      const tenantDbName = tenant.dbName;

      const tenantDbUrl = `${PG_DB_URL}/${tenantDbName}`;

      printInfo(this._icon, logAction, tenantDbName, '', 'Applying migrations to tenant');

      try {
        // Run Prisma migrations for the tenant database with async exec
        const { stdout, stderr } = await execAsync('npx prisma migrate deploy', {
          env: { ...process.env, PRISMA_DATABASE_URL: tenantDbUrl }, // eslint-disable-line no-restricted-syntax
          timeout: 5 * 60 * 1000, // 5 minutes timeout per tenant
          maxBuffer: 10 * 1024 * 1024,
        });

        if (stderr && !stderr.includes('Prisma schema loaded')) {
          printInfo(this._icon, logAction, tenantDbName, 'STDERR', stderr);
        }

        printInfo(this._icon, logAction, tenantDbName, '', `Migration result: ${stdout.trim().split('\n').pop() ?? 'completed'}`);
        successCount++;
      } catch (error) {
        printError(this._icon, logAction, tenantDbName, '', `Failed to apply migrations: ${String(error)}`);
        failureCount++;
      }
    }

    printInfo(
      this._icon,
      logAction,
      '',
      '',
      `Completed - Success: ${String(successCount)}, Failures: ${String(failureCount)}, Total: ${String(tenants.length)}`,
    );
  }

  public async modifyDataForAllTenants(): Promise<IResponseSchema> {
    const logAction = 'MODIFY-DATA-FOR-ALL-TENANTS';
    try {
      printInfo(this._icon, logAction, '', '', 'Initiated');

      const tenants = await this._masterDb.tenant.findMany({
        where: {
          isActive: true,
        },
        select: { id: true, dbName: true },
      });

      // Filter out tenants with invalid dbName
      const validTenants = tenants.filter(
        (tenant): tenant is typeof tenant & { dbName: string } => typeof tenant.dbName === 'string' && tenant.dbName.trim() !== '',
      );

      if (validTenants.length === 0) {
        printInfo(this._icon, logAction, '', '', 'No valid tenants found for migration');
        return {
          status: true,
          message: 'No valid tenants found for migration',
          data: { totalTenants: 0, successCount: 0, failureCount: 0 },
        };
      }

      printInfo(this._icon, logAction, '', '', `Found ${String(validTenants.length)} tenants to migrate`);

      const MAX_CONCURRENT_CONNECTIONS = Math.floor(prismaClientManager.getMetrics().maxConnections * 0.5);
      const BATCH_SIZE = Math.max(1, MAX_CONCURRENT_CONNECTIONS);
      const batches = this._chunkArray(validTenants, BATCH_SIZE);

      printInfo(
        this._icon,
        logAction,
        '',
        '',
        `Processing ${String(validTenants.length)} tenants in ${String(batches.length)} batches (batch size: ${String(BATCH_SIZE)})`,
      );

      let processedCount = 0;
      let successCount = 0;
      let failureCount = 0;

      for (const [batchIndex, batch] of batches.entries()) {
        const batchNumber = batchIndex + 1;
        printInfo(
          this._icon,
          logAction,
          '',
          '',
          `Processing batch ${String(batchNumber)}/${String(batches.length)} (${String(batch.length)} tenants)`,
        );

        const batchPromises = batch.map(async (tenant): Promise<{ success: boolean; tenantDbName: string; error?: string }> => {
          const tenantDbName = tenant.dbName;

          try {
            // Only check for new connection creation if we don't already have a connection for this tenant
            if (!prismaClientManager.hasTenantConnection(tenantDbName)) {
              // Wait for connection availability if pool is getting full (only when we need to create NEW connection)
              let waitCount = 0;
              while (!prismaClientManager.canCreateConnection()) {
                waitCount++;
                if (waitCount > 3) {
                  // If we've been waiting too long, return failure to skip this tenant
                  printError(
                    this._icon,
                    'CONNECTION-POOL-FULL',
                    logAction,
                    `Tenant: ${tenantDbName}`,
                    'Connection pool full, cannot create new connection for tenant',
                  );
                  return { success: false, tenantDbName, error: 'Connection pool full' };
                }
                await new Promise((resolve) => setTimeout(resolve, 500));
              }
            }

            const tenantDb = await prismaClientManager.getTenantClient(tenantDbName);

            // Perform all database operations in a transaction for atomicity
            await tenantDb.$transaction(async (tx) => {
              // Update items only if not already processed (for idempotency)
              await tx.item.updateMany({
                where: { businessId: 'xxxx' },
                data: {
                  isSold: true,
                },
              });
              await tx.contact.updateMany({
                where: { businessId: 'xxxx' },
                data: {
                  isCustomer: true,
                },
              });
            });

            printInfo(this._icon, logAction, tenantDbName, '', `Successfully updated records`);

            return { success: true, tenantDbName };
          } catch (error) {
            const errorMessage = String(error);
            printError(this._icon, logAction, tenantDbName, '', `Migration failed: ${errorMessage}`);
            return { success: false, tenantDbName, error: errorMessage };
          } finally {
            // Always cleanup connection after processing to prevent pool exhaustion
            try {
              await prismaClientManager.disconnectTenantClient(tenantDbName);
            } catch (disconnectError) {
              printError(this._icon, logAction, tenantDbName, '', `Failed to cleanup connection: ${String(disconnectError)}`);
            }
          }
        });

        // Wait for current batch to complete before processing next batch
        const batchResults = await Promise.allSettled(batchPromises);

        // Process results and add successful ones
        for (const result of batchResults) {
          processedCount++;
          if (result.status === 'fulfilled') {
            if (result.value.success) {
              successCount++;
            } else {
              failureCount++;
            }
          } else {
            failureCount++;
            printError(this._icon, logAction, '', '', `Batch processing error: ${String(result.reason)}`);
          }
        }

        // Log progress
        const progressPercent = Math.round((processedCount / validTenants.length) * 100);
        const utilization = prismaClientManager.getConnectionUtilization();
        printInfo(
          this._icon,
          logAction,
          '',
          '',
          `Progress: ${String(processedCount)}/${String(validTenants.length)} (${String(progressPercent)}%) | Success: ${String(successCount)} | Failures: ${String(failureCount)} | Connection usage: ${String(utilization)}%`,
        );

        // Delay between batches to allow connection cleanup and prevent overwhelming the system
        if (batchIndex < batches.length - 1) {
          // Wait between batches to ensure connections are properly cleaned up
          await new Promise((resolve) => setTimeout(resolve, 1000));

          // Log connection pool status after cleanup
          const utilization = prismaClientManager.getConnectionUtilization();
          printInfo(this._icon, logAction, '', '', `Connection pool status after batch cleanup: ${String(utilization)}%`);
        }
      }

      printInfo(
        this._icon,
        logAction,
        '',
        '',
        `Completed processing tenants - Success: ${String(successCount)}, Failures: ${String(failureCount)}`,
      );

      // Prepare response data
      const responseData = {
        totalTenants: validTenants.length,
        successCount,
        failureCount,
        successRate: validTenants.length > 0 ? Math.round((successCount / validTenants.length) * 100) : 0,
        batchSize: BATCH_SIZE,
        totalBatches: batches.length,
      };

      if (failureCount > 0) {
        printError(this._icon, logAction, '', '', `${String(failureCount)} tenants failed to migrate`);
        return {
          status: false,
          message: `Migration completed with ${String(failureCount)} failures out of ${String(validTenants.length)} tenants`,
          data: responseData,
        };
      }

      return {
        status: true,
        message: `Migration completed successfully - ${String(successCount)} tenants migrated`,
        data: responseData,
      };
    } catch (error) {
      printError(this._icon, logAction, '', '', `Migration error: ${String(error)}`);
      return {
        status: false,
        message: `Migration failed with error: ${String(error)}`,
        data: {
          totalTenants: 0,
          successCount: 0,
          failureCount: 0,
          successRate: 0,
          batchSize: 0,
          totalBatches: 0,
          error: String(error),
        },
      };
    }
  }

  /**
   * Helper method to chunk array into smaller batches
   */
  private _chunkArray<T>(array: T[], chunkSize: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < array.length; i += chunkSize) {
      chunks.push(array.slice(i, i + chunkSize));
    }
    return chunks;
  }
}

export default TenantService;

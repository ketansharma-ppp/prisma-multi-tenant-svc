import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { PrismaPg } from '@prisma/adapter-pg';
import { buildMasterDatabaseUrl, buildTenantDatabaseUrl } from '../../database/tenant-storage.util.js';
import { prismaClientManager } from '../../database/prisma-db.connection.js';
import { InternalServerError } from '../../exception-handling/app.exception.js';
import { ValidationError } from '../../exception-handling/app.exception.js';
import { PrismaClient, Prisma, PG_EntrySource, PG_SyncStatus } from '../../generated/prisma/client.js';
import { printError, printInfo } from '../../shared/logger.js';

import type { ICreateTenantDatabaseBody, ISeedTenantDataBody } from '../../interfaces-and-types/db-tenant.interface.js';
import type { IResponseSchema } from '../../interfaces-and-types/common.interface.js';
import { SERVICE_CONFIG } from '../../config/service-config.js';

const execAsync = promisify(exec);

export class DbTenantService {
  private _icon = '🔒';

  private get _masterDb() {
    return prismaClientManager.getMasterClient();
  }

  private async createTenant(dbName: string): Promise<void> {
    const logAction = 'CREATE-TENANT';
    let directDB: PrismaClient | null = null;
    let databaseCreated = false;

    try {
      if (!/^[a-zA-Z0-9_-]+$/.test(dbName)) {
        throw new Error(`Invalid database name format: ${dbName}`);
      }

      const safeDbIdentifier = Prisma.raw(`"${dbName.replaceAll('"', '""')}"`);
      const adapter = new PrismaPg({
        connectionString: buildMasterDatabaseUrl(),
        max: 1,
        connectionTimeoutMillis: 30 * 1000,
        idleTimeoutMillis: 5 * 1000,
        allowExitOnIdle: true,
      });
      directDB = new PrismaClient({ adapter });

      printInfo(this._icon, logAction, dbName, '', 'Creating database...');
      await directDB.$executeRaw(Prisma.sql`CREATE DATABASE ${safeDbIdentifier}`);
      databaseCreated = true;

      printInfo(this._icon, logAction, dbName, '', 'Database created, running migrations...');

      const tenantDbUrl = buildTenantDatabaseUrl(dbName);
      const { stdout, stderr } = await execAsync('npx prisma migrate deploy', {
        env: { ...process.env, PRISMA_DATABASE_URL: tenantDbUrl }, // eslint-disable-line no-restricted-syntax
        timeout: 5 * 60 * 1000,
        maxBuffer: 10 * 1024 * 1024,
      });

      if (stderr && !stderr.includes('Prisma schema loaded')) {
        printInfo(this._icon, logAction, dbName, 'MIGRATION-STDERR', stderr);
      }

      if (!stdout.includes('All migrations have been successfully applied') && !stdout.includes('No pending migrations')) {
        printError(this._icon, logAction, dbName, '', `Migration output: ${stdout}`);
        throw new Error('Migration did not complete successfully');
      }

      printInfo(this._icon, logAction, dbName, '', 'Migration completed successfully');
    } catch (error) {
      printError(this._icon, logAction, dbName, '', `Failed to create tenant: ${String(error)}`);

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
      if (directDB) {
        await directDB.$disconnect().catch((error: unknown) => {
          printError(this._icon, logAction, dbName, '', `Failed to disconnect: ${String(error)}`);
        });
      }
    }
  }

  private async dropTenant(dbName: string): Promise<void> {
    const logAction = 'DROP-TENANT';
    let directDB: PrismaClient | null = null;

    try {
      if (!/^[a-zA-Z0-9_-]+$/.test(dbName)) {
        throw new Error(`Invalid database name format: ${dbName}`);
      }

      const safeDbIdentifier = Prisma.raw(`"${dbName.replaceAll('"', '""')}"`);
      const adapter = new PrismaPg({
        connectionString: buildMasterDatabaseUrl(),
        max: 1,
        connectionTimeoutMillis: 30 * 1000,
        idleTimeoutMillis: 5 * 1000,
        allowExitOnIdle: true,
      });
      directDB = new PrismaClient({ adapter });

      printInfo(this._icon, logAction, dbName, '', 'Dropping database...');
      await directDB.$executeRaw(Prisma.sql`DROP DATABASE IF EXISTS ${safeDbIdentifier}`);
      printInfo(this._icon, logAction, dbName, '', 'Database dropped');
    } catch (error) {
      printError(this._icon, logAction, dbName, '', `Failed to drop tenant database: ${String(error)}`);
      throw new InternalServerError('Failed to cleanup tenant database');
    } finally {
      if (directDB) {
        await directDB.$disconnect().catch((error: unknown) => {
          printError(this._icon, logAction, dbName, '', `Failed to disconnect: ${String(error)}`);
        });
      }
    }
  }

  async createTenantDatabase(input: ICreateTenantDatabaseBody): Promise<IResponseSchema> {
    const logAction = 'CREATE-TENANT-DATABASE';

    const { tenantBusinessName, tenantDbName } = input;
    const normalizedTenantDbName = `${SERVICE_CONFIG.dbNamePrefix}${tenantDbName.toLowerCase().replaceAll(' ', '_')}`;

    const logHelper = `Business Name: ${tenantBusinessName}`;
    printInfo(this._icon, logAction, normalizedTenantDbName, logHelper, 'Initiated');

    const existingTenant = await this._masterDb.dbTenant.findFirst({
      where: {
        dbName: normalizedTenantDbName,
      },
      select: {
        id: true,
      },
    });

    if (existingTenant) {
      throw new ValidationError('Same Name Tenant Database Already Exists in Master Database');
    }

    await this.createTenant(normalizedTenantDbName);

    try {
      await this._masterDb.dbTenant.create({
        data: {
          dbName: normalizedTenantDbName,
          businessName: tenantBusinessName,
        },
      });
    } catch (error) {
      await this.dropTenant(normalizedTenantDbName);
      throw error;
    }

    printInfo(this._icon, logAction, normalizedTenantDbName, logHelper, 'Completed');

    return {
      status: true,
      message: 'Tenant Database Created Successfully',
      data: { tenantDbName: normalizedTenantDbName },
    };
  }

  async listTenants(): Promise<IResponseSchema> {
    const tenants = await this._masterDb.dbTenant.findMany({
      orderBy: {
        createdAt: 'asc',
      },
      select: {
        id: true,
        dbName: true,
        businessName: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return {
      status: true,
      message: 'Database tenants fetched successfully',
      data: tenants,
      metadata: {
        count: tenants.length,
      },
    };
  }

  async seedTenantData(input: ISeedTenantDataBody): Promise<IResponseSchema> {
    const logAction = 'SEED-TENANT-DATA';
    const logHelper = `Tenant ID: ${input.tenantId}, Business ID: ${input.businessId}`;
    printInfo(this._icon, logAction, '', logHelper, 'Initiated');

    const masterData = await this._masterDb.dbTenant.findFirst({
      where: {
        id: input.tenantId,
      },
      select: {
        dbName: true,
      },
    });

    if (!masterData) {
      throw new ValidationError('Invalid Tenant ID');
    }

    const dbName = masterData.dbName;
    const { businessId } = input;
    const itemsToCreate = 1000;
    const contactsToCreate = 1000;

    await prismaClientManager.withTenantClient(dbName, async (tenantDb) => {
      const items = [];
      for (let i = 0; i < itemsToCreate; i++) {
        items.push({
          businessId,
          name: `Test Item ${i + 1}`,
          salePrice: 0,
          purchasePrice: 0,
          isSold: i % 2 === 0,
          source: PG_EntrySource.MANUAL,
          syncStatus: PG_SyncStatus.PENDING,
        });
      }

      const contacts = [];
      for (let i = 0; i < contactsToCreate; i++) {
        contacts.push({
          businessId,
          name: `Test Contact ${i + 1}`,
          isCustomer: i % 2 === 0,
          source: PG_EntrySource.MANUAL,
          syncStatus: PG_SyncStatus.PENDING,
        });
      }

      await tenantDb.$transaction([tenantDb.item.createMany({ data: items }), tenantDb.contact.createMany({ data: contacts })]);
    });

    printInfo(this._icon, logAction, dbName, logHelper, 'Completed');

    return {
      status: true,
      message: 'Tenant Data Seeded Successfully',
      data: {
        items: itemsToCreate,
        contacts: contactsToCreate,
      },
    };
  }

  async applyMigrationsToAllTenants(): Promise<void> {
    const logAction = 'APPLY-MIGRATIONS';
    printInfo(this._icon, logAction, '', '', 'Starting migration for all tenants');

    const tenants = await this._masterDb.dbTenant.findMany({
      where: {
        isActive: true,
      },
      select: { id: true, dbName: true },
    });

    if (tenants.length === 0) {
      printInfo(this._icon, logAction, '', '', 'No active tenants found');
      return;
    }

    let successCount = 0;
    let failureCount = 0;

    for (const tenant of tenants) {
      const tenantDbName = tenant.dbName;
      const tenantDbUrl = buildTenantDatabaseUrl(tenantDbName);

      printInfo(this._icon, logAction, tenantDbName, '', 'Applying migrations to tenant');

      try {
        const { stdout, stderr } = await execAsync('npx prisma migrate deploy', {
          env: { ...process.env, PRISMA_DATABASE_URL: tenantDbUrl }, // eslint-disable-line no-restricted-syntax
          timeout: 5 * 60 * 1000,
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

  async modifyDataForAllTenants(): Promise<IResponseSchema> {
    const logAction = 'MODIFY-DATA-FOR-ALL-TENANTS';
    try {
      printInfo(this._icon, logAction, '', '', 'Initiated');

      const tenants = await this._masterDb.dbTenant.findMany({
        where: {
          isActive: true,
        },
        select: { id: true, dbName: true },
      });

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

      const MAX_CONCURRENT_CONNECTIONS = Math.floor(prismaClientManager.getMetrics().maxTenantClients * 0.5);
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
            if (!prismaClientManager.hasTenantConnection(tenantDbName)) {
              let waitCount = 0;
              while (!prismaClientManager.canCreateConnection()) {
                waitCount++;
                if (waitCount > 3) {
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

            await prismaClientManager.withTenantClient(tenantDbName, async (tenantDb) => {
              await tenantDb.$transaction(async (tx) => {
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
            });

            printInfo(this._icon, logAction, tenantDbName, '', 'Successfully updated records');

            return { success: true, tenantDbName };
          } catch (error) {
            const errorMessage = String(error);
            printError(this._icon, logAction, tenantDbName, '', `Migration failed: ${errorMessage}`);
            return { success: false, tenantDbName, error: errorMessage };
          } finally {
            try {
              await prismaClientManager.disconnectTenantClient(tenantDbName);
            } catch (disconnectError) {
              printError(this._icon, logAction, tenantDbName, '', `Failed to cleanup connection: ${String(disconnectError)}`);
            }
          }
        });

        const batchResults = await Promise.allSettled(batchPromises);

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

        const progressPercent = Math.round((processedCount / validTenants.length) * 100);
        const utilization = prismaClientManager.getConnectionUtilization();
        printInfo(
          this._icon,
          logAction,
          '',
          '',
          `Progress: ${String(processedCount)}/${String(validTenants.length)} (${String(progressPercent)}%) | Success: ${String(successCount)} | Failures: ${String(failureCount)} | Connection usage: ${String(utilization)}%`,
        );

        if (batchIndex < batches.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1000));

          const updatedUtilization = prismaClientManager.getConnectionUtilization();
          printInfo(this._icon, logAction, '', '', `Connection pool status after batch cleanup: ${String(updatedUtilization)}%`);
        }
      }

      printInfo(
        this._icon,
        logAction,
        '',
        '',
        `Completed processing tenants - Success: ${String(successCount)}, Failures: ${String(failureCount)}`,
      );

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

  private _chunkArray<T>(array: T[], chunkSize: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < array.length; i += chunkSize) {
      chunks.push(array.slice(i, i + chunkSize));
    }
    return chunks;
  }
}

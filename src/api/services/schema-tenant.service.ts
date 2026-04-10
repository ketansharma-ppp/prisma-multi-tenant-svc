import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { PrismaPg } from '@prisma/adapter-pg';
import { buildMasterDatabaseUrl, buildSchemaDatasourceUrl } from '../../database/tenant-storage.util.js';
import { schemaPrismaClientManager } from '../../database/prisma-schema.connection.js';
import { ValidationError } from '../../exception-handling/app.exception.js';
import { InternalServerError } from '../../exception-handling/app.exception.js';
import { PrismaClient, Prisma, PG_EntrySource, PG_SyncStatus } from '../../generated/prisma/client.js';
import { printError, printInfo } from '../../shared/logger.js';

import type { IResponseSchema } from '../../interfaces-and-types/common.interface.js';
import type { ICreateTenantSchemaBody, ISeedTenantSchemaDataBody } from '../../interfaces-and-types/schema-tenant.interface.js';
import { SERVICE_CONFIG } from '../../config/service-config.js';
import { prismaClientManager } from '../../database/prisma-db.connection.js';

const execAsync = promisify(exec);

export class SchemaTenantService {
  private _icon = '🧩';

  private get _masterDb() {
    return prismaClientManager.getMasterClient();
  }

  private async _createTenantSchemaTarget(schemaName: string): Promise<void> {
    const logAction = 'CREATE-TENANT-SCHEMA';
    let directDB: PrismaClient | null = null;
    let schemaCreated = false;

    try {
      if (!/^[a-zA-Z0-9_-]+$/.test(schemaName)) {
        throw new Error(`Invalid schema name format: ${schemaName}`);
      }

      const safeSchemaIdentifier = Prisma.raw(`"${schemaName.replaceAll('"', '""')}"`);
      const adapter = new PrismaPg({
        connectionString: buildMasterDatabaseUrl(),
        max: 1,
        connectionTimeoutMillis: 30 * 1000,
        idleTimeoutMillis: 5 * 1000,
        allowExitOnIdle: true,
      });
      directDB = new PrismaClient({ adapter });

      printInfo(this._icon, logAction, schemaName, '', 'Creating schema...');
      await directDB.$executeRaw(Prisma.sql`CREATE SCHEMA ${safeSchemaIdentifier}`);
      schemaCreated = true;

      printInfo(this._icon, logAction, schemaName, '', 'Schema created, running migrations...');

      const schemaDbUrl = buildSchemaDatasourceUrl(schemaName);
      const { stdout, stderr } = await execAsync('npx prisma migrate deploy', {
        env: { ...process.env, PRISMA_DATABASE_URL: schemaDbUrl }, // eslint-disable-line no-restricted-syntax
        timeout: 5 * 60 * 1000,
        maxBuffer: 10 * 1024 * 1024,
      });

      if (stderr && !stderr.includes('Prisma schema loaded')) {
        printInfo(this._icon, logAction, schemaName, 'MIGRATION-STDERR', stderr);
      }

      if (!stdout.includes('All migrations have been successfully applied') && !stdout.includes('No pending migrations')) {
        throw new Error('Migration did not complete successfully');
      }

      printInfo(this._icon, logAction, schemaName, '', 'Migration completed successfully');
    } catch (error) {
      printError(this._icon, logAction, schemaName, '', `Failed to create schema tenant: ${String(error)}`);

      if (directDB && schemaCreated) {
        try {
          const safeSchemaIdentifier = Prisma.raw(`"${schemaName.replaceAll('"', '""')}"`);
          await directDB.$executeRaw(Prisma.sql`DROP SCHEMA IF EXISTS ${safeSchemaIdentifier} CASCADE`);
          printInfo(this._icon, logAction, schemaName, '', 'Cleaned up failed schema');
        } catch (cleanupError) {
          printError(this._icon, logAction, schemaName, '', `Failed to cleanup schema: ${String(cleanupError)}`);
        }
      }

      throw new InternalServerError('Failed to create tenant schema');
    } finally {
      if (directDB) {
        await directDB.$disconnect().catch((error: unknown) => {
          printError(this._icon, logAction, schemaName, '', `Failed to disconnect: ${String(error)}`);
        });
      }
    }
  }

  private async _dropTenantSchemaTarget(schemaName: string): Promise<void> {
    const logAction = 'DROP-TENANT-SCHEMA';
    let directDB: PrismaClient | null = null;

    try {
      if (!/^[a-zA-Z0-9_-]+$/.test(schemaName)) {
        throw new Error(`Invalid schema name format: ${schemaName}`);
      }

      const safeSchemaIdentifier = Prisma.raw(`"${schemaName.replaceAll('"', '""')}"`);
      const adapter = new PrismaPg({
        connectionString: buildMasterDatabaseUrl(),
        max: 1,
        connectionTimeoutMillis: 30 * 1000,
        idleTimeoutMillis: 5 * 1000,
        allowExitOnIdle: true,
      });
      directDB = new PrismaClient({ adapter });

      printInfo(this._icon, logAction, schemaName, '', 'Dropping schema...');
      await directDB.$executeRaw(Prisma.sql`DROP SCHEMA IF EXISTS ${safeSchemaIdentifier} CASCADE`);
      printInfo(this._icon, logAction, schemaName, '', 'Schema dropped');
    } catch (error) {
      printError(this._icon, logAction, schemaName, '', `Failed to drop schema tenant: ${String(error)}`);
      throw new InternalServerError('Failed to cleanup tenant schema');
    } finally {
      if (directDB) {
        await directDB.$disconnect().catch((error: unknown) => {
          printError(this._icon, logAction, schemaName, '', `Failed to disconnect: ${String(error)}`);
        });
      }
    }
  }

  async createTenantSchema(input: ICreateTenantSchemaBody): Promise<IResponseSchema> {
    const logAction = 'CREATE-TENANT-SCHEMA';
    const { tenantBusinessName, tenantSchemaName } = input;
    const normalizedTenantSchemaName = `${SERVICE_CONFIG.dbNamePrefix}${tenantSchemaName.toLowerCase().replaceAll(' ', '_')}`;

    printInfo(this._icon, logAction, normalizedTenantSchemaName, `Business Name: ${tenantBusinessName}`, 'Initiated');

    const existingTenant = await this._masterDb.schemaTenant.findFirst({
      where: { schemaName: normalizedTenantSchemaName },
      select: { id: true },
    });

    if (existingTenant) {
      throw new ValidationError('Same Name Tenant Schema Already Exists in Master Database');
    }

    await this._createTenantSchemaTarget(normalizedTenantSchemaName);

    try {
      await this._masterDb.schemaTenant.create({
        data: {
          schemaName: normalizedTenantSchemaName,
          businessName: tenantBusinessName,
        },
      });
    } catch (error) {
      await this._dropTenantSchemaTarget(normalizedTenantSchemaName);
      throw error;
    }

    return {
      status: true,
      message: 'Tenant Schema Created Successfully',
      data: {
        tenantSchemaName: normalizedTenantSchemaName,
      },
    };
  }

  async listTenants(): Promise<IResponseSchema> {
    const tenants = await this._masterDb.schemaTenant.findMany({
      orderBy: {
        createdAt: 'asc',
      },
      select: {
        id: true,
        schemaName: true,
        businessName: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return {
      status: true,
      message: 'Schema tenants fetched successfully',
      data: tenants,
      metadata: {
        count: tenants.length,
      },
    };
  }

  async seedTenantSchemaData(input: ISeedTenantSchemaDataBody): Promise<IResponseSchema> {
    const logAction = 'SEED-TENANT-SCHEMA-DATA';
    const masterData = await this._masterDb.schemaTenant.findFirst({
      where: { id: input.tenantId },
      select: { schemaName: true },
    });

    if (!masterData) {
      throw new ValidationError('Invalid Schema Tenant ID');
    }

    const schemaName = masterData.schemaName;

    await schemaPrismaClientManager.withTenantClient(schemaName, async (tenantDb: PrismaClient) => {
      const items = [];
      for (let i = 0; i < 1000; i++) {
        items.push({
          businessId: input.businessId,
          name: `Schema Test Item ${i + 1}`,
          salePrice: 0,
          purchasePrice: 0,
          isSold: i % 2 === 0,
          source: PG_EntrySource.MANUAL,
          syncStatus: PG_SyncStatus.PENDING,
        });
      }

      const contacts = [];
      for (let i = 0; i < 1000; i++) {
        contacts.push({
          businessId: input.businessId,
          name: `Schema Test Contact ${i + 1}`,
          isCustomer: i % 2 === 0,
          source: PG_EntrySource.MANUAL,
          syncStatus: PG_SyncStatus.PENDING,
        });
      }

      await tenantDb.$transaction([tenantDb.item.createMany({ data: items }), tenantDb.contact.createMany({ data: contacts })]);
    });

    printInfo(this._icon, logAction, schemaName, `Tenant ID: ${input.tenantId}`, 'Completed');

    return {
      status: true,
      message: 'Tenant Schema Data Seeded Successfully',
      data: {
        schemaName,
        items: 1000,
        contacts: 1000,
      },
    };
  }

  async applyMigrationsToAllSchemaTenants(): Promise<void> {
    const logAction = 'APPLY-SCHEMA-MIGRATIONS';
    const tenants = await this._masterDb.schemaTenant.findMany({
      where: { isActive: true },
      select: { schemaName: true },
    });

    for (const tenant of tenants) {
      try {
        await execAsync('npx prisma migrate deploy', {
          env: { ...process.env, PRISMA_DATABASE_URL: buildSchemaDatasourceUrl(tenant.schemaName) }, // eslint-disable-line no-restricted-syntax
          timeout: 5 * 60 * 1000,
          maxBuffer: 10 * 1024 * 1024,
        });
        printInfo(this._icon, logAction, tenant.schemaName, '', 'Schema migration completed');
      } catch (error) {
        printError(this._icon, logAction, tenant.schemaName, '', `Schema migration failed: ${String(error)}`);
      }
    }
  }

  async modifyDataForAllSchemaTenants(): Promise<IResponseSchema> {
    const logAction = 'MODIFY-DATA-FOR-ALL-SCHEMA-TENANTS';
    const tenants = await this._masterDb.schemaTenant.findMany({
      where: { isActive: true },
      select: { schemaName: true },
    });

    let successCount = 0;
    let failureCount = 0;

    for (const tenant of tenants) {
      try {
        await schemaPrismaClientManager.withTenantClient(tenant.schemaName, async (tenantDb) => {
          await tenantDb.$transaction(async (tx) => {
            await tx.item.updateMany({
              where: { businessId: 'xxxx' },
              data: { isSold: true },
            });
            await tx.contact.updateMany({
              where: { businessId: 'xxxx' },
              data: { isCustomer: true },
            });
          });
        });
        successCount++;
      } catch (error) {
        failureCount++;
        printError(this._icon, logAction, tenant.schemaName, '', `Schema data modification failed: ${String(error)}`);
      } finally {
        await schemaPrismaClientManager.disconnectTenantClient(tenant.schemaName);
      }
    }

    return {
      status: failureCount === 0,
      message: failureCount === 0 ? 'Schema tenant updates completed successfully' : 'Schema tenant updates completed with failures',
      data: {
        totalTenants: tenants.length,
        successCount,
        failureCount,
      },
    };
  }
}

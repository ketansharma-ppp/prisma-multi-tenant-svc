import { prismaClientManager } from '../../database/prisma.connection.js';
import { ValidationError } from '../../exception-handling/app.exception.js';
import { PG_EntrySource, PG_SyncStatus } from '../../generated/prisma/client.js';
import TenantService from '../../services/tenant.service.js';
import { printInfo } from '../../shared/logger.js';

import type { ICreateTenantDatabaseBody, ISeedTenantDataBody } from '../../interfaces-and-types/multi-db.interface.js';
import type { IResponseSchema } from '../../interfaces-and-types/common.interface.js';
import { SERVICE_CONFIG } from '../../config/service-config.js';

export class MultiDbService {
  private _icon = '🔒';
  private _tenantService = new TenantService();

  private get _masterDb() {
    return prismaClientManager.getMasterClient();
  }

  async createTenantDatabase(input: ICreateTenantDatabaseBody): Promise<IResponseSchema> {
    const logAction = 'CREATE-TENANT-DATABASE';

    const { tenantBusinessName, tenantDbName } = input;
    const normalizedTenantDbName = `${SERVICE_CONFIG.dbNamePrefix}${tenantDbName.toLowerCase().replaceAll(' ', '_')}`;

    const logHelper = `Business Name: ${tenantBusinessName}`;
    printInfo(this._icon, logAction, normalizedTenantDbName, logHelper, 'Initiated');

    const existingTenant = await this._masterDb.tenant.findFirst({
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

    await this._tenantService.createTenant(normalizedTenantDbName);

    await this._masterDb.tenant.create({
      data: {
        dbName: normalizedTenantDbName,
        businessName: tenantBusinessName,
      },
    });

    printInfo(this._icon, logAction, normalizedTenantDbName, logHelper, 'Completed');

    return {
      status: true,
      message: 'Tenant Database Created Successfully',
      data: { tenantDbName: normalizedTenantDbName },
    };
  }

  async seedTenantData(input: ISeedTenantDataBody): Promise<IResponseSchema> {
    const logAction = 'SEED-TENANT-DATA';
    const logHelper = `Tenant ID: ${input.tenantId}, Business ID: ${input.businessId}`;
    printInfo(this._icon, logAction, '', logHelper, 'Initiated');

    const masterData = await this._masterDb.tenant.findFirst({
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
    const tenantDb = await prismaClientManager.getTenantClient(dbName);

    const { businessId } = input;

    const items = [];
    for (let i = 0; i < 1000; i++) {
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
    await tenantDb.item.createMany({ data: items });

    const contacts = [];
    for (let i = 0; i < 1000; i++) {
      contacts.push({
        businessId,
        name: `Test Contact ${i + 1}`,
        isCustomer: i % 2 === 0,
        source: PG_EntrySource.MANUAL,
        syncStatus: PG_SyncStatus.PENDING,
      });
    }
    await tenantDb.contact.createMany({ data: contacts });

    printInfo(this._icon, logAction, dbName, logHelper, 'Completed');

    return {
      status: true,
      message: 'Tenant Data Seeded Successfully',
      data: {
        items: items.length,
        contacts: contacts.length,
      },
    };
  }
}

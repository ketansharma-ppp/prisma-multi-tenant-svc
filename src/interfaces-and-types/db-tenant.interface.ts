export interface ICreateTenantDatabaseBody {
  tenantBusinessName: string;
  tenantDbName: string;
}

export interface ISeedTenantDataBody {
  tenantId: string;
  businessId: string;
}

export interface ICreateTenantSchemaBody {
  tenantBusinessName: string;
  tenantSchemaName: string;
}

export interface ISeedTenantSchemaDataBody {
  tenantId: string;
  businessId: string;
}

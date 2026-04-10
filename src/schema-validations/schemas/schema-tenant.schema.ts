import { ResponseSchema } from '../../constants/common.constants.js';

export const createTenantSchemaSchema = {
  body: {
    type: 'object',
    required: ['tenantBusinessName', 'tenantSchemaName'],
    properties: {
      tenantBusinessName: { type: 'string', minLength: 3, maxLength: 200 },
      tenantSchemaName: { type: 'string', minLength: 5, maxLength: 60 },
    },
    additionalProperties: false,
  },
  response: ResponseSchema,
} as const;

export const seedTenantSchemaDataSchema = {
  body: {
    type: 'object',
    required: ['tenantId', 'businessId'],
    properties: {
      tenantId: { type: 'string', format: 'uuid', minLength: 1 },
      businessId: { type: 'string', minLength: 1 },
    },
    additionalProperties: false,
  },
  response: ResponseSchema,
} as const;

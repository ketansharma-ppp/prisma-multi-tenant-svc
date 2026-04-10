import { errorHandler } from '../../middlewares/error.middleware.js';
import { ResponseSchema } from '../../constants/common.constants.js';
import { createTenantSchemaSchema, seedTenantSchemaDataSchema } from '../../schema-validations/schemas/schema-tenant.schema.js';
import { SchemaTenantService } from '../services/schema-tenant.service.js';

import type { IResponseSchema } from '../../interfaces-and-types/common.interface.js';
import type { ICreateTenantSchemaBody, ISeedTenantSchemaDataBody } from '../../interfaces-and-types/schema-tenant.interface.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

export function schemaTenantRoutes(fastify: FastifyInstance): void {
  const schemaTenantService = new SchemaTenantService();

  const listTenants = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      const result: IResponseSchema = await schemaTenantService.listTenants();
      await reply.send(result);
    } catch (error) {
      errorHandler(error, request, reply);
    }
  };

  const createTenantSchema = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      const result = await schemaTenantService.createTenantSchema(request.body as ICreateTenantSchemaBody);
      await reply.send(result);
    } catch (error) {
      errorHandler(error, request, reply);
    }
  };

  const seedTenantSchemaData = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      const result = await schemaTenantService.seedTenantSchemaData(request.body as ISeedTenantSchemaDataBody);
      await reply.send(result);
    } catch (error) {
      errorHandler(error, request, reply);
    }
  };

  fastify.get('/', { schema: { response: ResponseSchema }, handler: listTenants });
  fastify.post('/', { schema: createTenantSchemaSchema, handler: createTenantSchema });
  fastify.post('/seed-tenant-data', { schema: seedTenantSchemaDataSchema, handler: seedTenantSchemaData });
}

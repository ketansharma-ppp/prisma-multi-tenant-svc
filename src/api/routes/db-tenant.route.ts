import { errorHandler } from '../../middlewares/error.middleware.js';
import { ResponseSchema } from '../../constants/common.constants.js';
import { createTenantDatabaseSchema, seedTenantDataSchema } from '../../schema-validations/schemas/db-tenant.schema.js';
import { DbTenantService } from '../services/db-tenant.service.js';

import type { IResponseSchema } from '../../interfaces-and-types/common.interface.js';
import type { ICreateTenantDatabaseBody, ISeedTenantDataBody } from '../../interfaces-and-types/db-tenant.interface.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

export function dbTenantRoutes(fastify: FastifyInstance): void {
  const dbTenantService = new DbTenantService();

  const listTenants = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      const result: IResponseSchema = await dbTenantService.listTenants();

      await reply.send(result);
    } catch (error) {
      errorHandler(error, request, reply);
    }
  };

  const createTenantDatabase = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      const result = await dbTenantService.createTenantDatabase(request.body as ICreateTenantDatabaseBody);

      await reply.send(result);
    } catch (error) {
      errorHandler(error, request, reply);
    }
  };

  const seedTenantData = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      const result = await dbTenantService.seedTenantData(request.body as ISeedTenantDataBody);

      await reply.send(result);
    } catch (error) {
      errorHandler(error, request, reply);
    }
  };

  // --- Routes --- start ---

  fastify.get('/', { schema: { response: ResponseSchema }, handler: listTenants });
  fastify.post('/', { schema: createTenantDatabaseSchema, handler: createTenantDatabase });
  fastify.post('/seed-tenant-data', { schema: seedTenantDataSchema, handler: seedTenantData });

  // --- Routes --- end ---
}

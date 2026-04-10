import { errorHandler } from '../../middlewares/error.middleware.js';
import { createTenantDatabaseSchema, seedTenantDataSchema } from '../../schema-validations/schemas/multi-db.schema.js';
import { MultiDbService } from '../services/multi-db.service.js';

import type { ICreateTenantDatabaseBody, ISeedTenantDataBody } from '../../interfaces-and-types/multi-db.interface.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

export function multiDbRoutes(fastify: FastifyInstance): void {
  const multiDbService = new MultiDbService();

  const createTenantDatabase = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      const result = await multiDbService.createTenantDatabase(request.body as ICreateTenantDatabaseBody);

      await reply.send(result);
    } catch (error) {
      errorHandler(error, request, reply);
    }
  };

  const seedTenantData = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      const result = await multiDbService.seedTenantData(request.body as ISeedTenantDataBody);

      await reply.send(result);
    } catch (error) {
      errorHandler(error, request, reply);
    }
  };

  // --- Routes --- start ---

  fastify.post('/', { schema: createTenantDatabaseSchema, handler: createTenantDatabase });
  fastify.post('/seed-tenant-data', { schema: seedTenantDataSchema, handler: seedTenantData });

  // --- Routes --- end ---
}

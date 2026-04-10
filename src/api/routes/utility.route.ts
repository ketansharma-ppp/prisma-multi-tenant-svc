import { ResponseSchema } from '../../constants/common.constants.js';
import { prismaClientManager } from '../../database/prisma.connection.js';
import { errorHandler } from '../../middlewares/error.middleware.js';
import TenantService from '../../services/tenant.service.js';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

const dbMetrics = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  try {
    const metrics = prismaClientManager.getMetrics();

    await reply.send({ status: true, message: 'DB metrics fetched successfully', data: metrics });
  } catch (error) {
    errorHandler(error, request, reply);
  }
};

export function utilityRoutes(fastify: FastifyInstance): void {
  const tenantService = new TenantService();

  const tenantMigrate = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      await tenantService.applyMigrationsToAllTenants();

      await reply.send({ status: true, message: 'Migrations applied successfully', data: null });
    } catch (error) {
      errorHandler(error, request, reply);
    }
  };

  const modifyDataForAllTenants = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      const result = await tenantService.modifyDataForAllTenants();

      await reply.send(result);
    } catch (error) {
      errorHandler(error, request, reply);
    }
  };

  // --- Routes --- start ---
  fastify.get('/health-check', {
    schema: {
      response: ResponseSchema,
    },
    handler: () => {
      const metrics = prismaClientManager.getMetrics();

      return { status: true, message: 'Server is healthy', data: metrics };
    },
  });

  fastify.get('/tenant-migrate', { schema: { response: ResponseSchema }, handler: tenantMigrate });
  fastify.get('/db-metrics', { schema: { response: ResponseSchema }, handler: dbMetrics });

  fastify.get('/modify-data-for-all-tenants', { schema: { response: ResponseSchema }, handler: modifyDataForAllTenants });

  // --- Routes --- end ---
}

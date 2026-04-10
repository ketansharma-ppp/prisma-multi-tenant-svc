import { SERVICE_CONFIG } from '../../config/service-config.js';
import { dbTenantRoutes } from './db-tenant.route.js';
import { schemaTenantRoutes } from './schema-tenant.route.js';
import { utilityRoutes } from './utility.route.js';

import type { FastifyInstance } from 'fastify';

export async function registerRoutes(fastify: FastifyInstance): Promise<void> {
  // Register route groups
  await fastify.register(
    async (instance: FastifyInstance): Promise<void> => {
      // Tenant routes
      await instance.register(dbTenantRoutes, { prefix: '/db-tenant' });
      await instance.register(schemaTenantRoutes, { prefix: '/schema-tenant' });

      // Utility routes
      await instance.register(utilityRoutes, { prefix: '/utility' });
    },
    { prefix: SERVICE_CONFIG.apiPrefix },
  );
}

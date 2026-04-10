import { SERVICE_CONFIG } from '../../config/service-config.js';
import { multiDbRoutes } from './multi-db.route.js';
import { utilityRoutes } from './utility.route.js';

import type { FastifyInstance } from 'fastify';

export async function registerRoutes(fastify: FastifyInstance): Promise<void> {
  // Register route groups
  await fastify.register(
    async (instance: FastifyInstance): Promise<void> => {
      // Auth routes
      await instance.register(multiDbRoutes, { prefix: '/multi-db' });

      // Utility routes
      await instance.register(utilityRoutes, { prefix: '/utility' });
    },
    { prefix: SERVICE_CONFIG.apiPrefix },
  );
}

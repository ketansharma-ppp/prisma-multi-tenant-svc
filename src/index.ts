import './sentry-init.js';
import { loadEnvConfig } from './config/process-env.js';
import { SERVICE_CONFIG } from './config/service-config.js';

async function startApplication(): Promise<void> {
  try {
    await loadEnvConfig();

    // Initialize master database connection first - fail fast if DB is unreachable
    const { prismaClientManager } = await import('./database/prisma.connection.js'); // TODO:K
    await prismaClientManager.initializeMasterConnection();

    const { Server: app } = await import('./server.js');

    await app.ready();
    await app.listen({ port: SERVICE_CONFIG.port, host: '0.0.0.0' });
  } catch (error) {
    console.error('❌ Failed to start application:', error);
    process.exit(1);
  }
}

await startApplication();

import FastifyCors from '@fastify/cors';
import * as Sentry from '@sentry/node';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerRoutes } from './api/routes/index.route.js';
import { env } from './config/process-env.js';
import { SERVICE_CONFIG } from './config/service-config.js';
import { prismaClientManager } from './database/prisma-db.connection.js';
import { schemaPrismaClientManager } from './database/prisma-schema.connection.js';
import { errorHandler } from './middlewares/error.middleware.js';
import { logger } from './shared/logger.js';

import type { JsonSchemaToTsProvider } from '@fastify/type-provider-json-schema-to-ts';

class App {
  public fastify: FastifyInstance;

  constructor() {
    this.fastify = Fastify({
      bodyLimit: 5_242_880,
      trustProxy: true,
      connectionTimeout: 30_000,
      requestTimeout: 60_000, // 60 second request timeout to prevent hanging requests
      keepAliveTimeout: 30_000,
      forceCloseConnections: true,
      ajv: {
        customOptions: {
          removeAdditional: false,
          allErrors: true,
          useDefaults: true,
          coerceTypes: true,
        },
      },
    }).withTypeProvider<JsonSchemaToTsProvider>();

    this._setUpConfiguration().catch((error: unknown) => {
      this.fastify.log.error(error);
      process.exit(1);
    });
  }

  private async _setUpConfiguration(): Promise<void> {
    Error.stackTraceLimit = 100;

    // Add error handler (must be before plugins and routes)
    this.fastify.setErrorHandler(errorHandler);

    // Register plugins with enhanced configurations
    await this.fastify.register(FastifyCors, {
      origin: true,
      methods: ['GET', 'PUT', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      credentials: true,
      maxAge: 86_400,
    });

    // Register routes
    await this.fastify.register(registerRoutes);

    logger.info('===========================================');
    logger.info('     🚀 App Configuration initialized      ');
    logger.info('===========================================');
    logger.info(`NODE_ENV: ${env.NODE_ENV} | PORT: ${SERVICE_CONFIG.port.toString()}`);
    logger.info(`LOG_LEVEL: ${SERVICE_CONFIG.logLevel} | API_PREFIX: ${SERVICE_CONFIG.apiPrefix}`);
    logger.info('===========================================');
  }
}

// Process error handlers with Sentry integration
process.on('unhandledRejection', (reason: unknown) => {
  const error = reason instanceof Error ? reason : new Error(String(reason));
  logger.error(`Unhandled Rejection: ${error.message}`);

  Sentry.captureException(error);
  process.exit(1);
});

process.on('uncaughtException', (err: Error) => {
  logger.error(`Uncaught Exception: ${err.message}`);

  Sentry.captureException(err);
  Sentry.flush(2000)
    .finally(() => {
      process.exit(1);
    })
    .catch(() => {
      process.exit(1);
    });
});

const Server = new App().fastify;

// Handle graceful shutdown with duplicate prevention
let isShuttingDown = false;

const shutdown = async (): Promise<void> => {
  if (isShuttingDown) {
    logger.warn('Shutdown already in progress, ignoring...');
    return;
  }

  isShuttingDown = true;
  logger.warn('Shutting down server...');

  const shutdownErrors: Error[] = [];

  // Helper to safely shutdown a service
  const safeShutdown = async (name: string, shutdownFn: () => Promise<void>): Promise<void> => {
    try {
      await shutdownFn();
      logger.info(`✅ ${name} closed`);
    } catch (error_) {
      const error = error_ instanceof Error ? error_ : new Error(String(error_));
      logger.error(`❌ ${name} shutdown failed: ${error.message}`);
      shutdownErrors.push(error);
    }
  };

  // 1. Stop accepting new requests first
  await safeShutdown('HTTP Server', async () => {
    await Server.close();
  });

  // Shutdown all services independently - each continues even if others fail
  await safeShutdown('Prisma connections', async () => {
    await prismaClientManager.disconnectAll();
  });

  await safeShutdown('Schema Prisma connections', async () => {
    await schemaPrismaClientManager.disconnectAll();
  });

  // Report all collected errors to Sentry and properly close
  if (shutdownErrors.length > 0) {
    logger.error(`Shutdown completed with ${String(shutdownErrors.length)} error(s)`);

    for (const error of shutdownErrors) {
      Sentry.captureException(error);
    }

    // close() internally calls flush() and then disables the SDK
    await Sentry.close(2000);
    process.exit(1);
  }

  await Sentry.close(2000);
  logger.warn('Server shut down successfully');
  process.exit(0);
};

const handleShutdown = (signal: string): void => {
  if (isShuttingDown) {
    logger.warn(`Received ${signal} but shutdown already in progress, ignoring...`);
    return;
  }

  logger.warn(`Received ${signal}, initiating graceful shutdown...`);
  shutdown().catch((error: unknown) => {
    logger.error(`Failed to shutdown gracefully: ${String(error)}`);
    process.exit(1);
  });
};

// Register shutdown handlers
process.on('SIGTERM', () => {
  handleShutdown('SIGTERM');
});
process.on('SIGINT', () => {
  handleShutdown('SIGINT');
});

// Handle process exit to ensure cleanup
process.on('exit', (code) => {
  if (code === 0) {
    console.warn(`✅ Process exited cleanly (code: ${String(code)})`);
  } else {
    console.error(`❌ Process exited with error (code: ${String(code)})`);
  }
});

export { Server };

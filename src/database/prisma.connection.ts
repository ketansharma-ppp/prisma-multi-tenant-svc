import { PrismaPg } from '@prisma/adapter-pg';
import { env } from '../config/process-env.js';
import { SERVICE_CONFIG } from '../config/service-config.js';
import { PrismaClient, Prisma } from '../generated/prisma/client.js';
import { logger } from '../shared/logger.js';

interface TenantConnection {
  client: PrismaClient;
  lastUsed: number;
}

type ConnectionLock = Map<string, Promise<PrismaClient>>;

interface ConnectionManagerConfig {
  readonly MAX_CONNECTIONS: number;
  readonly MAX_IDLE_TIME_MS: number;
  readonly CLEANUP_INTERVAL_MS: number;
  readonly QUERY_TIMEOUT_MS: number;
  readonly CONNECTION_TIMEOUT_MS: number;
  readonly LOCK_WAIT_TIMEOUT_MS: number;
}

/**
 * pg Pool configuration for Prisma driver adapter
 * Reference: https://node-postgres.com/apis/pool
 */
const MASTER_POOL_CONFIG = {
  max: 4,
  min: 1,
  connectionTimeoutMillis: 8000,
  idleTimeoutMillis: 20_000,
  maxLifetimeSeconds: 1200,
  allowExitOnIdle: true,
};

const TENANT_POOL_CONFIG = {
  max: 3,
  min: 0,
  connectionTimeoutMillis: 8000,
  idleTimeoutMillis: 20_000,
  maxLifetimeSeconds: 1200,
  allowExitOnIdle: true,
};

const CONNECTION_MANAGER_CONFIG: ConnectionManagerConfig = {
  MAX_CONNECTIONS: 40,
  MAX_IDLE_TIME_MS: 5 * 60 * 1000,
  CLEANUP_INTERVAL_MS: 60 * 1000,
  QUERY_TIMEOUT_MS: 30_000,
  CONNECTION_TIMEOUT_MS: 10_000,
  LOCK_WAIT_TIMEOUT_MS: 10_000,
};

class PrismaClientManager {
  private masterClient: PrismaClient;
  private tenantClients: Map<string, TenantConnection>;
  private readonly config: ConnectionManagerConfig;
  private cleanupTimer: NodeJS.Timeout | undefined;
  private connectionLocks: ConnectionLock;
  private isShuttingDown: boolean;

  constructor() {
    this.connectionLocks = new Map();
    this.isShuttingDown = false;
    this.config = CONNECTION_MANAGER_CONFIG;

    this.masterClient = this._createPrismaClient(SERVICE_CONFIG.masterDbName, env.PRISMA_DATABASE_URL, MASTER_POOL_CONFIG);
    this.tenantClients = new Map();
    this._startCleanupJob();
  }

  private _createPrismaClient(name: string, url: string, poolConfig: typeof MASTER_POOL_CONFIG | typeof TENANT_POOL_CONFIG): PrismaClient {
    try {
      const adapter = new PrismaPg({
        connectionString: url,
        ...poolConfig,
      });

      const client = new PrismaClient({
        adapter,
        log: [{ level: 'error', emit: 'event' }],
        errorFormat: 'minimal',
        transactionOptions: {
          timeout: this.config.QUERY_TIMEOUT_MS,
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        },
      });

      client.$on('error', (error) => {
        logger.error(`❌ Database error in ${name}: ${error.message}`);
      });

      return client;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      logger.error(`❌ Failed to create Prisma client for ${name}: ${errorMessage}`);
      throw new Error(`Failed to create Prisma client for ${name}: ${errorMessage}`);
    }
  }

  private async _probeConnection(client: PrismaClient, name: string): Promise<void> {
    const healthCheckQuery = Prisma.sql`SELECT 1 as health_check`;

    try {
      await this._executeWithTimeout(
        client.$queryRaw(healthCheckQuery),
        this.config.CONNECTION_TIMEOUT_MS,
        `Connection timeout for ${name}`,
      );
      logger.info(`✅ Connected to '${name}' DB`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`❌ Failed to connect to '${name}' DB: ${errorMessage}`);
      throw error;
    }
  }

  private async _executeWithTimeout<T>(promise: Promise<T>, timeoutMs: number, errorMessage: string): Promise<T> {
    let timeoutId: NodeJS.Timeout | undefined;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error(errorMessage));
      }, timeoutMs);
      timeoutId.unref();
    });

    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    }
  }

  getMasterClient(): PrismaClient {
    return this.masterClient;
  }

  async initializeMasterConnection(): Promise<void> {
    await this._probeConnection(this.masterClient, SERVICE_CONFIG.masterDbName);
  }

  async getTenantClient(tenantId: string): Promise<PrismaClient> {
    if (this.isShuttingDown) {
      throw new Error('Connection manager is shutting down');
    }

    if (!tenantId || typeof tenantId !== 'string') {
      throw new Error('Invalid tenantId: must be a non-empty string');
    }

    const trimmedTenantId = tenantId.trim();
    if (trimmedTenantId.length === 0) {
      throw new Error('Invalid tenantId: must be a non-empty string');
    }

    const existingConnection = this.tenantClients.get(trimmedTenantId);
    if (existingConnection) {
      existingConnection.lastUsed = Date.now();
      return existingConnection.client;
    }

    const existingLock = this.connectionLocks.get(trimmedTenantId);
    if (existingLock) {
      return existingLock;
    }

    const connectionPromise = this._createTenantConnection(trimmedTenantId);
    this.connectionLocks.set(trimmedTenantId, connectionPromise);

    try {
      return await connectionPromise;
    } finally {
      this.connectionLocks.delete(trimmedTenantId);
    }
  }

  private async _createTenantConnection(tenantId: string): Promise<PrismaClient> {
    const activeAndPendingConnections = this.tenantClients.size + this.connectionLocks.size;
    if (activeAndPendingConnections > this.config.MAX_CONNECTIONS) {
      await this._evictOldestTenantConnection();
    }

    if (this.tenantClients.size + this.connectionLocks.size > this.config.MAX_CONNECTIONS) {
      throw new Error(
        `Connection pool exhausted: ${this.tenantClients.size}/${this.config.MAX_CONNECTIONS}. Cannot connect tenant ${tenantId}.`,
      );
    }

    const tenantDbUrl = this._buildConnectionUrl(tenantId);

    try {
      const client = this._createPrismaClient(tenantId, tenantDbUrl, TENANT_POOL_CONFIG);
      await this._probeConnection(client, tenantId);

      this.tenantClients.set(tenantId, {
        client,
        lastUsed: Date.now(),
      });

      return client;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`❌ Failed to create tenant client for ${tenantId}: ${errorMessage}`);
      throw new Error(`Failed to create tenant client for ${tenantId}: ${errorMessage}`);
    }
  }

  private async _evictOldestTenantConnection(): Promise<void> {
    if (this.tenantClients.size === 0) return;

    const oldestConnection = [...this.tenantClients.entries()].toSorted(([, a], [, b]) => a.lastUsed - b.lastUsed)[0];
    if (!oldestConnection) return;

    const [tenantId] = oldestConnection;
    await this._disconnectTenant(tenantId);
    logger.warn(`⚠️ Evicted least-recently-used tenant connection: ${tenantId}`);
  }

  async disconnectTenantClient(tenantId: string): Promise<void> {
    await this._disconnectTenant(tenantId);
  }

  getConnectionUtilization(): number {
    const inUse = this.tenantClients.size + this.connectionLocks.size;
    return Math.round((inUse / this.config.MAX_CONNECTIONS) * 100);
  }

  canCreateConnection(): boolean {
    return this.tenantClients.size + this.connectionLocks.size < this.config.MAX_CONNECTIONS;
  }

  hasTenantConnection(tenantId: string): boolean {
    return this.tenantClients.has(tenantId);
  }

  async forceCleanupAllConnections(): Promise<void> {
    const disconnectPromises = [...this.tenantClients.keys()].map((tenantId) => this._disconnectTenant(tenantId));
    await Promise.allSettled(disconnectPromises);
  }

  private async _disconnectTenant(tenantId: string): Promise<void> {
    const connection = this.tenantClients.get(tenantId);
    if (!connection) return;

    this.tenantClients.delete(tenantId);

    try {
      await connection.client.$disconnect();
      logger.info(`🔌 Disconnected tenant DB: ${tenantId}`);
    } catch (error: unknown) {
      logger.error(`❌ Error disconnecting tenant ${tenantId}: ${String(error)}`);
    }
  }

  private async _cleanupInactiveConnections(): Promise<void> {
    const now = Date.now();
    const disconnectPromises: Promise<void>[] = [];

    for (const [tenantId, connection] of this.tenantClients) {
      if (now - connection.lastUsed > this.config.MAX_IDLE_TIME_MS) {
        disconnectPromises.push(this._disconnectTenant(tenantId));
      }
    }

    if (disconnectPromises.length > 0) {
      await Promise.allSettled(disconnectPromises);
    }
  }

  private _buildConnectionUrl(databaseName: string): string {
    const user = encodeURIComponent(env.POSTGRES_USER);
    const password = encodeURIComponent(env.POSTGRES_PASSWORD);
    return `postgresql://${user}:${password}@${env.POSTGRES_HOST}:${env.POSTGRES_PORT}/${databaseName}`;
  }

  private _startCleanupJob(): void {
    this.cleanupTimer = setInterval(() => {
      this._cleanupInactiveConnections().catch((error: unknown) => {
        logger.error(`❌ Cleanup job failed: ${String(error)}`);
      });
    }, this.config.CLEANUP_INTERVAL_MS);

    this.cleanupTimer.unref();
  }

  private _stopCleanupJob(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
  }

  async disconnectAll(): Promise<void> {
    logger.info('🔄 Initiating graceful shutdown of connection manager...');

    try {
      this.isShuttingDown = true;
      this._stopCleanupJob();

      const lockWaitStart = Date.now();
      while (this.connectionLocks.size > 0 && Date.now() - lockWaitStart < this.config.LOCK_WAIT_TIMEOUT_MS) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }

      await this.masterClient.$disconnect();

      const disconnectPromises = [...this.tenantClients.keys()].map((tenantId) => this._disconnectTenant(tenantId));
      await Promise.allSettled(disconnectPromises);

      logger.info('✅ All database connections closed successfully');
    } catch (error: unknown) {
      logger.error(`❌ Error during disconnectAll: ${String(error)}`);
      throw error;
    }
  }

  getMetrics(): {
    version: string;
    environment: string;
    totalConnections: number;
    maxConnections: number;
    utilizationPercent: number;
    healthStatus: 'healthy' | 'warning' | 'critical';
    pendingConnections: number;
    isShuttingDown: boolean;
  } {
    const inUse = this.tenantClients.size + this.connectionLocks.size;
    const utilizationPercent = Math.round((inUse / this.config.MAX_CONNECTIONS) * 100);

    let healthStatus: 'healthy' | 'warning' | 'critical' = 'healthy';
    if (utilizationPercent >= 90) healthStatus = 'critical';
    else if (utilizationPercent >= 70) healthStatus = 'warning';

    return {
      version: '7.7.0',
      environment: env.NODE_ENV,
      totalConnections: inUse,
      maxConnections: this.config.MAX_CONNECTIONS,
      utilizationPercent,
      healthStatus,
      pendingConnections: this.connectionLocks.size,
      isShuttingDown: this.isShuttingDown,
    };
  }
}

export const prismaClientManager = new PrismaClientManager();

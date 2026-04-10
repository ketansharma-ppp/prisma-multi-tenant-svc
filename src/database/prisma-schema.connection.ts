import { PrismaPg } from '@prisma/adapter-pg';
import { env } from '../config/process-env.js';
import { SERVICE_CONFIG } from '../config/service-config.js';
import { DEFAULT_POSTGRES_SCHEMA, buildMasterDatabaseUrl, buildSchemaDatasourceUrl } from './tenant-storage.util.js';
import { PrismaClient, Prisma } from '../generated/prisma/client.js';
import { logger } from '../shared/logger.js';

interface SchemaConnection {
  client: PrismaClient;
  lastUsed: number;
  activeOperations: number;
  pendingDisconnect: boolean;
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

const MASTER_POOL_CONFIG = {
  max: 4,
  min: 1,
  connectionTimeoutMillis: 8000,
  idleTimeoutMillis: 20_000,
  maxLifetimeSeconds: 1200,
  allowExitOnIdle: true,
} as const;

const SCHEMA_POOL_CONFIG = {
  max: 3,
  min: 0,
  connectionTimeoutMillis: 8000,
  idleTimeoutMillis: 20_000,
  maxLifetimeSeconds: 1200,
  allowExitOnIdle: true,
} as const;

const CONNECTION_MANAGER_CONFIG: ConnectionManagerConfig = {
  MAX_CONNECTIONS: 40,
  MAX_IDLE_TIME_MS: 5 * 60 * 1000,
  CLEANUP_INTERVAL_MS: 60 * 1000,
  QUERY_TIMEOUT_MS: 30_000,
  CONNECTION_TIMEOUT_MS: 10_000,
  LOCK_WAIT_TIMEOUT_MS: 10_000,
};

class SchemaPrismaClientManager {
  private masterClient: PrismaClient;
  private schemaClients: Map<string, SchemaConnection>;
  private readonly config: ConnectionManagerConfig;
  private cleanupTimer: NodeJS.Timeout | undefined;
  private connectionLocks: ConnectionLock;
  private isShuttingDown: boolean;

  constructor() {
    this.connectionLocks = new Map();
    this.isShuttingDown = false;
    this.config = CONNECTION_MANAGER_CONFIG;

    this.masterClient = this._createPrismaClient(
      SERVICE_CONFIG.masterDbName,
      buildMasterDatabaseUrl(DEFAULT_POSTGRES_SCHEMA),
      MASTER_POOL_CONFIG,
      DEFAULT_POSTGRES_SCHEMA,
    );
    this.schemaClients = new Map();
    this._startCleanupJob();
  }

  private _createPrismaClient(
    name: string,
    url: string,
    poolConfig: typeof MASTER_POOL_CONFIG | typeof SCHEMA_POOL_CONFIG,
    schema?: string,
  ): PrismaClient {
    const adapter = new PrismaPg(
      {
        connectionString: url,
        ...poolConfig,
      },
      schema
        ? {
            // Driver adapters do not honor ?schema=... from the URL by themselves.
            schema,
          }
        : undefined,
    );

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
      logger.error(`❌ Schema database error in ${name}: ${error.message}`);
    });

    return client;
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

  private async _probeConnection(client: PrismaClient, name: string): Promise<void> {
    const healthCheckQuery = Prisma.sql`SELECT 1 as health_check`;

    await this._executeWithTimeout(
      client.$queryRaw(healthCheckQuery),
      this.config.CONNECTION_TIMEOUT_MS,
      `Connection timeout for schema ${name}`,
    );
    logger.info(`✅ Connected to schema '${name}' DB context`);
  }

  getMasterClient(): PrismaClient {
    return this.masterClient;
  }

  async initializeMasterConnection(): Promise<void> {
    await this._probeConnection(this.masterClient, SERVICE_CONFIG.masterDbName);
  }

  async getTenantClient(schemaName: string): Promise<PrismaClient> {
    if (this.isShuttingDown) {
      throw new Error('Schema connection manager is shutting down');
    }

    const trimmedSchemaName = schemaName.trim();
    if (trimmedSchemaName.length === 0) {
      throw new Error('Invalid schemaName: must be a non-empty string');
    }

    const existingConnection = this.schemaClients.get(trimmedSchemaName);
    if (existingConnection) {
      existingConnection.lastUsed = Date.now();
      return existingConnection.client;
    }

    const existingLock = this.connectionLocks.get(trimmedSchemaName);
    if (existingLock) {
      return existingLock;
    }

    const connectionPromise = this._createSchemaConnection(trimmedSchemaName);
    this.connectionLocks.set(trimmedSchemaName, connectionPromise);

    try {
      return await connectionPromise;
    } finally {
      this.connectionLocks.delete(trimmedSchemaName);
    }
  }

  private async _createSchemaConnection(schemaName: string): Promise<PrismaClient> {
    const activeAndPendingConnections = this.schemaClients.size + this.connectionLocks.size;
    if (activeAndPendingConnections >= this.config.MAX_CONNECTIONS) {
      await this._evictOldestSchemaConnection();
    }

    if (this.schemaClients.size + this.connectionLocks.size >= this.config.MAX_CONNECTIONS) {
      throw new Error(`Schema connection pool exhausted. Cannot connect schema ${schemaName}.`);
    }

    const schemaUrl = buildSchemaDatasourceUrl(schemaName);
    const client = this._createPrismaClient(schemaName, schemaUrl, SCHEMA_POOL_CONFIG, schemaName);
    await this._probeConnection(client, schemaName);

    this.schemaClients.set(schemaName, {
      client,
      lastUsed: Date.now(),
      activeOperations: 0,
      pendingDisconnect: false,
    });

    return client;
  }

  async withTenantClient<T>(schemaName: string, operation: (client: PrismaClient) => Promise<T>): Promise<T> {
    const client = await this.getTenantClient(schemaName);
    this._markSchemaOperationStart(schemaName);

    try {
      return await operation(client);
    } finally {
      await this._markSchemaOperationComplete(schemaName);
    }
  }

  async disconnectTenantClient(schemaName: string): Promise<void> {
    const connection = this.schemaClients.get(schemaName);
    if (!connection) return;

    if (connection.activeOperations > 0) {
      connection.pendingDisconnect = true;
      return;
    }

    await this._disconnectSchema(schemaName);
  }

  private async _evictOldestSchemaConnection(): Promise<void> {
    if (this.schemaClients.size === 0) return;

    const oldestConnection = [...this.schemaClients.entries()]
      .filter(([, connection]) => connection.activeOperations === 0)
      .toSorted(([, a], [, b]) => a.lastUsed - b.lastUsed)[0];
    if (!oldestConnection) return;

    const [schemaName] = oldestConnection;
    await this._disconnectSchema(schemaName);
    logger.warn(`⚠️ Evicted least-recently-used schema connection: ${schemaName}`);
  }

  private async _disconnectSchema(schemaName: string): Promise<void> {
    const connection = this.schemaClients.get(schemaName);
    if (!connection) return;
    if (connection.activeOperations > 0) {
      connection.pendingDisconnect = true;
      return;
    }

    this.schemaClients.delete(schemaName);
    await connection.client.$disconnect();
    logger.info(`🔌 Disconnected tenant schema DB context: ${schemaName}`);
  }

  private _startCleanupJob(): void {
    this.cleanupTimer = setInterval(() => {
      this._cleanupInactiveConnections().catch((error: unknown) => {
        logger.error(`❌ Schema cleanup job failed: ${String(error)}`);
      });
    }, this.config.CLEANUP_INTERVAL_MS);

    this.cleanupTimer.unref();
  }

  private async _cleanupInactiveConnections(): Promise<void> {
    const now = Date.now();
    const disconnectPromises: Promise<void>[] = [];

    for (const [schemaName, connection] of this.schemaClients) {
      if (connection.activeOperations === 0 && now - connection.lastUsed > this.config.MAX_IDLE_TIME_MS) {
        disconnectPromises.push(this._disconnectSchema(schemaName));
      }
    }

    if (disconnectPromises.length > 0) {
      await Promise.allSettled(disconnectPromises);
    }
  }

  private _stopCleanupJob(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
  }

  private _markSchemaOperationStart(schemaName: string): void {
    const connection = this.schemaClients.get(schemaName);
    if (!connection) {
      throw new Error(`Schema connection not found for ${schemaName}`);
    }

    connection.activeOperations++;
    connection.lastUsed = Date.now();
  }

  private async _markSchemaOperationComplete(schemaName: string): Promise<void> {
    const connection = this.schemaClients.get(schemaName);
    if (!connection) {
      return;
    }

    connection.activeOperations = Math.max(0, connection.activeOperations - 1);
    connection.lastUsed = Date.now();

    if (connection.activeOperations === 0 && connection.pendingDisconnect) {
      await this._disconnectSchema(schemaName);
    }
  }

  async disconnectAll(): Promise<void> {
    this.isShuttingDown = true;
    this._stopCleanupJob();

    const lockWaitStart = Date.now();
    while (this.connectionLocks.size > 0 && Date.now() - lockWaitStart < this.config.LOCK_WAIT_TIMEOUT_MS) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    await this.masterClient.$disconnect();

    const disconnectPromises = [...this.schemaClients.keys()].map(async (schemaName) => {
      const connection = this.schemaClients.get(schemaName);
      if (connection) {
        connection.pendingDisconnect = true;
      }
      await this._disconnectSchema(schemaName);
    });
    await Promise.allSettled(disconnectPromises);
  }

  getMetrics(): {
    version: string;
    environment: string;
    totalTenantClientSlotsUsed: number;
    maxTenantClients: number;
    utilizationPercent: number;
    healthStatus: 'healthy' | 'warning' | 'critical';
    pendingConnections: number;
    isShuttingDown: boolean;
    activeTenantClients: number;
    activeTenantOperations: number;
    pendingDisconnects: number;
    tenancyMode: 'schema';
    tenantPool: {
      max: number;
      min: number;
      idleTimeoutMillis: number;
      connectionTimeoutMillis: number;
      maxLifetimeSeconds: number;
    };
    masterPool: {
      max: number;
      min: number;
      idleTimeoutMillis: number;
      connectionTimeoutMillis: number;
      maxLifetimeSeconds: number;
    };
    estimatedMaxPostgresConnections: number;
    estimatedPostgresConnectionsInUseUpperBound: number;
    activeTenantDatabases: string[];
  } {
    const inUse = this.schemaClients.size + this.connectionLocks.size;
    const utilizationPercent = Math.round((inUse / this.config.MAX_CONNECTIONS) * 100);
    const activeTenantOperations = [...this.schemaClients.values()].reduce((total, connection) => total + connection.activeOperations, 0);
    const pendingDisconnects = [...this.schemaClients.values()].filter((connection) => connection.pendingDisconnect).length;

    let healthStatus: 'healthy' | 'warning' | 'critical' = 'healthy';
    if (utilizationPercent >= 90) healthStatus = 'critical';
    else if (utilizationPercent >= 70) healthStatus = 'warning';

    return {
      version: '7.7.0',
      environment: env.NODE_ENV,
      totalTenantClientSlotsUsed: inUse,
      maxTenantClients: this.config.MAX_CONNECTIONS,
      utilizationPercent,
      healthStatus,
      pendingConnections: this.connectionLocks.size,
      isShuttingDown: this.isShuttingDown,
      activeTenantClients: this.schemaClients.size,
      activeTenantOperations,
      pendingDisconnects,
      tenancyMode: 'schema',
      tenantPool: {
        max: SCHEMA_POOL_CONFIG.max,
        min: SCHEMA_POOL_CONFIG.min,
        idleTimeoutMillis: SCHEMA_POOL_CONFIG.idleTimeoutMillis,
        connectionTimeoutMillis: SCHEMA_POOL_CONFIG.connectionTimeoutMillis,
        maxLifetimeSeconds: SCHEMA_POOL_CONFIG.maxLifetimeSeconds,
      },
      masterPool: {
        max: MASTER_POOL_CONFIG.max,
        min: MASTER_POOL_CONFIG.min,
        idleTimeoutMillis: MASTER_POOL_CONFIG.idleTimeoutMillis,
        connectionTimeoutMillis: MASTER_POOL_CONFIG.connectionTimeoutMillis,
        maxLifetimeSeconds: MASTER_POOL_CONFIG.maxLifetimeSeconds,
      },
      estimatedMaxPostgresConnections: MASTER_POOL_CONFIG.max + this.config.MAX_CONNECTIONS * SCHEMA_POOL_CONFIG.max,
      estimatedPostgresConnectionsInUseUpperBound: MASTER_POOL_CONFIG.max + inUse * SCHEMA_POOL_CONFIG.max,
      activeTenantDatabases: [...this.schemaClients.keys()].toSorted(),
    };
  }
}

export const schemaPrismaClientManager = new SchemaPrismaClientManager();

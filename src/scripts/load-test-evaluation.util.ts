export interface LoadTestMetricsSnapshot {
  recordedAt: string;
  tenancyMode: 'database' | 'schema';
  utilizationPercent: number;
  healthStatus: 'healthy' | 'warning' | 'critical';
  totalTenantClientSlotsUsed: number;
  maxTenantClients: number;
  activeTenantClients: number;
  activeTenantOperations: number;
  pendingConnections: number;
  pendingDisconnects: number;
  estimatedPostgresConnectionsInUseUpperBound: number;
  estimatedMaxPostgresConnections: number;
  activeTenantDatabases: string[];
}

export interface PostDisconnectMetrics {
  activeTenantClients: number;
  activeTenantOperations: number;
  pendingConnections: number;
  pendingDisconnects: number;
  totalTenantClientSlotsUsed: number;
}

export interface LoadTestHealthEvaluation {
  peakUtilizationPercent: number;
  peakEstimatedPostgresConnections: number;
  warningSampleCount: number;
  criticalSampleCount: number;
  failures: string[];
}

export function evaluateLoadTestHealth(
  metricsSnapshots: readonly LoadTestMetricsSnapshot[],
  postDisconnectMetrics: PostDisconnectMetrics,
): LoadTestHealthEvaluation {
  const peakUtilizationPercent = Math.max(...metricsSnapshots.map((snapshot) => snapshot.utilizationPercent), 0);
  const peakEstimatedPostgresConnections = Math.max(
    ...metricsSnapshots.map((snapshot) => snapshot.estimatedPostgresConnectionsInUseUpperBound),
    0,
  );
  const warningSampleCount = metricsSnapshots.filter((snapshot) => snapshot.healthStatus === 'warning').length;
  const criticalSampleCount = metricsSnapshots.filter((snapshot) => snapshot.healthStatus === 'critical').length;
  const latestSnapshot = metricsSnapshots.at(-1);
  const failures: string[] = [];

  if (metricsSnapshots.length === 0) {
    failures.push('No connection metrics were captured during the load test.');
  }

  if (criticalSampleCount > 0) {
    failures.push(`Connection pool entered critical health ${String(criticalSampleCount)} time(s) during the run.`);
  }

  if (latestSnapshot && latestSnapshot.pendingConnections > 0) {
    failures.push(`Load test ended with ${String(latestSnapshot.pendingConnections)} pending connection(s).`);
  }

  if (latestSnapshot && latestSnapshot.pendingDisconnects > 0) {
    failures.push(`Load test ended with ${String(latestSnapshot.pendingDisconnects)} pending disconnect(s).`);
  }

  if (latestSnapshot && latestSnapshot.activeTenantOperations > 0) {
    failures.push(`Load test ended with ${String(latestSnapshot.activeTenantOperations)} active tenant operation(s).`);
  }

  if (postDisconnectMetrics.totalTenantClientSlotsUsed > 0) {
    failures.push(
      `Connection manager retained ${String(postDisconnectMetrics.totalTenantClientSlotsUsed)} client slot(s) after disconnectAll().`,
    );
  }

  if (postDisconnectMetrics.activeTenantClients > 0) {
    failures.push(
      `Connection manager retained ${String(postDisconnectMetrics.activeTenantClients)} active tenant client(s) after disconnectAll().`,
    );
  }

  if (postDisconnectMetrics.activeTenantOperations > 0) {
    failures.push(
      `Connection manager retained ${String(postDisconnectMetrics.activeTenantOperations)} active tenant operation(s) after disconnectAll().`,
    );
  }

  if (postDisconnectMetrics.pendingConnections > 0) {
    failures.push(
      `Connection manager still had ${String(postDisconnectMetrics.pendingConnections)} pending connection(s) after disconnectAll().`,
    );
  }

  if (postDisconnectMetrics.pendingDisconnects > 0) {
    failures.push(
      `Connection manager still had ${String(postDisconnectMetrics.pendingDisconnects)} pending disconnect(s) after disconnectAll().`,
    );
  }

  return {
    peakUtilizationPercent,
    peakEstimatedPostgresConnections,
    warningSampleCount,
    criticalSampleCount,
    failures,
  };
}

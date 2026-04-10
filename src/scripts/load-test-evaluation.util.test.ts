import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateLoadTestHealth } from './load-test-evaluation.util.js';

import type { LoadTestMetricsSnapshot, PostDisconnectMetrics } from './load-test-evaluation.util.js';

function buildSnapshot(overrides: Partial<LoadTestMetricsSnapshot> = {}): LoadTestMetricsSnapshot {
  return {
    recordedAt: new Date().toISOString(),
    tenancyMode: 'database',
    utilizationPercent: 45,
    healthStatus: 'healthy',
    totalTenantClientSlotsUsed: 3,
    maxTenantClients: 40,
    activeTenantClients: 3,
    activeTenantOperations: 0,
    pendingConnections: 0,
    pendingDisconnects: 0,
    estimatedPostgresConnectionsInUseUpperBound: 13,
    estimatedMaxPostgresConnections: 124,
    activeTenantDatabases: ['tenant_a', 'tenant_b', 'tenant_c'],
    ...overrides,
  };
}

function buildPostDisconnectMetrics(overrides: Partial<PostDisconnectMetrics> = {}): PostDisconnectMetrics {
  return {
    activeTenantClients: 0,
    activeTenantOperations: 0,
    pendingConnections: 0,
    pendingDisconnects: 0,
    totalTenantClientSlotsUsed: 0,
    ...overrides,
  };
}

test('evaluateLoadTestHealth passes healthy runs without failures', () => {
  const result = evaluateLoadTestHealth(
    [buildSnapshot(), buildSnapshot({ utilizationPercent: 62 }), buildSnapshot({ utilizationPercent: 68 })],
    buildPostDisconnectMetrics(),
  );

  assert.equal(result.peakUtilizationPercent, 68);
  assert.equal(result.criticalSampleCount, 0);
  assert.equal(result.warningSampleCount, 0);
  assert.deepEqual(result.failures, []);
});

test('evaluateLoadTestHealth reports critical health and leaked connections', () => {
  const result = evaluateLoadTestHealth(
    [
      buildSnapshot({ utilizationPercent: 72, healthStatus: 'warning' }),
      buildSnapshot({
        utilizationPercent: 95,
        healthStatus: 'critical',
        pendingConnections: 2,
        pendingDisconnects: 1,
        activeTenantOperations: 4,
      }),
    ],
    buildPostDisconnectMetrics({
      totalTenantClientSlotsUsed: 2,
      activeTenantClients: 2,
      activeTenantOperations: 1,
      pendingConnections: 1,
      pendingDisconnects: 1,
    }),
  );

  assert.equal(result.peakUtilizationPercent, 95);
  assert.equal(result.warningSampleCount, 1);
  assert.equal(result.criticalSampleCount, 1);
  assert.equal(result.failures.length, 9);
  assert.match(result.failures.join('\n'), /critical health/);
  assert.match(result.failures.join('\n'), /pending connection/);
  assert.match(result.failures.join('\n'), /after disconnectAll/);
});

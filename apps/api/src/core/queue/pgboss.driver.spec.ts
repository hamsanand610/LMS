import { describe, expect, it, vi, beforeEach } from 'vitest';

const mockCreateQueue = vi.fn().mockResolvedValue(undefined);
const mockUpdateQueue = vi.fn().mockResolvedValue(undefined);
const mockStart = vi.fn().mockResolvedValue(undefined);
const mockStop = vi.fn().mockResolvedValue(undefined);
const mockOn = vi.fn();
const mockPgBossConstructor = vi.fn();

vi.mock('pg-boss', () => ({
  PgBoss: class MockPgBoss {
    constructor(options: unknown) {
      mockPgBossConstructor(options);
    }
    on = mockOn;
    start = mockStart;
    stop = mockStop;
    createQueue = mockCreateQueue;
    updateQueue = mockUpdateQueue;
  },
}));

import {
  COMPLETED_JOB_RETENTION_SECONDS,
  PG_BOSS_POOL_MAX,
  PgBossQueueDriver,
} from './pgboss.driver.js';

describe('PgBossQueueDriver', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('caps the pg-boss connection pool to 4 and sets 2-day completed-job retention by default', () => {
    const driver = new PgBossQueueDriver('postgresql://user:pass@localhost:5432/lms');

    expect(driver.poolMax).toBe(4);
    expect(driver.completedJobRetentionSeconds).toBe(172_800);
    expect(mockPgBossConstructor).toHaveBeenCalledWith({
      connectionString: 'postgresql://user:pass@localhost:5432/lms',
      schema: 'pgboss',
      max: PG_BOSS_POOL_MAX,
    });
  });

  it('applies deleteAfterSeconds on both createQueue and updateQueue without altering pending retention', async () => {
    const driver = new PgBossQueueDriver('postgresql://user:pass@localhost:5432/lms');

    await driver.ensureQueue('ai.usage.rollup');
    await driver.ensureQueue('ai.usage.rollup');

    expect(mockCreateQueue).toHaveBeenCalledTimes(1);
    expect(mockCreateQueue).toHaveBeenCalledWith('ai.usage.rollup', {
      deleteAfterSeconds: COMPLETED_JOB_RETENTION_SECONDS,
    });
    expect(mockUpdateQueue).toHaveBeenCalledTimes(1);
    expect(mockUpdateQueue).toHaveBeenCalledWith('ai.usage.rollup', {
      deleteAfterSeconds: COMPLETED_JOB_RETENTION_SECONDS,
    });
  });
});

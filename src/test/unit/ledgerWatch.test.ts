import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LedgerWatch } from '../../state/ledgerWatch';

describe('LedgerWatch', () => {
  let fire: () => void;
  let stopped: boolean;
  let busy: boolean;
  let changes: number;
  let watch: LedgerWatch;

  beforeEach(() => {
    vi.useFakeTimers();
    stopped = false;
    busy = false;
    changes = 0;
    watch = new LedgerWatch({
      subscribe: (onEvent) => {
        fire = onEvent;
        return () => {
          stopped = true;
        };
      },
      onLedgerChanged: () => {
        changes += 1;
      },
      isBusy: () => busy,
      debounceMs: 100,
    });
  });

  afterEach(() => {
    watch.dispose();
    vi.useRealTimers();
  });

  it("ignores the extension's own ledger write reported after the queue drains", () => {
    watch.ownWriteFinished();
    fire();
    vi.advanceTimersByTime(200);
    expect(changes).toBe(0);
    vi.advanceTimersByTime(1500);
    fire();
    vi.advanceTimersByTime(100);
    expect(changes).toBe(1);
  });

  it('drops a pending refresh when the extension has just refreshed after its own write', () => {
    fire();
    watch.ownWriteFinished();
    vi.advanceTimersByTime(200);
    expect(changes).toBe(0);
  });

  it('refreshes once after a burst of ledger writes settles', () => {
    fire();
    fire();
    vi.advanceTimersByTime(50);
    fire();
    expect(changes).toBe(0);
    vi.advanceTimersByTime(100);
    expect(changes).toBe(1);
  });

  it("ignores the extension's own writes, which refresh when the queue drains", () => {
    busy = true;
    fire();
    vi.advanceTimersByTime(200);
    expect(changes).toBe(0);
  });

  it('drops a pending refresh when a write starts during the wait', () => {
    fire();
    busy = true;
    vi.advanceTimersByTime(200);
    expect(changes).toBe(0);
  });

  it('stops watching and drops pending work on dispose', () => {
    fire();
    watch.dispose();
    vi.advanceTimersByTime(200);
    expect(changes).toBe(0);
    expect(stopped).toBe(true);
  });
});

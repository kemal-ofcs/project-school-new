import { describe, expect, test } from "bun:test";
import {
  SYNC_COMPLETED_EVENT,
  SYNC_FAILED_EVENT,
} from "@/lib/gateways/sync-status";
import { createConnectivityStore } from "./useOnlineStatus";

function createHarness(options?: {
  navigatorOnline?: boolean;
  visible?: boolean;
  initialReachable?: boolean;
}) {
  let reachable = options?.initialReachable ?? true;
  let navigatorOnline = options?.navigatorOnline ?? true;
  let visible = options?.visible ?? true;
  let nowMs = 10_000;
  let nextTimerId = 1;
  let reconnectCalls = 0;
  let probeCalls = 0;

  const timers = new Map<number, () => void>();
  const listeners = new Map<string, Set<(event?: Event) => void>>();
  let resolver: ((value: boolean) => void) | null = null;
  let deferProbes = false;

  const store = createConnectivityStore({
    checkConnectivity: () => {
      probeCalls += 1;
      if (deferProbes) {
        return new Promise<boolean>((resolve) => {
          resolver = resolve;
        });
      }
      return Promise.resolve(reachable);
    },
    getNavigatorOnline: () => navigatorOnline,
    isVisible: () => visible,
    now: () => nowMs,
    setTimer: (fn) => {
      const id = nextTimerId++;
      timers.set(id, fn);
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: (id) => {
      timers.delete(id as unknown as number);
    },
    addEventListener: (target, type, handler) => {
      const key = `${target}:${type}`;
      const set = listeners.get(key) ?? new Set();
      set.add(handler);
      listeners.set(key, set);
    },
    removeEventListener: (target, type, handler) => {
      const key = `${target}:${type}`;
      listeners.get(key)?.delete(handler);
    },
    onReconnect: () => {
      reconnectCalls += 1;
    },
  });

  const emit = (target: "window" | "document", type: string, event?: Event) => {
    const key = `${target}:${type}`;
    for (const handler of listeners.get(key) ?? []) {
      handler(event);
    }
  };

  return {
    store,
    emit,
    setReachable: (value: boolean) => {
      reachable = value;
    },
    setNavigatorOnline: (value: boolean) => {
      navigatorOnline = value;
    },
    setVisible: (value: boolean) => {
      visible = value;
    },
    advanceMs: (ms: number) => {
      nowMs += ms;
    },
    setDeferProbes: (value: boolean) => {
      deferProbes = value;
    },
    resolveDeferred: (value: boolean) => {
      resolver?.(value);
      resolver = null;
    },
    getProbeCalls: () => probeCalls,
    getReconnectCalls: () => reconnectCalls,
    getTimerCount: () => timers.size,
    getListenerCount: () =>
      [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
}

const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("useOnlineStatus connectivity store", () => {
  test("flips to false when probe fails even if navigator.onLine is true", async () => {
    const h = createHarness({ navigatorOnline: true, initialReachable: false });
    let notifications = 0;
    const unsub = h.store.subscribe(() => {
      notifications += 1;
    });

    await flushMicrotasks();

    expect(h.getProbeCalls()).toBe(1);
    expect(h.store.getSnapshot()).toBe(false);
    expect(notifications).toBe(1);
    unsub();
  });

  test("offline event flips immediately to false without waiting for probe", async () => {
    const h = createHarness({ navigatorOnline: true, initialReachable: true });
    const unsub = h.store.subscribe(() => undefined);
    await flushMicrotasks();
    expect(h.store.getSnapshot()).toBe(true);

    h.emit("window", "offline");
    expect(h.store.getSnapshot()).toBe(false);
    unsub();
  });

  test("online event probes before flipping to true and calls onReconnect on recovery", async () => {
    const h = createHarness({ navigatorOnline: true, initialReachable: false });
    const unsub = h.store.subscribe(() => undefined);
    await flushMicrotasks();
    expect(h.store.getSnapshot()).toBe(false);

    // Browser fires 'online' while server is still unreachable -> stays false.
    h.emit("window", "online");
    await flushMicrotasks();
    expect(h.store.getSnapshot()).toBe(false);
    expect(h.getReconnectCalls()).toBe(0);

    // Server becomes reachable and browser fires 'online' -> flips true + reconnect callback.
    h.setReachable(true);
    h.emit("window", "online");
    await flushMicrotasks();
    expect(h.store.getSnapshot()).toBe(true);
    expect(h.getReconnectCalls()).toBe(1);
    unsub();
  });

  test("SYNC_COMPLETED_EVENT with localMode=true sets false; normal sync sets true", async () => {
    const h = createHarness({ navigatorOnline: true, initialReachable: true });
    const unsub = h.store.subscribe(() => undefined);
    await flushMicrotasks();
    expect(h.store.getSnapshot()).toBe(true);

    h.emit(
      "window",
      SYNC_COMPLETED_EVENT,
      new CustomEvent(SYNC_COMPLETED_EVENT, { detail: { localMode: true } }),
    );
    expect(h.store.getSnapshot()).toBe(false);

    h.emit(
      "window",
      SYNC_COMPLETED_EVENT,
      new CustomEvent(SYNC_COMPLETED_EVENT, { detail: { localMode: false } }),
    );
    expect(h.store.getSnapshot()).toBe(true);
    expect(h.getReconnectCalls()).toBe(1);
    unsub();
  });

  test("SYNC_FAILED_EVENT triggers re-probe and transitions to false when unreachable", async () => {
    const h = createHarness({ navigatorOnline: true, initialReachable: true });
    const unsub = h.store.subscribe(() => undefined);
    await flushMicrotasks();
    expect(h.store.getSnapshot()).toBe(true);

    h.setReachable(false);
    h.advanceMs(2_500);
    h.emit("window", SYNC_FAILED_EVENT);
    await flushMicrotasks();
    expect(h.store.getSnapshot()).toBe(false);

    // If probe succeeds, stays true.
    h.setReachable(true);
    h.advanceMs(2_500);
    h.emit("window", "online");
    await flushMicrotasks();
    expect(h.store.getSnapshot()).toBe(true);

    h.advanceMs(2_500);
    h.emit("window", SYNC_FAILED_EVENT);
    await flushMicrotasks();
    expect(h.store.getSnapshot()).toBe(true);
    unsub();
  });

  test("deduplicates concurrent probes and cleans up listeners/timers on last unsubscribe", async () => {
    const h = createHarness({ navigatorOnline: true, initialReachable: true });
    h.setDeferProbes(true);

    const unsub1 = h.store.subscribe(() => undefined);
    const unsub2 = h.store.subscribe(() => undefined);
    expect(h.getProbeCalls()).toBe(1);

    h.emit("window", "online");
    h.emit("window", "focus");
    expect(h.getProbeCalls()).toBe(1);

    h.resolveDeferred(true);
    await flushMicrotasks();

    expect(h.getListenerCount()).toBeGreaterThan(0);
    expect(h.getTimerCount()).toBe(1);

    unsub1();
    expect(h.getListenerCount()).toBeGreaterThan(0);

    unsub2();
    expect(h.getListenerCount()).toBe(0);
    expect(h.getTimerCount()).toBe(0);
  });
});

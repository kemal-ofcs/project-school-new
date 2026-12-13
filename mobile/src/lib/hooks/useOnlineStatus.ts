"use client";

import { useSyncExternalStore } from "react";
import {
  checkConnectivity,
  requestSyncNow,
  SYNC_COMPLETED_EVENT,
  SYNC_FAILED_EVENT,
  type SyncStatus,
} from "@/lib/gateways/sync-status";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";

const ONLINE_POLL_INTERVAL_MS = 30_000;
const OFFLINE_POLL_INTERVAL_MS = 15_000;
const FOCUS_THROTTLE_MS = 3_000;
const SYNC_FAILED_THROTTLE_MS = 2_000;

export interface ConnectivityDeps {
  checkConnectivity: () => Promise<boolean>;
  getNavigatorOnline?: () => boolean;
  isVisible?: () => boolean;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
  addEventListener?: (
    target: "window" | "document",
    type: string,
    handler: (event?: Event) => void,
  ) => void;
  removeEventListener?: (
    target: "window" | "document",
    type: string,
    handler: (event?: Event) => void,
  ) => void;
  onReconnect?: () => void;
}

export function createConnectivityStore(deps: ConnectivityDeps) {
  const getNavigatorOnline =
    deps.getNavigatorOnline ??
    (() =>
      typeof navigator !== "undefined" ? navigator.onLine !== false : true);
  const isVisible =
    deps.isVisible ??
    (() =>
      typeof document === "undefined" ||
      document.visibilityState === "visible");
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id));
  const addListener =
    deps.addEventListener ??
    ((target, type, handler) => {
      if (target === "window" && typeof window !== "undefined") {
        window.addEventListener(type, handler);
      } else if (target === "document" && typeof document !== "undefined") {
        document.addEventListener(type, handler);
      }
    });
  const removeListener =
    deps.removeEventListener ??
    ((target, type, handler) => {
      if (target === "window" && typeof window !== "undefined") {
        window.removeEventListener(type, handler);
      } else if (target === "document" && typeof document !== "undefined") {
        document.removeEventListener(type, handler);
      }
    });

  let online = getNavigatorOnline();
  let active = false;
  let runEpoch = 0;
  let lastProbeAt = 0;
  let inFlight: Promise<boolean> | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();

  const clearScheduled = () => {
    if (pollTimer !== null) {
      clearTimer(pollTimer);
      pollTimer = null;
    }
  };

  const setOnline = (next: boolean) => {
    if (online === next) return;
    const prev = online;
    online = next;
    for (const listener of listeners) listener();
    if (!prev && next) {
      deps.onReconnect?.();
    }
  };

  const scheduleNext = () => {
    clearScheduled();
    if (!active || !isVisible()) return;
    const delay = online ? ONLINE_POLL_INTERVAL_MS : OFFLINE_POLL_INTERVAL_MS;
    pollTimer = setTimer(() => {
      void probe(true);
    }, delay);
  };

  const probe = (force = false): Promise<boolean> => {
    if (!active) return Promise.resolve(online);
    if (inFlight) return inFlight;
    const current = now();
    if (
      !force &&
      lastProbeAt > 0 &&
      current - lastProbeAt < FOCUS_THROTTLE_MS
    ) {
      return Promise.resolve(online);
    }

    lastProbeAt = current;
    const epoch = runEpoch;
    inFlight = deps
      .checkConnectivity()
      .catch(() => false)
      .then((reachable) => {
        if (active && epoch === runEpoch) {
          setOnline(reachable);
        }
        return reachable;
      })
      .finally(() => {
        if (epoch === runEpoch) {
          inFlight = null;
          scheduleNext();
        }
      });

    return inFlight;
  };

  const onOffline = () => {
    setOnline(false);
    scheduleNext();
  };

  const onOnline = () => {
    void probe(true);
  };

  const onFocus = () => {
    void probe(false);
  };

  const onVisibilityChange = () => {
    if (isVisible()) {
      void probe(false);
    } else {
      clearScheduled();
    }
  };

  const onSyncCompleted = (event?: Event) => {
    const detail = (event as CustomEvent<SyncStatus> | undefined)?.detail;
    if (!detail) return;
    if (detail.localMode === true) {
      setOnline(false);
      scheduleNext();
      return;
    }
    if (!detail.pushError) {
      setOnline(true);
      scheduleNext();
    }
  };

  const onSyncFailed = () => {
    if (now() - lastProbeAt >= SYNC_FAILED_THROTTLE_MS) {
      void probe(true);
    }
  };

  const start = () => {
    if (active) return;
    active = true;
    runEpoch += 1;
    online = getNavigatorOnline();
    addListener("window", "offline", onOffline);
    addListener("window", "online", onOnline);
    addListener("window", "focus", onFocus);
    addListener("window", SYNC_COMPLETED_EVENT, onSyncCompleted);
    addListener("window", SYNC_FAILED_EVENT, onSyncFailed);
    addListener("document", "visibilitychange", onVisibilityChange);
    scheduleNext();
    void probe(true);
  };

  const stop = () => {
    if (!active) return;
    active = false;
    runEpoch += 1;
    inFlight = null;
    clearScheduled();
    removeListener("window", "offline", onOffline);
    removeListener("window", "online", onOnline);
    removeListener("window", "focus", onFocus);
    removeListener("window", SYNC_COMPLETED_EVENT, onSyncCompleted);
    removeListener("window", SYNC_FAILED_EVENT, onSyncFailed);
    removeListener("document", "visibilitychange", onVisibilityChange);
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (listeners.size === 1) {
        start();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          stop();
        }
      };
    },
    getSnapshot() {
      return online;
    },
    probe,
  };
}

const defaultStore = createConnectivityStore({
  checkConnectivity,
  onReconnect: () => {
    if (isDesktopRuntime()) {
      requestSyncNow();
    }
  },
});

export function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    defaultStore.subscribe,
    defaultStore.getSnapshot,
    () => true,
  );
}

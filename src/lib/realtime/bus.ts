export type RealtimeEventType =
  | "report:created"
  | "issue:updated"
  | "comment:created"
  | "like:updated"
  | "notification:created"
  | "update:created";

export interface RealtimeEvent {
  type: RealtimeEventType;
  issueId?: string;
  reportId?: string;
  userId?: string;
  payload: Record<string, unknown>;
  timestamp: string;
}

type Listener = (event: RealtimeEvent) => void;

// Global singleton across Next.js route handlers in the same Node process
const globalForBus = globalThis as unknown as {
  __tracebackRealtimeListeners?: Set<Listener>;
};

function getListeners(): Set<Listener> {
  if (!globalForBus.__tracebackRealtimeListeners) {
    globalForBus.__tracebackRealtimeListeners = new Set();
  }
  return globalForBus.__tracebackRealtimeListeners;
}

export function publishRealtimeEvent(event: Omit<RealtimeEvent, "timestamp">): void {
  const fullEvent: RealtimeEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };
  for (const listener of getListeners()) {
    try {
      listener(fullEvent);
    } catch {
      // Ignore individual listener write errors
    }
  }
}

export function subscribeRealtimeEvents(listener: Listener): () => void {
  const listeners = getListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

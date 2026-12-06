import type { ActuatorPayload, TransportState } from "@/types/telemetry";

export interface ReconnectPolicy {
  baseDelayMs: number;
  maxDelayMs: number;
  jitterFactor: number;
}

export const DEFAULT_RECONNECT_POLICY: ReconnectPolicy = {
  baseDelayMs: 1000,
  maxDelayMs: 30_000,
  jitterFactor: 0.2,
};

export function computeBackoffDelayMs(
  attempt: number,
  policy: ReconnectPolicy = DEFAULT_RECONNECT_POLICY,
  randomValue: number = Math.random()
): number {
  const exp = Math.min(policy.maxDelayMs, policy.baseDelayMs * Math.pow(2, Math.max(0, attempt)));
  const jitter = exp * policy.jitterFactor * (randomValue * 2 - 1);
  return Math.max(500, Math.min(policy.maxDelayMs, Math.round(exp + jitter)));
}

export interface LiveWebSocketCallbacks {
  onStateChange: (state: TransportState, detail?: { attempt: number; nextRetryMs?: number; error?: string }) => void;
  onMessage: (raw: unknown) => void;
}

export class TelemetryWebSocketClient {
  private url: string;
  private callbacks: LiveWebSocketCallbacks;
  private ws: WebSocket | null = null;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(url: string, callbacks: LiveWebSocketCallbacks) {
    this.url = url;
    this.callbacks = callbacks;
  }

  public connect(): void {
    if (this.disposed) return;
    this.clearTimer();
    this.cleanupSocket();

    this.callbacks.onStateChange(this.attempt === 0 ? "CONNECTING" : "RECONNECTING", {
      attempt: this.attempt,
    });

    try {
      const socket = new WebSocket(this.url);
      this.ws = socket;

      socket.onopen = () => {
        if (this.disposed) return;
        this.attempt = 0;
        this.callbacks.onStateChange("CONNECTED", { attempt: 0 });
      };

      socket.onmessage = (event) => {
        if (this.disposed) return;
        try {
          const parsed: unknown = JSON.parse(String(event.data));
          this.callbacks.onMessage(parsed);
        } catch {
          // Malformed JSON ignored safely without crashing client
        }
      };

      socket.onerror = () => {
        // Error leads to onclose where backoff reconnect is scheduled
      };

      socket.onclose = () => {
        if (this.disposed) return;
        this.scheduleReconnect("Koneksi WebSocket terputus dari Fusion Server");
      };
    } catch {
      this.scheduleReconnect("URL WebSocket tidak dapat dijangkau");
    }
  }

  private scheduleReconnect(reason: string): void {
    if (this.disposed) return;
    const delayMs = computeBackoffDelayMs(this.attempt);
    this.attempt += 1;
    this.callbacks.onStateChange("RECONNECTING", {
      attempt: this.attempt,
      nextRetryMs: delayMs,
      error: reason,
    });
    this.clearTimer();
    this.reconnectTimer = setTimeout(() => {
      if (!this.disposed) {
        this.connect();
      }
    }, delayMs);
  }

  private clearTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private cleanupSocket(): void {
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      if (
        this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING
      ) {
        this.ws.close();
      }
      this.ws = null;
    }
  }

  public disconnect(notifyOffline: boolean = false): void {
    this.disposed = true;
    this.clearTimer();
    this.cleanupSocket();
    if (notifyOffline) {
      this.callbacks.onStateChange("OFFLINE", { attempt: 0 });
    }
  }
}

const REST_REQUEST_TIMEOUT_MS = 8000;

export async function dispatchLiveActuatorOverride(
  apiBaseUrl: string,
  payload: ActuatorPayload
): Promise<{ ok: boolean; message: string }> {
  const base = apiBaseUrl.replace(/\/+$/, "");
  if (!base) {
    return { ok: false, message: "REST API URL belum dikonfigurasi." };
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REST_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${base}/api/v1/alerts/override`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        node_id: payload.node_id,
        risk_level: payload.risk_level,
        buzzer_active: payload.buzzer_active,
        led_message: payload.led_message,
        operator_note: payload.operator_note ?? "",
      }),
    });
    if (!response.ok) {
      return { ok: false, message: `Server merespons HTTP ${response.status}` };
    }
    return { ok: true, message: "Perintah override terkirim ke Fusion Server" };
  } catch {
    return {
      ok: false,
      message: "Backend REST tidak merespons; override diterapkan secara lokal",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function dispatchLiveActuatorReset(
  apiBaseUrl: string,
  nodeId: string
): Promise<{ ok: boolean; message: string }> {
  const base = apiBaseUrl.replace(/\/+$/, "");
  if (!base) {
    return { ok: false, message: "REST API URL belum dikonfigurasi." };
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REST_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${base}/api/v1/alerts/reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({ node_id: nodeId }),
    });
    if (!response.ok) {
      return { ok: false, message: `Reset AUTO_ML ditolak server (HTTP ${response.status})` };
    }
    return { ok: true, message: "Perintah reset AUTO_ML terkirim ke Fusion Server" };
  } catch {
    return {
      ok: false,
      message: "Backend REST tidak merespons; reset AUTO_ML diterapkan secara lokal",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

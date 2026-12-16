/// <reference types="vite/client" />
import type { LanClientMsg, LanServerMsg, RoomView, Session } from './LanProtocol';

const origin = import.meta.env.VITE_RACE_ORIGIN || location.origin;
export const raceEndpoint = new URL('/__lan', origin).href;
const socketUrl = new URL('/__lan_ws', origin);
socketUrl.protocol = socketUrl.protocol === 'https:' ? 'wss:' : 'ws:';

export async function lanRequest<T extends RoomView | Session | object>(data: object): Promise<T> {
  const response = await fetch(raceEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('Race server unavailable. Try again shortly.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Race request failed.');
  return result;
}

export class LanSocket {
  private ws: WebSocket | null = null;
  private closed = false;
  private pendingConfig?: Extract<LanClientMsg, { t: 'cfg' }>;
  private retryTimer: number | null = null;
  private retryMs = 250;
  private keepaliveTimer: number | null = null;

  constructor(
    private readonly token: string,
    private readonly onMessage: (msg: LanServerMsg) => void,
    private readonly onState?: (state: 'connected' | 'reconnecting') => void,
  ) {
    this.connect();
    this.keepaliveTimer = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        // Lightweight keepalive so idle players stay connected without broadcasting lobby state
        this.ws.send('{"t":"ping"}');
      }
    }, 10_000);
  }

  private connect(): void {
    if (this.closed) return;
    const ws = new WebSocket(socketUrl);
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.closed || this.ws !== ws) {
        ws.close();
        return;
      }
      this.retryMs = 250;
      ws.send(JSON.stringify({ t: 'auth', token: this.token } satisfies LanClientMsg));
      if (this.pendingConfig) {
        ws.send(JSON.stringify(this.pendingConfig));
        this.pendingConfig = undefined;
      }
      this.onState?.('connected');
    });

    ws.addEventListener('message', event => {
      if (this.closed) return;
      try {
        const msg = JSON.parse(String(event.data)) as LanServerMsg;
        this.onMessage(msg);
      } catch {
        // ignore malformed frame
      }
    });

    ws.addEventListener('close', () => {
      if (this.ws === ws) this.ws = null;
      if (this.closed) return;
      this.onState?.('reconnecting');
      const delay = this.retryMs;
      this.retryMs = Math.min(1500, Math.round(this.retryMs * 1.6));
      this.retryTimer = window.setTimeout(() => this.connect(), delay);
    });
  }

  send(msg: LanClientMsg): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      // HTTP can show the lobby before the socket opens. Preserve the most
      // recent lobby choices, never stale driving inputs.
      if (this.closed || msg.t !== 'cfg') return false;
      this.pendingConfig = { ...this.pendingConfig, ...msg };
      return true;
    }
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  close(): void {
    this.closed = true;
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.keepaliveTimer !== null) {
      window.clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'client-close');
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

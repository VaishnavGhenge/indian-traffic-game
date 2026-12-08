import type { LanClientMsg, LanServerMsg, RoomView, Session } from './LanProtocol';

export async function lanRequest<T extends RoomView | Session | object>(data: object): Promise<T> {
  const response = await fetch('/__lan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(4000),
  });
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('Open the game from the LAN server started with npm run dev or npm run lan.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'LAN request failed.');
  return result;
}

export class LanSocket {
  private ws: WebSocket | null = null;
  private closed = false;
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
        // Lightweight lobby keepalive so idle players stay connected
        this.ws.send('{"t":"cfg"}');
      }
    }, 10_000);
  }

  private connect(): void {
    if (this.closed) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/__lan_ws`);
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.closed || this.ws !== ws) {
        ws.close();
        return;
      }
      this.retryMs = 250;
      ws.send(JSON.stringify({ t: 'auth', token: this.token } satisfies LanClientMsg));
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
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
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

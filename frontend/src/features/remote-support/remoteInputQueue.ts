import type { sendRemoteInput } from '../../shared/api/remoteSupport';

type Payload = Parameters<typeof sendRemoteInput>[1];

/** Keep key/button order, and retain only the latest unsent pointer position. */
export class RemoteInputQueue {
  private readonly lifetime = new AbortController();
  private sending = false;
  private readonly actions: Payload[] = [];
  private latestMove: Payload | undefined;
  private readonly send: (payload: Payload, signal: AbortSignal) => Promise<unknown>;
  private readonly onFailure: (payload: Payload) => void;

  constructor(
    send: (payload: Payload, signal: AbortSignal) => Promise<unknown>,
    onFailure: (payload: Payload) => void,
  ) {
    this.send = send;
    this.onFailure = onFailure;
  }

  sendInput(payload: Payload): void {
    if (this.lifetime.signal.aborted) return;
    if (payload.kind === 'MOVE') {
      this.latestMove = payload;
    } else {
      if (payload.kind === 'CLICK' || payload.kind === 'SCROLL') this.latestMove = undefined;
      this.actions.push(payload);
    }
    if (!this.sending) void this.drain();
  }

  close(): void {
    this.lifetime.abort();
    this.actions.length = 0;
    this.latestMove = undefined;
  }

  private async drain(): Promise<void> {
    this.sending = true;
    try {
      while (!this.lifetime.signal.aborted) {
        const action = this.actions.shift();
        const payload = action ?? this.latestMove;
        if (!payload) return;
        if (!action) this.latestMove = undefined;
        try {
          await this.send(payload, AbortSignal.any([
            this.lifetime.signal, AbortSignal.timeout(2_500),
          ]));
        } catch {
          if (!this.lifetime.signal.aborted) this.onFailure(payload);
        }
      }
    } finally {
      this.sending = false;
    }
  }
}

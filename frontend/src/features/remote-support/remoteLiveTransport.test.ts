import { describe, expect, it, vi } from 'vitest';
import { RemoteInputQueue } from './remoteInputQueue';
import { videoStats } from './remoteVideoStats';

describe('live transport', () => {
  it('preserves key order, coalesces slow pointer sends and aborts on close', async () => {
    const releases: Array<() => void> = [];
    const send = vi.fn<(payload: unknown, signal: AbortSignal) => Promise<void>>(() =>
      new Promise<void>((resolve) => { releases.push(resolve); }));
    const onFailure = vi.fn();
    const queue = new RemoteInputQueue(send, onFailure);
    queue.sendInput({ kind: 'KEY_DOWN', key: 'ENTER' });
    queue.sendInput({ kind: 'MOVE', xRatio: 0.1, yRatio: 0.1 });
    queue.sendInput({ kind: 'MOVE', xRatio: 0.9, yRatio: 0.9 });
    queue.sendInput({ kind: 'KEY_UP', key: 'ENTER' });
    expect(send).toHaveBeenCalledTimes(1);
    releases[0]();
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls[1]?.[0]).toEqual({ kind: 'KEY_UP', key: 'ENTER' });
    releases[1]();
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(3));
    expect(send.mock.calls[2]?.[0]).toEqual({ kind: 'MOVE', xRatio: 0.9, yRatio: 0.9 });
    queue.sendInput({ kind: 'MOVE', xRatio: 0.2, yRatio: 0.2 });
    queue.close();
    expect(send.mock.calls[2]?.[1].aborted).toBe(true);
    releases[2]();
    await Promise.resolve();
    expect(send).toHaveBeenCalledTimes(3);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('reports interval bitrate, loss, decode time and jitter-buffer delay', () => {
    const report = (seconds: number) => new Map([
      ['video', { type: 'inbound-rtp', kind: 'video', transportId: 'transport',
        timestamp: 1000 * seconds, frameWidth: 1280, frameHeight: 720,
        bytesReceived: 125_000 * seconds, packetsReceived: 98 * seconds, packetsLost: 2 * seconds,
        framesDecoded: 25 * seconds, totalDecodeTime: 0.05 * seconds,
        jitterBufferEmittedCount: 25 * seconds, jitterBufferDelay: 0.5 * seconds }],
      ['transport', { selectedCandidatePairId: 'pair' }],
      ['pair', { currentRoundTripTime: 0.012 }],
    ]) as unknown as RTCStatsReport;
    const first = videoStats(report(1));
    expect(first?.received.fps).toBeUndefined();
    expect(videoStats(report(2), first?.counters)?.received).toEqual({
      width: 1280, height: 720, fps: 25, kbps: 1000, loss: 2,
      rttMs: 12, decodeMs: 2, bufferMs: 20,
    });
  });
});

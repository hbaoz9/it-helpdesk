// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentBridge } from '../shared/contracts';
import { AgentRtcClient } from './rtc-client';

afterEach(() => vi.unstubAllGlobals());

describe('Agent RTC teardown', () => {
  function setup(createOffer = vi.fn().mockResolvedValue({ type: 'offer', sdp: 'mock' })) {
    vi.stubGlobal('document', { querySelector: () => null });
    const peer = {
      addTrack: vi.fn(), createOffer,
      setLocalDescription: vi.fn().mockResolvedValue(undefined),
      close: vi.fn(), onicecandidate: null,
      onconnectionstatechange: null as (() => void) | null,
      ontrack: null, connectionState: 'connected',
    };
    vi.stubGlobal('RTCPeerConnection', vi.fn(function () { return peer; }));
    const exchangeSignal = vi.fn().mockResolvedValue({ offerGeneration: 1 });
    const changed = vi.fn();
    const client = new AgentRtcClient({ exchangeSignal } as unknown as AgentBridge, changed);
    const stream = { getTracks: () => [] } as unknown as MediaStream;
    return { peer, exchangeSignal, changed, client, stream };
  }

  it('does not publish an offer completed after stop', async () => {
    let resolveOffer!: (offer: { type: string; sdp: string }) => void;
    const offer = new Promise<{ type: string; sdp: string }>((resolve) => { resolveOffer = resolve; });
    const { peer, exchangeSignal, client, stream } = setup(vi.fn().mockReturnValue(offer));
    const starting = client.start('session-a', stream);
    client.stop();
    resolveOffer({ type: 'offer', sdp: 'mock' });
    await starting;
    expect(peer.setLocalDescription).not.toHaveBeenCalled();
    expect(exchangeSignal).not.toHaveBeenCalled();
    expect(peer.close).toHaveBeenCalledOnce();
  });

  it('ignores late offer responses and detaches callbacks on stop', async () => {
    const { peer, exchangeSignal, changed, client, stream } = setup();
    let finish!: (value: { offerGeneration: number }) => void;
    exchangeSignal.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const starting = client.start('session-a', stream);
    await vi.waitFor(() => expect(exchangeSignal).toHaveBeenCalledOnce());
    const staleCallback = peer.onconnectionstatechange;
    client.stop();
    staleCallback?.();
    expect(client.isConnected).toBe(false);
    expect(changed).not.toHaveBeenCalledWith(true);
    expect(peer.onicecandidate).toBeNull();
    expect(peer.onconnectionstatechange).toBeNull();
    expect(peer.ontrack).toBeNull();
    finish({ offerGeneration: 1 });
    await starting;
    expect(exchangeSignal).toHaveBeenCalledOnce();
  });

  it('does not surface an ICE request rejected after the local peer is closed', async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    const { peer, exchangeSignal, client, stream } = setup();
    await client.start('session-a', stream);
    let reject!: (error: Error) => void;
    exchangeSignal.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
    peer.onconnectionstatechange?.();
    expect(exchangeSignal).toHaveBeenLastCalledWith('session-a', {
      p2pConnected: true, offerGeneration: 1,
    });
    client.stop();
    reject(new Error('Phiên hỗ trợ đã kết thúc.'));
    await Promise.resolve();
    expect(dispatchEvent).not.toHaveBeenCalled();
  });
});

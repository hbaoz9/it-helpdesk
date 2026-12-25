import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InventoryPreviewSession } from './inventory-preview.js';
import type { Session } from 'electron';
import { AgentApiClient, AgentApiError } from './agent-api.js';
import type { HardwareReading, InventorySubmission, InventoryTarget } from '../shared/hardware.js';

const fixedNow = 1_000_000;
const target = (revision: number, linkId = '10000000-0000-4000-8000-00000000000a'): InventoryTarget =>
  ({ linkId, assetTag: 'QA-01', assetName: 'Laptop 01', revision, lastSyncedAt: null });
const reading = (partial: Partial<HardwareReading> = {}): HardwareReading =>
  ({ osName: 'Windows 11 Pro', ramBytes: '17179869184', hostname: 'LAP-01', ...partial });

let session: InventoryPreviewSession;
let api: { inventoryTarget: ReturnType<typeof vi.fn>; submitInventory: ReturnType<typeof vi.fn> };

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(fixedNow);
  session = new InventoryPreviewSession(() => Promise.resolve(reading()));
  api = { inventoryTarget: vi.fn(), submitInventory: vi.fn() };
});

afterEach(() => {
  session.discard();
  vi.restoreAllMocks();
});

async function prepare(revision = 0) {
  api.inventoryTarget.mockResolvedValue(target(revision));
  const preview = await session.prepare(api, 'device-1', true);
  return preview;
}

describe('InventoryPreviewSession', () => {
  it('previews real local fields on the HTTP LAN restriction, but cannot submit', async () => {
    api.inventoryTarget.mockRejectedValue(new AgentApiError('Inventory requires HTTPS outside loopback.', 403));
    const preview = await session.prepare(api, 'device-1', false);
    expect(preview).toMatchObject({
      target: null, syncBlockedReason: 'HTTPS_REQUIRED', hardware: { osName: 'Windows 11 Pro' },
    });
    expect(preview.hardware.hostname).toBeUndefined();
    await expect(session.submit(api, 'device-1', preview.id, false)).rejects.toThrow('Bản xem trước không còn hợp lệ');
    expect(api.submitInventory).not.toHaveBeenCalled();
    api.inventoryTarget.mockRejectedValue(new AgentApiError('Forbidden', 403));
    await expect(session.prepare(api, 'device-1', false)).rejects.toThrow('Forbidden');
  });

  it('previews on the actual LAN Agent client without making any inventory HTTP request', async () => {
    vi.stubEnv('SMARTDESK_ALLOW_INSECURE_LAN', 'true');
    const cookieGet = vi.fn();
    const client = new AgentApiClient('http://192.168.1.25:3000', { cookies: { get: cookieGet } } as unknown as Session);
    try {
      const preview = await session.prepare(client, 'device-1', false);
      expect(preview).toMatchObject({ target: null, syncBlockedReason: 'HTTPS_REQUIRED' });
      await expect(session.submit(client, 'device-1', preview.id, false)).rejects.toThrow();
      expect(cookieGet).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('collects hardware once and exposes a preview bound to the target', async () => {
    const collect = vi.fn().mockResolvedValue(reading());
    const linked = new InventoryPreviewSession(collect);
    api.inventoryTarget.mockResolvedValue(target(0));
    const preview = await linked.prepare(api, 'device-1', true);
    expect(collect).toHaveBeenCalledTimes(1);
    expect(preview).toMatchObject({ id: preview.id, target: target(0), hardware: reading(),
      expiresAt: fixedNow + 600_000 });
  });

  it('requires the same preview, device and API when submitting and consumes the session on success', async () => {
    const preview = await prepare();
    api.submitInventory.mockResolvedValue({ revision: 1, receivedAt: new Date(fixedNow).toISOString() });
    const submission = { submissionId: preview.id, linkId: target(0).linkId, baseRevision: 0,
      schemaVersion: 1, consentVersion: 1, hardware: reading() };
    const callerSignals: AbortSignal[] = [];
    api.submitInventory.mockImplementation((deviceId: string, payload: InventorySubmission, signal: AbortSignal) => {
      callerSignals.push(signal);
      return Promise.resolve({ revision: 1, receivedAt: new Date(fixedNow).toISOString() });
    });
    await expect(session.submit(api, 'device-2', preview.id, true)).rejects.toThrow();
    await expect(session.submit(api, 'device-1', 'other-preview', true)).rejects.toThrow();
    await expect(session.submit({} as typeof api, 'device-1', preview.id, true)).rejects.toThrow();
    await expect(session.submit(api, 'device-1', preview.id, true)).resolves.toEqual({ revision: 1,
      receivedAt: new Date(fixedNow).toISOString() });
    expect(api.submitInventory).toHaveBeenCalledWith('device-1', submission, callerSignals[0]);
    expect(callerSignals[0]?.aborted).toBe(true);
    await expect(session.submit(api, 'device-1', preview.id, true)).rejects.toThrow();
  });

  it('honors the hostname toggle and blocks contradictory retry payloads', async () => {
    const preview = await prepare();
    api.submitInventory.mockRejectedValue(new Error('network down'));
    await expect(session.submit(api, 'device-1', preview.id, false)).rejects.toThrow('network down');
    expect(api.submitInventory.mock.calls[0][1].hardware.hostname).toBeUndefined();
    await expect(session.submit(api, 'device-1', preview.id, true)).rejects.toThrow();
    expect(api.submitInventory).toHaveBeenCalledTimes(1);
    await expect(session.submit(api, 'device-1', preview.id, false)).rejects.toThrow('network down');
    expect(api.submitInventory).toHaveBeenCalledTimes(2);
  });

  it('drops the preview on expiry, device switch and discard', async () => {
    vi.useFakeTimers();
    try {
      const preview = await prepare();
      vi.advanceTimersByTime(600_001);
      await expect(session.submit(api, 'device-1', preview.id, true)).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
    const stale = await prepare(1);
    session.discard();
    await expect(session.submit(api, 'device-1', stale.id, true)).rejects.toThrow();
    const switched = await prepare(2);
    api.inventoryTarget.mockResolvedValue(target(3));
    await session.prepare(api, 'device-2', false);
    await expect(session.submit(api, 'device-1', switched.id, true)).rejects.toThrow();
    const collected = new InventoryPreviewSession(async () => ({ osName: 'Windows 11 Pro', hostname: 'LAP-01' }));
    try {
      api.inventoryTarget.mockResolvedValue(target(4));
      const noHostname = await collected.prepare(api, 'device-3', false);
      expect(noHostname.hardware.hostname).toBeUndefined();
    } finally {
      collected.discard();
    }
  });
});

import * as os from 'node:os';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { collectHardware } from './hardware-collector.js';

const probe = vi.fn();
beforeEach(() => probe.mockReset());

function reading(partial: Record<string, unknown>) {
  return Promise.resolve({ capacityBytes: '512110190592', freeBytes: '123456789', ...partial });
}

describe('collectHardware', () => {
  it('merges mocked CIM data with node readings', async () => {
    probe.mockReturnValue(reading({ osName: 'Windows 11 Pro', osVersion: '10.0.22631 (build 22631)',
      manufacturer: 'Contoso', model: 'Lap-01', extra: 'ignored' }));
    const result = await collectHardware(true, new AbortController().signal, probe);
    expect(result.hostname).toBe(os.hostname());
    expect(result).toMatchObject({
      osName: 'Windows 11 Pro', osVersion: '10.0.22631 (build 22631)',
      logicalCpus: os.cpus().length,
      ramBytes: String(os.totalmem()), capacityBytes: '512110190592', freeBytes: '123456789',
      manufacturer: 'Contoso', model: 'Lap-01',
    });
    expect(result.cpuModel).toBe(os.cpus()[0]?.model.trim());
  });

  it('falls back to node readings when the CIM probe is absent', async () => {
    probe.mockResolvedValue(null);
    const failed = await collectHardware(false, new AbortController().signal, probe);
    expect(failed.hostname).toBeUndefined();
    expect(failed.osName).toBe(process.platform === 'win32' ? 'Windows' : os.type());
    expect(failed.ramBytes).toBe(String(os.totalmem()));
    const untouched = await collectHardware(true, new AbortController().signal, async () => null);
    expect(untouched.hostname).toBe(os.hostname());
    expect(untouched.capacityBytes).toBeUndefined();
  });

  it('aborts without invoking the probe and sanitizes CIM values', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(collectHardware(true, controller.signal, probe)).rejects.toThrow();
    expect(probe).not.toHaveBeenCalled();
    probe.mockReturnValue(reading({ osName: '  Dell\u0000 Inc.  ', manufacturer: 'x'.repeat(200) }));
    const result = await collectHardware(true, new AbortController().signal, probe);
    expect(result.osName).toBe('Windows');
    expect(result.manufacturer).toBeUndefined();
  });
});

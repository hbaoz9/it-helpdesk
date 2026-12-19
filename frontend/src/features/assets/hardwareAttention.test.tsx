import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { HardwareSnapshotRecord } from '../../shared/api/types';
import { HardwareSnapshot } from './HardwareSnapshot';
import { getHardwareAttention } from './hardwareAttention';

const now = Date.parse('2026-12-17T12:00:00Z');
const snapshot: HardwareSnapshotRecord = {
  receivedAt: '2026-11-17T12:00:00.001Z',
  osName: 'Windows', osVersion: null, cpuModel: null, logicalCpus: null,
  ramBytes: null, capacityBytes: '1000', freeBytes: '100', manufacturer: null, model: null,
};

describe('asset hardware attention', () => {
  it.each([
    ['0', 'low-disk'], ['100', 'low-disk'], ['101', null], [null, null], ['-1', null], ['1001', null],
  ] as const)('checks valid free bytes against the inclusive 10%% threshold: %s', (freeBytes, expected) => {
    expect(getHardwareAttention({ ...snapshot, freeBytes }, now)).toBe(expected);
  });

  it('suppresses low-disk advice at 30 days and distinguishes absent and undated data', () => {
    const stale = { ...snapshot, receivedAt: '2026-11-17T12:00:00Z' };
    expect(getHardwareAttention(stale, now)).toBe('stale');
    expect(getHardwareAttention(null, now)).toBeNull();
    expect(getHardwareAttention({ ...snapshot, capacityBytes: null }, now)).toBeNull();
    expect(getHardwareAttention({ ...snapshot, receivedAt: '' }, now)).toBeNull();
    expect(getHardwareAttention({ ...snapshot, receivedAt: '2026-12-18T00:00:00Z' }, now)).toBeNull();
  });

  it('shows a compact asset hint, not a ticket hint or a warning for missing data', () => {
    const low = renderToStaticMarkup(<HardwareSnapshot snapshot={snapshot} attention="low-disk" />);
    const stale = renderToStaticMarkup(<HardwareSnapshot snapshot={snapshot} attention="stale" />);
    const ticket = renderToStaticMarkup(<HardwareSnapshot snapshot={snapshot} />);
    const missing = renderToStaticMarkup(<HardwareSnapshot snapshot={null} />);
    expect(low).toContain('Ổ Windows sắp đầy');
    expect(stale).toContain('Dữ liệu đã cũ');
    expect(stale).not.toContain('Ổ Windows sắp đầy');
    expect(ticket).not.toContain('Ổ Windows sắp đầy');
    expect(missing).toContain('Chưa có cấu hình đã đồng bộ');
    expect(missing).not.toContain('Dữ liệu đã cũ');
  });

  it('formats system partition capacity in GiB and distinguishes zero from missing', () => {
    const valid = renderToStaticMarkup(<HardwareSnapshot snapshot={{ ...snapshot,
      ramBytes: '1610612736', capacityBytes: '1000000000', freeBytes: '0',
    }} />);
    expect(valid).toContain('Dung lượng phân vùng Windows');
    expect(valid).toContain('1,5 GiB');
    expect(valid).toContain('0,93 GiB');
    expect(valid).toContain('>0 GiB<');
    const unavailable = renderToStaticMarkup(<HardwareSnapshot snapshot={{ ...snapshot,
      ramBytes: null, capacityBytes: 'invalid', freeBytes: '1',
    }} />);
    expect(unavailable).toContain('Không có dữ liệu');
    expect(unavailable).toContain('&lt;0,01 GiB');
    expect(unavailable).not.toContain('NaN');
  });
});

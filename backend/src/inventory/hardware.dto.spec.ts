import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { INVENTORY_LIMIT, inventoryId, snapshotInput } from './hardware.dto.js';

const validUuid = '10000000-0000-4000-8000-000000000001';

function body(overrides: Record<string, unknown> = {}, hardware: Record<string, unknown> = {}) {
  return {
    linkId: validUuid, submissionId: validUuid, baseRevision: 0,
    schemaVersion: 1, consentVersion: 1,
    hardware: { osName: 'Windows 11 Pro', ramBytes: '17179869184', ...hardware },
    ...overrides,
  };
}

describe('snapshotInput', () => {
  it('normalizes a valid snapshot payload', () => {
    const parsed = snapshotInput(body({}, { hostname: '  LAP-01  ', logicalCpus: 8,
      capacityBytes: '512110190592', freeBytes: '123456789' }));
    expect(parsed).toEqual({
      linkId: validUuid, submissionId: validUuid, baseRevision: 0,
      schemaVersion: 1, consentVersion: 1,
      hardware: {
        hostname: 'LAP-01', osName: 'Windows 11 Pro', osVersion: null, cpuModel: null,
        manufacturer: null, model: null, ramBytes: 17179869184n, capacityBytes: 512110190592n,
        freeBytes: 123456789n, logicalCpus: 8,
      },
    });
  });

  it('rejects malformed identifiers, versions and revisions', () => {
    expect(() => inventoryId('not-a-uuid')).toThrow(BadRequestException);
    expect(() => snapshotInput(body({ baseRevision: -1 }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({ baseRevision: 1.5 }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({ schemaVersion: 2 }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({ consentVersion: 0 }))).toThrow(BadRequestException);
  });

  it('rejects unknown fields, oversized payloads and empty hardware', () => {
    expect(() => snapshotInput(body({ extra: true }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({}, { unknownField: 'x' }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({}, { osName: `x`.repeat(INVENTORY_LIMIT) }))).toThrow(PayloadTooLargeException);
    expect(() => snapshotInput(body({}, { osName: null, ramBytes: null }))).toThrow(BadRequestException);
  });

  it('validates text, byte and storage constraints', () => {
    expect(() => snapshotInput(body({}, { osName: '  ' }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({}, { osName: 'bad\nline' }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({}, { osName: 'x'.repeat(161) }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({}, { ramBytes: '0' }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({}, { ramBytes: '-10' }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({}, { ramBytes: '18446744073709551616' }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({}, { freeBytes: '1' }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({}, { capacityBytes: '10', freeBytes: '11' }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({}, { logicalCpus: 0 }))).toThrow(BadRequestException);
    expect(() => snapshotInput(body({}, { logicalCpus: 65537 }))).toThrow(BadRequestException);
  });
});

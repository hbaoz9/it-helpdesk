import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const INVENTORY_LIMIT = 4096;
const TEXT = ['hostname', 'osName', 'osVersion', 'cpuModel', 'manufacturer', 'model'] as const;
const BYTES = ['ramBytes', 'capacityBytes', 'freeBytes'] as const;

export function inventoryId(value: unknown) {
  if (typeof value !== 'string' || !UUID.test(value)) throw new BadRequestException('Invalid inventory identifier');
  return value.toLowerCase();
}

function fields(value: unknown, allowed: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some((key) => !allowed.includes(key))) {
    throw new BadRequestException('Invalid inventory fields');
  }
  return value as Record<string, unknown>;
}

export function snapshotInput(value: unknown) {
  const body = fields(value, ['linkId', 'submissionId', 'baseRevision', 'schemaVersion', 'consentVersion', 'hardware']);
  if (Buffer.byteLength(JSON.stringify(body)) > INVENTORY_LIMIT) throw new PayloadTooLargeException();
  const baseRevision = body.baseRevision;
  if (typeof baseRevision !== 'number' || !Number.isInteger(baseRevision) ||
      baseRevision < 0 || baseRevision >= 2_147_483_647 || body.schemaVersion !== 1 || body.consentVersion !== 1) {
    throw new BadRequestException('Invalid inventory revision or version');
  }
  const input = fields(body.hardware, [...TEXT, ...BYTES, 'logicalCpus']);
  const hardware = {
    hostname: null, osName: null, osVersion: null, cpuModel: null, manufacturer: null, model: null,
    ramBytes: null, capacityBytes: null, freeBytes: null, logicalCpus: null,
  } as Record<(typeof TEXT)[number], string | null> &
    Record<(typeof BYTES)[number], bigint | null> & { logicalCpus: number | null };
  for (const key of TEXT) {
    const text = input[key];
    if (text == null) continue;
    if (typeof text !== 'string' || !text.trim() || text.length > 160 || /\p{Cc}/u.test(text)) {
      throw new BadRequestException('Invalid inventory text value');
    }
    hardware[key] = text.trim();
  }
  for (const key of BYTES) {
    const raw = input[key];
    if (raw == null) continue;
    if (typeof raw !== 'string' || !/^(0|[1-9]\d{0,18})$/.test(raw)) throw new BadRequestException('Invalid byte count');
    const bytes = BigInt(raw);
    if (bytes > 9_223_372_036_854_775_807n || (bytes === 0n && key !== 'freeBytes')) {
      throw new BadRequestException('Invalid byte count');
    }
    hardware[key] = bytes;
  }
  if (hardware.freeBytes !== null && (hardware.capacityBytes === null || hardware.freeBytes > hardware.capacityBytes)) {
    throw new BadRequestException('Invalid free storage');
  }
  const cores = input.logicalCpus;
  if (cores != null) {
    if (typeof cores !== 'number' || !Number.isInteger(cores) || cores < 1 || cores > 65536) {
      throw new BadRequestException('Invalid logical processor count');
    }
    hardware.logicalCpus = cores;
  }
  if (Object.values(hardware).every((item) => item === null)) throw new BadRequestException('No hardware data');
  return {
    linkId: inventoryId(body.linkId), submissionId: inventoryId(body.submissionId),
    baseRevision, schemaVersion: 1, consentVersion: 1, hardware,
  };
}

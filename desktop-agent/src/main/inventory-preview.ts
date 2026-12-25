import { randomUUID } from 'node:crypto';
import type { HardwareReading, InventoryPreview, InventoryReceipt, InventorySubmission, InventoryTarget } from '../shared/hardware.js';
import { InventoryOperationError } from '../shared/inventory-errors.js';
import { inventoryFailureCode } from './inventory-ipc.js';
import { collectHardware } from './hardware-collector.js';

interface InventoryApi {
  inventoryTarget(deviceId: string, signal: AbortSignal): Promise<InventoryTarget>;
  submitInventory(deviceId: string, submission: InventorySubmission, signal: AbortSignal): Promise<InventoryReceipt>;
}

const TTL = 10 * 60_000;

export class InventoryPreviewSession {
  private request: AbortController | undefined;
  private preview: InventoryPreview | undefined;
  private deviceId: string | undefined;
  private api: InventoryApi | undefined;
  private expiry: ReturnType<typeof setTimeout> | undefined;
  private submitting = false;
  private submission: InventorySubmission | undefined;

  constructor(private readonly collect: (hostname: boolean, signal: AbortSignal) => Promise<HardwareReading> = collectHardware) {}

  discard() {
    this.request?.abort();
    this.request = undefined;
    this.preview = undefined;
    this.deviceId = undefined;
    this.api = undefined;
    this.submission = undefined;
    this.submitting = false;
    if (this.expiry) clearTimeout(this.expiry);
    this.expiry = undefined;
  }

  async prepare(api: InventoryApi, deviceId: string, hostname: boolean) {
    this.discard();
    const request = new AbortController();
    this.request = request;
    try {
      const target = await api.inventoryTarget(deviceId, request.signal).catch((error: unknown) => {
        const reason = inventoryFailureCode(error);
        if (reason === 'HTTPS_REQUIRED' || reason === 'ASSET_NOT_LINKED') return reason;
        throw error;
      });
      request.signal.throwIfAborted();
      const hardware = await this.collect(hostname, request.signal);
      request.signal.throwIfAborted();
      if (!hostname) delete hardware.hostname;
      const base = { id: randomUUID(), expiresAt: Date.now() + TTL, hardware };
      if (typeof target === 'string') {
        this.discard();
        return { ...base, target: null, syncBlockedReason: target } satisfies InventoryPreview;
      }
      const preview = { ...base, target };
      this.api = api;
      this.deviceId = deviceId;
      this.preview = preview;
      this.expiry = setTimeout(() => this.discard(), TTL);
      this.expiry.unref();
      return preview;
    } catch (error) {
      if (this.request === request) this.discard();
      throw error;
    }
  }

  async submit(api: InventoryApi, deviceId: string, previewId: string, includeHostname: boolean) {
    const preview = this.preview;
    const request = this.request;
    if (!preview?.target || !request || this.api !== api || this.deviceId !== deviceId ||
        preview.id !== previewId || preview.expiresAt <= Date.now() || this.submitting) {
      throw new InventoryOperationError('PREVIEW_INVALID', 'Bản xem trước không còn hợp lệ. Hãy đọc cấu hình lại.');
    }
    const hardware = { ...preview.hardware };
    if (!includeHostname) delete hardware.hostname;
    // After an uncertain response, a manual retry must use the same payload.
    if (this.submission && hardware.hostname !== this.submission.hardware.hostname) {
      throw new InventoryOperationError('PREVIEW_INVALID', 'Hãy đọc lại cấu hình trước khi thay đổi lựa chọn gửi.');
    }
    this.submission ??= {
      submissionId: preview.id, linkId: preview.target.linkId, baseRevision: preview.target.revision,
      schemaVersion: 1, consentVersion: 1, hardware,
    };
    this.submitting = true;
    try {
      const saved = await api.submitInventory(deviceId, this.submission, request.signal);
      request.signal.throwIfAborted();
      this.discard();
      return saved;
    } finally {
      if (this.request === request) this.submitting = false;
    }
  }
}

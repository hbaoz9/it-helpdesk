export interface HardwareReading {
  hostname?: string;
  osName?: string;
  osVersion?: string;
  cpuModel?: string;
  logicalCpus?: number;
  ramBytes?: string;
  capacityBytes?: string;
  freeBytes?: string;
  manufacturer?: string;
  model?: string;
}

export interface InventoryTarget {
  linkId: string;
  assetTag: string;
  assetName: string;
  revision: number;
  lastSyncedAt: string | null;
}

interface InventoryPreviewBase {
  id: string;
  expiresAt: number;
  hardware: HardwareReading;
}

export type InventoryPreview = InventoryPreviewBase & (
  | { target: InventoryTarget }
  | { target: null; syncBlockedReason: 'HTTPS_REQUIRED' | 'ASSET_NOT_LINKED' }
);

export interface InventorySubmission {
  linkId: string;
  submissionId: string;
  baseRevision: number;
  schemaVersion: 1;
  consentVersion: 1;
  hardware: HardwareReading;
}

export interface InventoryReceipt {
  revision: number;
  receivedAt: string;
}

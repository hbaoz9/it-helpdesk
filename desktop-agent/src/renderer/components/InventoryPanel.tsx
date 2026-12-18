import { useEffect, useState } from 'react';
import type { AgentBridge } from '../../shared/contracts';
import type { HardwareReading, InventoryPreview } from '../../shared/hardware';

interface InventoryPanelProps {
  bridge: AgentBridge;
  deviceId: string | null;
  deviceLabel: string | null;
  enabled: boolean;
  onError: (message: string | null) => void;
}

function formatBytes(value: string | undefined): string {
  if (!value) return 'Không có dữ liệu';
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return 'Không có dữ liệu';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let amount = bytes;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  return `${amount >= 10 || unit === 0 ? Math.round(amount) : amount.toFixed(1)} ${units[unit]}`;
}

function HardwareRow({ label, value }: { label: string; value: string | number | undefined }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 border-b border-[#E7EBF3] py-1 last:border-b-0">
      <span className="shrink-0 font-display text-[9px] text-[#516BA4]">{label}</span>
      <span className="min-w-0 truncate text-right font-mono-tech text-[9px] text-[#17243D]">
        {value === undefined || value === '' ? 'Không có dữ liệu' : value}
      </span>
    </div>
  );
}

function HardwarePreview({ hardware }: { hardware: HardwareReading }) {
  return (
    <div className="mt-2 rounded-md border border-[#C8D1E6] bg-[#F8FAFD] px-2.5 py-1.5" data-testid="inventory-preview">
      <HardwareRow label="Tên máy" value={hardware.hostname} />
      <HardwareRow label="Hệ điều hành" value={[hardware.osName, hardware.osVersion].filter(Boolean).join(' ') || undefined} />
      <HardwareRow label="CPU" value={hardware.cpuModel} />
      <HardwareRow label="CPU logic" value={hardware.logicalCpus} />
      <HardwareRow label="RAM" value={formatBytes(hardware.ramBytes)} />
      <HardwareRow label="Ổ đĩa" value={formatBytes(hardware.capacityBytes)} />
      <HardwareRow label="Còn trống" value={formatBytes(hardware.freeBytes)} />
      <HardwareRow label="Thiết bị" value={[hardware.manufacturer, hardware.model].filter(Boolean).join(' ') || undefined} />
    </div>
  );
}

export function InventoryPanel({ bridge, deviceId, deviceLabel, enabled, onError }: InventoryPanelProps) {
  const [preview, setPreview] = useState<InventoryPreview | null>(null);
  const [includeHostname, setIncludeHostname] = useState(false);
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setPreview(null);
    setConsented(false);
    setIncludeHostname(false);
    onError(null);
    void bridge.discardInventory();
  }, [bridge, deviceId, enabled, onError]);

  useEffect(() => {
    if (!preview) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [preview]);

  useEffect(() => {
    if (preview && preview.expiresAt <= now) {
      setPreview(null);
      setConsented(false);
      void bridge.discardInventory();
      onError('Bản xem trước đã hết hạn. Hãy đọc cấu hình lại.');
    }
  }, [bridge, now, onError, preview]);

  if (!deviceId || !enabled) return null;

  const secondsLeft = preview ? Math.max(0, Math.ceil((preview.expiresAt - now) / 1000)) : 0;

  const readConfiguration = async () => {
    if (!deviceId || busy) return;
    setBusy(true);
    onError(null);
    setPreview(null);
    setConsented(false);
    try {
      const next = await bridge.prepareInventory(deviceId, includeHostname);
      setPreview(next);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Không thể đọc cấu hình thiết bị.');
    } finally {
      setBusy(false);
    }
  };

  const submitConfiguration = async () => {
    if (!deviceId || !preview || !consented || busy) return;
    setBusy(true);
    onError(null);
    try {
      await bridge.submitInventory(deviceId, preview.id, includeHostname);
      setPreview(null);
      setConsented(false);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Không thể đồng bộ cấu hình thiết bị.');
    } finally {
      setBusy(false);
    }
  };

  const cancelPreview = () => {
    setPreview(null);
    setConsented(false);
    onError(null);
    void bridge.discardInventory();
  };

  return (
    <section className="shrink-0 border-b border-[#B4BDDE]/70 py-2" aria-label="Cấu hình phần cứng" data-testid="inventory-panel">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-[9px] font-semibold tracking-[0.08em] leading-none text-[#2F4375] uppercase">Cấu hình phần cứng</h2>
          <p className="mt-1 truncate font-display text-[9px] text-[#516BA4]">{deviceLabel ?? 'Thiết bị đang chọn'}</p>
        </div>
        {!preview ? (
          <button type="button" data-testid="btn-read-inventory" disabled={busy} onClick={() => void readConfiguration()} className="shrink-0 rounded-md bg-[#17243D] px-2.5 py-1.5 font-display text-[9px] font-semibold text-white transition-colors hover:bg-[#2F4375] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375]">
            {busy ? 'Đang đọc...' : 'Đọc cấu hình'}
          </button>
        ) : (
          <span className="shrink-0 font-mono-tech text-[8px] text-[#B45309]">Còn {secondsLeft}s</span>
        )}
      </div>

      {!preview ? (
        <label className="mt-1.5 flex items-center gap-1.5 font-display text-[9px] text-[#2F4375]">
          <input type="checkbox" checked={includeHostname} onChange={(event) => setIncludeHostname(event.target.checked)} disabled={busy} />
          Đọc tên máy
        </label>
      ) : (
        <>
          <HardwarePreview hardware={preview.hardware} />
          <p className="mt-1.5 font-display text-[8.5px] leading-snug text-[#516BA4]">Tài sản liên kết: <strong className="text-[#17243D]">{preview.target.assetTag} · {preview.target.assetName}</strong></p>
          <label className="mt-1.5 flex items-start gap-1.5 font-display text-[9px] leading-snug text-[#2F4375]">
            <input type="checkbox" checked={consented} onChange={(event) => setConsented(event.target.checked)} disabled={busy} />
            Tôi đã đọc bản xem trước và đồng ý đồng bộ cấu hình này.
          </label>
          <div className="mt-2 flex items-center justify-end gap-2">
            <button type="button" data-testid="btn-cancel-inventory" onClick={cancelPreview} disabled={busy} className="rounded-md bg-[#EAEFF8] px-2.5 py-1.5 font-display text-[9px] font-semibold text-[#2F4375] disabled:opacity-50">Hủy</button>
            <button type="button" data-testid="btn-submit-inventory" onClick={() => void submitConfiguration()} disabled={!consented || busy} className="rounded-md bg-[#1B6B52] px-2.5 py-1.5 font-display text-[9px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45">{busy ? 'Đang gửi...' : 'Đồng ý gửi'}</button>
          </div>
        </>
      )}
    </section>
  );
}

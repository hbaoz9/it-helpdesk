import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AgentBridge } from '../../shared/contracts';
import type { HardwareReading, InventoryPreview } from '../../shared/hardware';
import { inventoryFailureMessage, inventoryFailureMessages } from '../../shared/inventory-errors';
import { formatHardwareGiB } from '../utils/hardwareCapacity';

interface InventoryPanelProps {
  bridge: AgentBridge;
  deviceId: string | null;
  deviceLabel: string | null;
  enabled: boolean;
  onError: (message: string | null) => void;
  previewHost?: HTMLElement | null;
}

function HardwareRow({ label, value }: { label: string; value: string | number | undefined | null }) {
  return (
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-2 border-b border-[#E7EBF3] py-1.5 last:border-b-0">
      <dt className="font-display text-[10px] leading-snug text-[#516BA4]">{label}</dt>
      <dd className="text-right font-mono-tech text-[10px] leading-snug text-[#17243D] [overflow-wrap:anywhere]">
        {value == null || value === '' ? 'Không có dữ liệu' : value}
      </dd>
    </div>
  );
}

function HardwarePreview({ hardware }: { hardware: HardwareReading }) {
  return (
    <dl>
      <HardwareRow label="Tên máy" value={hardware.hostname} />
      <HardwareRow label="Hệ điều hành" value={[hardware.osName, hardware.osVersion].filter(Boolean).join(' ') || undefined} />
      <HardwareRow label="CPU" value={hardware.cpuModel} />
      <HardwareRow label="CPU logic" value={hardware.logicalCpus} />
      <HardwareRow label="RAM" value={formatHardwareGiB(hardware.ramBytes)} />
      <HardwareRow label="Dung lượng phân vùng Windows" value={formatHardwareGiB(hardware.capacityBytes)} />
      <HardwareRow label="Còn trống trên phân vùng Windows" value={formatHardwareGiB(hardware.freeBytes)} />
      <HardwareRow label="Thiết bị" value={[hardware.manufacturer, hardware.model].filter(Boolean).join(' ') || undefined} />
    </dl>
  );
}

export function InventoryPanel({ bridge, deviceId, deviceLabel, enabled, onError, previewHost }: InventoryPanelProps) {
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
      onError(inventoryFailureMessage(error, 'prepare'));
    } finally {
      setBusy(false);
    }
  };

  const submitConfiguration = async () => {
    if (!deviceId || !preview?.target || !consented || busy) return;
    setBusy(true);
    onError(null);
    try {
      await bridge.submitInventory(deviceId, preview.id, includeHostname);
      setPreview(null);
      setConsented(false);
    } catch (error) {
      onError(inventoryFailureMessage(error, 'submit'));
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

  const review = preview && (
    <section className="my-2 flex min-w-0 max-h-[min(40dvh,340px)] shrink-0 flex-col rounded-lg border border-[#C8D1E6] bg-[#F8FAFD]" aria-label="Bản xem trước cấu hình phần cứng" data-testid="inventory-preview">
      <header className="flex shrink-0 items-start justify-between gap-2 border-b border-[#E7EBF3] px-3 py-2">
        <h2 className="font-display text-[11px] font-semibold text-[#2F4375]">Bản xem trước cấu hình</h2>
        <span className="shrink-0 font-mono-tech text-[9px] text-[#92400E]">Còn {secondsLeft}s</span>
      </header>
      <div data-testid="inventory-preview-scroll" tabIndex={0} aria-label="Chi tiết cấu hình" role="region" className="min-h-0 grow overflow-y-auto px-3 py-1.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#2F4375]">
        <p className="mb-1 font-display text-[10px] leading-snug text-[#516BA4] [overflow-wrap:anywhere]">{preview.target
            ? <>Tài sản liên kết: <strong className="text-[#17243D]">{preview.target.assetTag} · {preview.target.assetName}</strong></>
            : <span role="status">{inventoryFailureMessages[preview.syncBlockedReason]}</span>}</p>
        <HardwarePreview hardware={preview.hardware} />
      </div>
      <footer className="shrink-0 border-t border-[#E7EBF3] px-3 py-2">
        {preview.target && <label className="flex items-start gap-2 font-display text-[10px] leading-snug text-[#2F4375]">
          <input type="checkbox" className="mt-0.5 shrink-0" checked={consented} onChange={(event) => setConsented(event.target.checked)} disabled={busy} />
          Tôi đã đọc bản xem trước và đồng ý đồng bộ cấu hình này.
        </label>}
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
          <button type="button" data-testid="btn-cancel-inventory" onClick={cancelPreview} disabled={busy} className="rounded-md bg-[#EAEFF8] px-3 py-1.5 font-display text-[10px] font-semibold text-[#2F4375] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[#2F4375]">Hủy</button>
          {preview.target && <button type="button" data-testid="btn-submit-inventory" onClick={() => void submitConfiguration()} disabled={!consented || busy} className="rounded-md bg-[#1B6B52] px-3 py-1.5 font-display text-[10px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-[#2F4375]">{busy ? 'Đang gửi...' : 'Đồng ý gửi'}</button>}
        </div>
      </footer>
    </section>
  );

  return <>
    <section className="shrink-0 border-b border-[#B4BDDE]/70 py-2" aria-label="Cấu hình phần cứng" data-testid="inventory-panel">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-[9px] font-semibold tracking-[0.08em] leading-none text-[#2F4375] uppercase">Cấu hình phần cứng</h2>
          <p className="mt-1 font-display text-[9px] text-[#516BA4] [overflow-wrap:anywhere]">{deviceLabel ?? 'Thiết bị đang chọn'}</p>
        </div>
        {!preview ? (
          <button type="button" data-testid="btn-read-inventory" disabled={busy} onClick={() => void readConfiguration()} className="shrink-0 rounded-md bg-[#17243D] px-2.5 py-1.5 font-display text-[9px] font-semibold text-white transition-colors hover:bg-[#2F4375] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375]">
            {busy ? 'Đang đọc...' : 'Đọc cấu hình'}
          </button>
        ) : (
          <span className="shrink-0 font-display text-[9px] text-[#2F4375]">Đang xem trước</span>
        )}
      </div>

      {!preview && (
        <label className="mt-1.5 flex items-center gap-1.5 font-display text-[9px] text-[#2F4375]">
          <input type="checkbox" checked={includeHostname} onChange={(event) => setIncludeHostname(event.target.checked)} disabled={busy} />
          Đọc tên máy
        </label>
      )}
    </section>
    {previewHost ? createPortal(review, previewHost) : review}
  </>;
}

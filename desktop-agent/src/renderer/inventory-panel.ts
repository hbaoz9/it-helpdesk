import type { AgentSnapshot } from '../shared/contracts.js';
import type { InventoryPreview } from '../shared/hardware.js';

function element<T extends HTMLElement>(id: string) {
  const item = document.getElementById(id);
  if (!item) throw new Error('Missing inventory element.');
  return item as T;
}

export function createInventoryPanel() {
  const read = element<HTMLButtonElement>('inventory-read');
  const send = element<HTMLButtonElement>('inventory-send');
  const cancel = element<HTMLButtonElement>('inventory-cancel');
  const includeName = element<HTMLInputElement>('inventory-include-hostname');
  const sendName = element<HTMLInputElement>('inventory-send-hostname');
  const status = element('inventory-status');
  const pane = element('inventory-preview');
  const target = element('inventory-target');
  const fields = element('inventory-fields');
  let context: { userId: string; deviceId: string; url: string } | undefined;
  let preview: InventoryPreview | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;

  function clear() {
    generation++;
    preview = undefined;
    if (expiry) clearTimeout(expiry);
    pane.hidden = true;
    fields.replaceChildren();
    target.textContent = '';
    sendName.checked = false;
    send.disabled = true;
    read.disabled = !context;
    status.textContent = '';
  }

  read.addEventListener('click', () => {
    if (!context) return;
    clear();
    const version = generation;
    read.disabled = true;
    status.textContent = 'Đang xác minh tài sản và đọc cấu hình…';
    void window.smartDeskAgent.prepareInventory(context.deviceId, includeName.checked).then((result) => {
      if (generation !== version) return;
      preview = result;
      target.textContent = `Tài sản đích: ${result.target.assetTag} · ${result.target.assetName}`;
      const h = result.hardware;
      const size = (value?: string) => value === undefined ? undefined : `${(Number(value) / 1024 ** 3).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} GiB`;
      const rows = [
        ['Tên máy', h.hostname], ['Hệ điều hành', h.osName], ['Phiên bản', h.osVersion],
        ['CPU', h.cpuModel], ['Bộ xử lý logic', h.logicalCpus],
        ['RAM', size(h.ramBytes)], ['Dung lượng ổ Windows', size(h.capacityBytes)],
        ['Dung lượng còn trống', size(h.freeBytes)], ['Hãng', h.manufacturer], ['Model', h.model],
      ] as const;
      for (const [label, value] of rows) {
        const name = document.createElement('dt');
        name.textContent = label;
        const detail = document.createElement('dd');
        detail.textContent = value == null ? 'Không có dữ liệu' : String(value);
        fields.append(name, detail);
      }
      element('inventory-send-hostname-label').hidden = !h.hostname;
      sendName.checked = false;
      pane.hidden = false;
      send.disabled = false;
      status.textContent = 'Kiểm tra thông tin trước khi gửi.';
      expiry = setTimeout(() => {
        clear();
        status.textContent = 'Bản xem trước đã hết hạn. Hãy đọc lại.';
      }, Math.max(0, result.expiresAt - Date.now()));
    }).catch((error: unknown) => {
      if (generation === version) status.textContent = error instanceof Error ? error.message : 'Không thể đọc cấu hình.';
    }).finally(() => {
      if (generation === version) read.disabled = !context;
    });
  });

  send.addEventListener('click', () => {
    if (!context || !preview) return;
    const version = generation;
    send.disabled = true;
    read.disabled = true;
    status.textContent = 'Đang gửi cấu hình…';
    void window.smartDeskAgent.submitInventory(context.deviceId, preview.id, sendName.checked).then((receipt) => {
      if (generation !== version) return;
      clear();
      status.textContent = `Đã đồng bộ: ${new Date(receipt.receivedAt).toLocaleString('vi-VN')}`;
    }).catch((error: unknown) => {
      if (generation === version) status.textContent = error instanceof Error ? error.message : 'Không thể gửi cấu hình.';
    }).finally(() => {
      if (generation === version) {
        send.disabled = !preview;
        read.disabled = !context;
      }
    });
  });

  cancel.addEventListener('click', () => {
    clear();
    void window.smartDeskAgent.discardInventory().catch(() => {});
  });

  return (state: AgentSnapshot) => {
    const next = state.user && state.selectedDeviceId
      ? { userId: state.user.id, deviceId: state.selectedDeviceId, url: state.apiBaseUrl } : undefined;
    if (context?.userId === next?.userId && context?.deviceId === next?.deviceId && context?.url === next?.url) return;
    context = next;
    includeName.checked = false;
    clear();
  };
}

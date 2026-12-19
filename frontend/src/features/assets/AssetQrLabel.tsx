import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Modal, QRCode } from 'antd';
import { PrinterOutlined, QrcodeOutlined } from '@ant-design/icons';
import type { AssetRecord } from '../../shared/api/types';
import { reportQrUrl } from './quickReport';
import labelStyles from './AssetQrLabel.css?inline';
import './AssetQrLabel.css';

export default function AssetQrLabel({ asset }: { asset: Pick<AssetRecord, 'id' | 'name' | 'code'> }) {
  const [open, setOpen] = useState(false);
  const [printFailed, setPrintFailed] = useState(false);
  const label = useRef<HTMLDivElement>(null);
  const printFrame = useRef<HTMLIFrameElement | null>(null);
  const url = reportQrUrl(import.meta.env.VITE_PUBLIC_APP_ORIGIN, asset.id, import.meta.env.PROD);

  useEffect(() => () => printFrame.current?.remove(), []);

  function printLabel() {
    if (!label.current || !url) return;
    setPrintFailed(false);
    printFrame.current?.remove();
    const frame = document.createElement('iframe');
    frame.title = 'Bản in tem SmartDesk';
    frame.className = 'asset-qr-print-frame';
    document.body.append(frame);
    printFrame.current = frame;
    try {
      const target = frame.contentDocument;
      const view = frame.contentWindow;
      if (!target || !view) throw new Error('Print document unavailable');
      target.title = 'Tem tài sản SmartDesk';
      const styles = target.createElement('style');
      styles.textContent = `@page { size: A4; margin: 12mm; } body { margin: 0; } ${labelStyles}`;
      target.head.append(styles);
      target.body.append(target.importNode(label.current, true));
      view.addEventListener('afterprint', () => frame.remove(), { once: true });
      view.focus();
      view.print();
    } catch {
      frame.remove();
      setPrintFailed(true);
    }
  }

  return <>
    <Button icon={<QrcodeOutlined />} onClick={() => { setPrintFailed(false); setOpen(true); }}>Tem QR</Button>
    <Modal title="Tem QR tài sản" open={open} onCancel={() => setOpen(false)} destroyOnHidden
      footer={<>
        <Button onClick={() => setOpen(false)}>Đóng</Button>
        <Button type="primary" icon={<PrinterOutlined />} disabled={!url} onClick={printLabel}>In / Lưu PDF</Button>
      </>}
    >
      {!url ? <Alert type="warning" showIcon title="Chưa có địa chỉ SmartDesk hợp lệ"
        description="Cấu hình VITE_PUBLIC_APP_ORIGIN bằng địa chỉ LAN hoặc HTTPS mà điện thoại có thể truy cập." />
        : <div className="asset-qr-preview">
          <div className="asset-qr-label" ref={label}>
            <div className="asset-qr-copy">
              <strong className="asset-qr-brand">SmartDesk</strong>
              <span className={asset.name.length > 60 ? 'asset-qr-name asset-qr-name-long' : 'asset-qr-name'}>{asset.name}</span>
              <span className="asset-qr-code">{asset.code}</span>
            </div>
            <QRCode value={url} type="svg" errorLevel="M" marginSize={4} size={128}
              bordered={false} color="#000" bgColor="#fff" className="asset-qr-symbol" />
            <span className="asset-qr-instruction">Quét mã QR để báo sự cố</span>
          </div>
        </div>}
      {printFailed && <Alert type="error" showIcon title="Không thể mở hộp thoại in. Vui lòng thử lại." />}
    </Modal>
  </>;
}

export function formatHardwareGiB(value: string | null | undefined): string {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return 'Không có dữ liệu';
  const amount = Number(value) / 1024 ** 3;
  if (!Number.isFinite(amount)) return 'Không có dữ liệu';
  if (amount > 0 && amount < 0.005) return '<0,01 GiB';
  return `${amount.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} GiB`;
}

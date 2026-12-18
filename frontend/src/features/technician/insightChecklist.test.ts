import { describe, expect, it } from 'vitest';
import { insightChecklist } from './insightChecklist';

describe('Insight checklist', () => {
  it.each([
    ['Mạng & Kết nối (Network / Wi-Fi / VPN)', 'kết nối'],
    ['Thiết bị phần cứng (PC / Laptop / Máy in)', 'dây kết nối'],
    ['Phần mềm & Ứng dụng nghiệp vụ', 'phiên bản'],
    ['Tài khoản & Quyền truy cập (Email / Portal)', 'không yêu cầu cung cấp mật khẩu'],
    ['Danh mục mới', 'điều kiện tái hiện'],
    ['constructor', 'điều kiện tái hiện'],
  ])('provides safe checks for %s', (category, expected) => {
    const steps = insightChecklist(category);
    expect(steps).toHaveLength(2);
    expect(steps.join(' ')).toContain(expected);
  });
});

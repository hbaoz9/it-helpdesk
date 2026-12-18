import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AssetDashboardSummary } from '../../shared/api/types';
import AssetDashboardPage, { AssetDashboardContent } from './AssetDashboardPage';

const empty: AssetDashboardSummary = {
  total: 0,
  byStatus: {},
  activeAssignments: 0,
  activeMaintenance: 0,
  activeCategories: 0,
  categoryCounts: [],
  attention: { poorCondition: 0, damagedCondition: 0, lostAssets: 0, overdueMaintenance: 0 },
  warranty: { expired: 0, expiringWithin30Days: 0, items: [] },
};

describe('Asset Overview', () => {
  it('keeps the page title and refresh while navigation remains in the workspace shell', () => {
    const html = renderToStaticMarkup(<AssetDashboardPage />);
    const header = html.match(/<header class="ao-header">([\s\S]*?)<\/header>/)?.[1];
    expect(header).toContain('Tổng quan tài sản CNTT');
    expect(header).toContain('Làm mới');
    expect(header).not.toMatch(/<a\b/);
    expect(html).toContain('Đang tải tổng quan tài sản');
  });

  it('keeps four core KPIs and shows zero and empty states without warning colors', () => {
    const html = renderToStaticMarkup(<AssetDashboardContent data={{ ...empty, byStatus: { AVAILABLE: 0 } }} />);
    expect(html.match(/class="ant-statistic /g)).toHaveLength(4);
    expect(html).toContain('Chưa có dữ liệu theo trạng thái');
    expect(html).toContain('Chưa có tài sản trong các danh mục');
    expect(html).toContain('Không có tài sản sắp hết bảo hành');
    expect(html).not.toMatch(/ant-tag-(error|warning)/);
  });

  it('uses the API total and status counts without folding or inventing counts', () => {
    const html = renderToStaticMarkup(<AssetDashboardContent data={{
      ...empty,
      total: 27,
      byStatus: { ASSIGNED: 10, AVAILABLE: 3, DISPOSED: 0, MIGRATED: 2 },
    }} />);
    expect(html).toContain('<strong>27</strong> tài sản');
    expect(html).toContain('flex-grow:10');
    expect(html).toContain('flex-grow:3');
    expect(html).toContain('MIGRATED');
    expect(html).not.toContain('Đã thanh lý');
  });

  it('ranks populated categories and retains names and counts for zero categories', () => {
    const longName = 'DanhMục'.repeat(50);
    const html = renderToStaticMarkup(<AssetDashboardContent data={{
      ...empty,
      categoryCounts: [
        { id: '1', name: 'Máy in', count: 4 },
        { id: '2', name: 'Kho dự phòng', count: 0 },
        { id: '3', name: longName, count: 8 },
      ],
    }} />);
    expect(html.indexOf(longName)).toBeLessThan(html.indexOf('Máy in'));
    expect(html).toContain('width:50%');
    expect(html).toContain('1 danh mục chưa có tài sản');
    expect(html).toContain('Kho dự phòng');
  });

  it('distinguishes expired totals from upcoming rows and preserves PostgreSQL calendar dates', () => {
    const html = renderToStaticMarkup(<AssetDashboardContent data={{
      ...empty,
      attention: { ...empty.attention, lostAssets: 2, overdueMaintenance: 1 },
      warranty: {
        expired: 5, expiringWithin30Days: 12,
        items: [{
          id: 'a1', name: 'Máy trạm QA', assetTag: 'AST-QA', warrantyExpires: '2026-12-30T00:00:00.000Z',
          category: { id: 'pc', name: 'Máy tính' },
        }],
      },
    }} />);
    expect(html).toContain('Đã hết bảo hành');
    expect(html).toContain('ant-tag-error');
    expect(html).toContain('ant-tag-warning');
    expect(html).toContain('12 tài sản trong 30 ngày');
    expect(html).toContain('Hiển thị 1 tài sản gần hết hạn nhất');
    expect(html).toContain('Máy trạm QA');
    expect(html).toContain('AST-QA');
    expect(html).toMatch(/<time dateTime="2026-12-30T00:00:00\.000Z">30\/12\/2026<\/time>/);
  });
});

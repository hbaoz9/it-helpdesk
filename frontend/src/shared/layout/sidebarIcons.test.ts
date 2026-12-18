import { describe, expect, it } from 'vitest';
import { menu } from '../../app/workspaces';
import { sidebarIcons } from './sidebarIcons';

describe('workspace sidebar icons', () => {
  it.each(['admin', 'supervisor', 'technician', 'requester'] as const)(
    'uses a distinct icon for every %s navigation item',
    (workspace) => {
      const items = menu.filter((item) => item.workspace === workspace);
      const icons = items.map((item) => sidebarIcons[item.path]);
      expect(icons).not.toContain(undefined);
      expect(new Set(icons).size).toBe(items.length);
    },
  );

  it.each(['assets', 'assets/dashboard', 'asset-maintenance', 'asset-history'] as const)(
    'keeps %s consistent across asset management workspaces',
    (path) => {
      expect(sidebarIcons[`/technician/${path}`]).toBe(sidebarIcons[`/supervisor/${path}`]);
      expect(sidebarIcons[`/admin/${path}`]).toBe(sidebarIcons[`/supervisor/${path}`]);
    },
  );

  it('uses the same icon for asset assignments in Supervisor and Admin', () => {
    expect(sidebarIcons['/supervisor/assets/assignments']).toBe(sidebarIcons['/admin/assets/assignments']);
  });
});

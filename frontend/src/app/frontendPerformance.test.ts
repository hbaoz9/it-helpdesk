import { describe, expect, it } from 'vitest';
import appRouterRaw from './AppRouter.tsx?raw';
import roleWorkspaceRaw from '../shared/components/RoleWorkspace.tsx?raw';
import viteConfigRaw from '../../vite.config.ts?raw';

describe('H04 Frontend Performance route code-splitting & vendor chunking', () => {
  it('lazy-loads public pages and all four internal role workspaces with Suspense', () => {
    expect(appRouterRaw).toContain('Suspense');
    expect(appRouterRaw).toContain("import('../pages/LandingPage')");
    expect(appRouterRaw).toContain("import('../pages/LoginPage')");
    expect(appRouterRaw).toContain("import('../shared/layout/AppShell')");
    expect(appRouterRaw).toContain(
      "import('../features/requester/RequesterHomePage')",
    );
    expect(appRouterRaw).toContain(
      "import('../features/technician/TechnicianHomePage')",
    );
    expect(appRouterRaw).toContain(
      "import('../features/supervisor/SupervisorHomePage')",
    );
    expect(appRouterRaw).toContain(
      "import('../features/admin/AdminHomePage')",
    );
    expect(appRouterRaw).toContain("import('../features/assets/AssetPages')");
  });

  it('configures Rolldown vendor chunk groups and async banner image decoding', () => {
    expect(viteConfigRaw).toContain('codeSplitting');
    expect(viteConfigRaw).toContain('vendor-react');
    expect(viteConfigRaw).toContain('vendor-antd');
    expect(viteConfigRaw).toContain('vendor-motion');
    expect(roleWorkspaceRaw).toContain('decoding="async"');
  });
});

import { describe, expect, it } from 'vitest';
import { homePath } from '../../app/workspaces';
import type { RoleCode } from '../../shared/api/types';

function resolveLandingCta(roles: RoleCode[] | null) {
  return {
    destination: roles ? homePath(roles) : '/login',
    headerLabel: roles ? 'Vào workspace' : 'Đăng nhập',
    footerLabel: roles ? 'Vào workspace hệ thống' : 'Đăng nhập hệ thống',
  };
}

describe('Landing Page CTA & Role Workspace Routing', () => {
  it('routes unauthenticated visitors to /login with login labels', () => {
    expect(resolveLandingCta(null)).toEqual({
      destination: '/login',
      headerLabel: 'Đăng nhập',
      footerLabel: 'Đăng nhập hệ thống',
    });
  });

  it('routes each of the four roles to its respective workspace path', () => {
    expect(resolveLandingCta(['REQUESTER']).destination).toBe('/requester');
    expect(resolveLandingCta(['TECHNICIAN']).destination).toBe('/technician');
    expect(resolveLandingCta(['SUPERVISOR']).destination).toBe('/supervisor');
    expect(resolveLandingCta(['ADMIN']).destination).toBe('/admin');
  });

  it('prioritizes higher privilege workspace when user holds multiple roles', () => {
    expect(resolveLandingCta(['REQUESTER', 'TECHNICIAN']).destination).toBe(
      '/technician',
    );
    expect(resolveLandingCta(['TECHNICIAN', 'SUPERVISOR']).destination).toBe(
      '/supervisor',
    );
    expect(resolveLandingCta(['REQUESTER', 'ADMIN']).destination).toBe(
      '/admin',
    );
  });
});

import { describe, expect, it } from 'vitest';
import { loginDestination } from './loginDestination';

const asset = 'e8ae60e9-7a14-40ce-ba1a-35269d5dea27';

describe('login destination', () => {
  it.each([
    ['ADMIN', '/admin'],
    ['SUPERVISOR', '/supervisor'],
    ['TECHNICIAN', '/technician'],
    ['REQUESTER', '/requester'],
  ] as const)('routes ordinary %s login to its workspace', (role, path) => {
    expect(loginDestination([role], '')).toBe(path);
  });

  it('preserves a valid QR target for Requester, even with another role', () => {
    expect(loginDestination(['ADMIN', 'REQUESTER'], `?reportAsset=${asset.toUpperCase()}`))
      .toBe(`/requester/tickets/new?assetId=${asset}`);
  });

  it.each(['ADMIN', 'SUPERVISOR', 'TECHNICIAN'] as const)('denies QR access to %s', (role) => {
    expect(loginDestination([role], `?reportAsset=${asset}`)).toBeNull();
  });

  it('ignores external, malformed or repeated redirect inputs', () => {
    expect(loginDestination(['REQUESTER'], '?next=//example.invalid&reportAsset=https://example.invalid')).toBe('/requester');
    expect(loginDestination(['REQUESTER'], `?reportAsset=${asset}&reportAsset=${asset}`)).toBe('/requester');
    expect(loginDestination(['REQUESTER'], `?next=//example.invalid&reportAsset=${asset}`))
      .toBe(`/requester/tickets/new?assetId=${asset}`);
  });
});

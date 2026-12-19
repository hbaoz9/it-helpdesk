import { describe, expect, it } from 'vitest';
import { reportAssetId, reportLoginPath, reportQrUrl, reportTicketPath } from './quickReport';

const assetId = 'a58456d7-5000-4000-8000-b00000000000';
const ticketPath = `/requester/tickets/new?assetId=${assetId}`;

describe('QuickReport links', () => {
  it('preserves only the validated asset through sign-in', () => {
    const loginPath = reportLoginPath('/requester/tickets/new', `?assetId=${assetId.toUpperCase()}&next=https://other.example`);
    expect(loginPath).toBe(`/login?reportAsset=${assetId}`);
    const assetAfterLogin = reportAssetId(new URL(loginPath, 'https://helpdesk.example').search);
    expect(reportTicketPath(assetAfterLogin!)).toBe(ticketPath);
  });

  it('ignores unrelated routes, external destinations and duplicate or malformed values', () => {
    expect(reportLoginPath('/requester/tickets', `?assetId=${assetId}`)).toBe('/login');
    expect(reportLoginPath('/requester/tickets/new', '?assetId=%2F%2Fother.example')).toBe('/login');
    expect(reportAssetId('?reportAsset=https://other.example')).toBeNull();
    expect(reportAssetId(`?reportAsset=${assetId}&reportAsset=${assetId}`)).toBeNull();
  });

  it('builds URLs for a LAN development host or HTTPS deployment without additional data', () => {
    expect(reportQrUrl('http://192.168.1.20:5174/', assetId, false)).toBe(`http://192.168.1.20:5174${ticketPath}`);
    expect(reportQrUrl('https://helpdesk.example', assetId, true)).toBe(`https://helpdesk.example${ticketPath}`);
    expect(reportQrUrl('http://helpdesk.example', assetId, true)).toBeNull();
    expect(reportQrUrl('https://helpdesk.example', 'not-a-uuid', true)).toBeNull();
  });

  it.each([
    undefined, '', 'localhost:5174', 'http://localhost.:5174', 'http://app.localhost',
    'http://127.1', 'http://2130706433', 'http://0.0.0.0', 'http://[::]', 'http://[::1]',
    'http://[::ffff:127.0.0.1]', 'https://user:pass@helpdesk.example',
    'https://helpdesk.example/app', 'https://helpdesk.example/?token=x', 'https://helpdesk.example/#fragment',
  ])('refuses to print an invalid or local-only origin: %s', (origin) => {
    expect(reportQrUrl(origin, assetId, false)).toBeNull();
  });
});

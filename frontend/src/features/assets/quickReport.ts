const ticketPath = '/requester/tickets/new';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function reportAssetId(search: string, key: 'reportAsset' | 'assetId' = 'reportAsset') {
  const values = new URLSearchParams(search).getAll(key);
  return values.length === 1 && uuid.test(values[0]) ? values[0].toLowerCase() : null;
}

export function reportTicketPath(assetId: string) {
  return `${ticketPath}?${new URLSearchParams({ assetId })}`;
}

export function reportLoginPath(pathname: string, search: string) {
  const assetId = pathname === ticketPath ? reportAssetId(search, 'assetId') : null;
  return assetId ? `/login?${new URLSearchParams({ reportAsset: assetId })}` : '/login';
}

export function reportQrUrl(origin: string | undefined, assetId: string, requireHttps: boolean) {
  const configured = origin?.trim() ?? '';
  if (!uuid.test(assetId) || !/^https?:\/\/[^\s/\\?#@]+\/?$/i.test(configured)) return null;
  try {
    const parsed = new URL(configured);
    const host = parsed.hostname.replace(/\.$/, '');
    // URL normalizes non-canonical IPv4, including numeric and octal loopback.
    if (host === 'localhost' || host.endsWith('.localhost') || host === 'localhost.localdomain' ||
        /^(127|0)\./.test(host) || host === '[::]' || host === '[::1]' || host.startsWith('[::ffff:') ||
        (requireHttps && parsed.protocol !== 'https:')) return null;
    return new URL(reportTicketPath(assetId.toLowerCase()), parsed.origin).href;
  } catch {
    return null;
  }
}

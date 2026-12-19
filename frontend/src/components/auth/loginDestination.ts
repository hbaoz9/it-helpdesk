import { homePath } from '../../app/workspaces';
import { reportAssetId, reportTicketPath } from '../../features/assets/quickReport';
import type { RoleCode } from '../../shared/api/types';

export function loginDestination(roles: RoleCode[], search: string): string | null {
  const assetId = reportAssetId(search);
  if (!assetId) return homePath(roles);
  return roles.includes('REQUESTER') ? reportTicketPath(assetId) : null;
}

import type { AssetStatus } from '../../shared/api/types';

export const assetStatusLabels: Record<AssetStatus, string> = {
  AVAILABLE: 'Khả dụng',
  ASSIGNED: 'Đang sử dụng',
  UNDER_MAINTENANCE: 'Đang bảo trì',
  RETIRED: 'Ngừng sử dụng',
  DISPOSED: 'Đã thanh lý',
  LOST: 'Báo mất',
};

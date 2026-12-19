export const assetDeviceActionLabels = {
  ASSET_DEVICE_LINK_CONFIRMED: 'Liên kết thiết bị với tài sản',
  ASSET_DEVICE_LINK_ENDED: 'Hủy liên kết thiết bị',
  ASSET_HARDWARE_SYNCED: 'Đồng bộ cấu hình phần cứng',
};

export function isAssetDeviceAction(action: string): action is keyof typeof assetDeviceActionLabels {
  return Object.hasOwn(assetDeviceActionLabels, action);
}

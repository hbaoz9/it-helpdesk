import { describe, expect, it } from 'vitest';
import type { TicketStatus } from '../../shared/api/types';
import { getRemoteSessionTransitionBlockReason } from './remoteTicketStatus';

const blockLabels: Record<TicketStatus, string | null> = {
  NEW: 'Mới tạo',
  TRIAGED: 'Đã phân loại',
  ASSIGNED: null,
  IN_PROGRESS: null,
  WAITING_REQUESTER: 'Chờ phản hồi',
  RESOLVED: 'Đã giải quyết',
  CLOSED: 'Đã đóng',
  REJECTED: 'Từ chối',
};

describe('Remote session request and start ticket-status gate', () => {
  it.each(Object.keys(blockLabels) as TicketStatus[])('%s', (status) => {
    const reason = getRemoteSessionTransitionBlockReason(status);
    const expectedLabel = blockLabels[status];
    if (expectedLabel === null) {
      expect(reason).toBeNull();
    } else {
      expect(reason).toContain(expectedLabel);
      expect(reason).toContain('đã phân công hoặc đang xử lý');
    }
  });
});

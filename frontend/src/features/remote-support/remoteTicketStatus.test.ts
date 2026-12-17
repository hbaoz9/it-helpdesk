import { describe, expect, it } from 'vitest';
import type { TicketStatus } from '../../shared/api/types';
import { getRemoteSessionTransitionBlockReason } from './remoteTicketStatus';

const allowed: Record<TicketStatus, boolean> = {
  NEW: false,
  TRIAGED: false,
  ASSIGNED: true,
  IN_PROGRESS: true,
  WAITING_REQUESTER: false,
  RESOLVED: false,
  CLOSED: false,
  REJECTED: false,
};

describe('Remote session request and start ticket-status gate', () => {
  it.each(Object.keys(allowed) as TicketStatus[])('%s', (status) => {
    const reason = getRemoteSessionTransitionBlockReason(status);
    if (allowed[status]) {
      expect(reason).toBeNull();
    } else {
      expect(reason).toContain(status);
      expect(reason).toContain('đã phân công hoặc đang xử lý');
    }
  });
});

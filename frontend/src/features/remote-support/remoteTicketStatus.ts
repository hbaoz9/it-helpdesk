import { STATUS_METADATA } from '../../shared/components/tickets/ticketMetadata';
import type { TicketStatus } from '../../shared/api/types';

// Start and request share a ticket-status gate, unlike managing an existing session.
export function getRemoteSessionTransitionBlockReason(status: TicketStatus): string | null {
  if (status === 'ASSIGNED' || status === 'IN_PROGRESS') return null;

  return `Ticket đang ở trạng thái ${STATUS_METADATA[status].label}. Chỉ có thể gửi yêu cầu hoặc bắt đầu phiên hỗ trợ từ xa khi Ticket đã phân công hoặc đang xử lý.`;
}

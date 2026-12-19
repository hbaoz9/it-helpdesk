import type { TicketPriority, TicketStatus } from '../../types/ticket';

export const STATUS_METADATA: Record<
  TicketStatus,
  { label: string; color: string }
> = {
  NEW: { label: 'Mới tạo', color: 'blue' },
  TRIAGED: { label: 'Đã phân loại', color: 'cyan' },
  ASSIGNED: { label: 'Đã phân công', color: 'geekblue' },
  IN_PROGRESS: { label: 'Đang xử lý', color: 'processing' },
  WAITING_REQUESTER: {
    label: 'Chờ phản hồi',
    color: 'warning',
  },
  RESOLVED: { label: 'Đã giải quyết', color: 'success' },
  CLOSED: { label: 'Đã đóng', color: 'default' },
  REJECTED: { label: 'Từ chối', color: 'error' },
};

export const PRIORITY_METADATA: Record<
  TicketPriority,
  { label: string; color: string }
> = {
  P1: { label: 'P1 · Khẩn cấp', color: 'red' },
  P2: { label: 'P2 · Cao', color: 'volcano' },
  P3: { label: 'P3 · Trung bình', color: 'gold' },
  P4: { label: 'P4 · Thấp', color: 'green' },
};

export const UNASSIGNED_ASSIGNEE = 'Chưa phân công';

export const assessmentLevelLabels = { LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao' };

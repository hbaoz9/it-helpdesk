import { useLayoutEffect, useMemo, useState } from 'react';
import { getSupervisorTicketCount, getTickets, type TicketFilters } from '../../shared/api/tickets';
import type { TicketRecord } from '../../shared/api/types';

interface PageRequest {
  filters: TicketFilters | null;
  page: number;
  pageSize: number;
  reload: number;
}

interface PageResult {
  request: PageRequest;
  rows: TicketRecord[];
  total: number;
  error: string | null;
}

export function useSupervisorTicketPage(
  filters: TicketFilters | null,
  page: number,
  pageSize: number,
  reload: number,
  setPage: (page: number) => void,
) {
  const [result, setResult] = useState<PageResult | null>(null);
  const request = useMemo(() => ({ filters, page, pageSize, reload }), [filters, page, pageSize, reload]);

  // Invalidate the previous request at commit, including its ability to change the page.
  useLayoutEffect(() => {
    const { filters, page, pageSize } = request;
    if (!filters) return;
    let active = true;
    const timer = setTimeout(() => {
      void Promise.all([
        getTickets({ ...filters, page, limit: pageSize }),
        getSupervisorTicketCount(filters),
      ]).then(([rows, total]) => {
        if (!active) return;
        const lastPage = Math.max(1, Math.ceil(total / pageSize));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setResult({ request, rows, total, error: null });
      }).catch((cause: unknown) => {
        if (!active) return;
        setResult({
          request,
          rows: [],
          total: 0,
          error: cause instanceof Error ? cause.message : 'Không tải được dữ liệu Ticket.',
        });
      });
    }, filters.search ? 250 : 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [request, setPage]);

  const current = filters && result?.request === request ? result : null;
  return {
    rows: current?.rows ?? [],
    total: current?.total ?? 0,
    error: current?.error ?? null,
    loading: filters !== null && current === null,
  };
}

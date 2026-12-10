import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  ArrowRightOutlined,
  CloseOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { Alert, Spin, Tag, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import type {
  AssetCondition,
  AssetRecord,
  AssetStatus,
  TicketRecord,
} from '../api/types';
import { getMyAssignedAssets } from '../api/assets';
import { getRequesterTicketCount, getTickets } from '../api/tickets';
import { STATUS_METADATA } from '../../features/requester/ticketMetadata';
import './GlobalQuickSearch.css';

type SearchResult =
  | { kind: 'action'; key: string }
  | { kind: 'ticket'; key: string; ticket: TicketRecord }
  | { kind: 'asset'; key: string; asset: AssetRecord };

const QUICK_ACTION_TERMS = normalizeText(
  'Tạo yêu cầu hỗ trợ IT mới Tạo yêu cầu mới Gửi yêu cầu hỗ trợ IT',
);

const assetConditions: Record<AssetCondition, string> = {
  NEW: 'Mới',
  GOOD: 'Tốt',
  FAIR: 'Khá',
  POOR: 'Kém',
  DAMAGED: 'Hư hỏng',
};

const assetStatuses: Record<AssetStatus, string> = {
  AVAILABLE: 'Khả dụng',
  ASSIGNED: 'Đang sử dụng',
  UNDER_MAINTENANCE: 'Đang bảo trì',
  RETIRED: 'Ngừng sử dụng',
  DISPOSED: 'Đã thanh lý',
  LOST: 'Báo mất',
};

function normalizeText(value: string) {
  return value
    .trim()
    .toLocaleLowerCase('vi-VN')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function matchesAsset(asset: AssetRecord, query: string) {
  const searchText = normalizeText([
    asset.code,
    asset.name,
    asset.brand,
    asset.model,
    asset.serialNumber,
    asset.category.name,
  ].filter(Boolean).join(' '));
  return searchText.includes(query);
}

function getAssetIndicator(asset: AssetRecord) {
  return asset.condition
    ? assetConditions[asset.condition]
    : assetStatuses[asset.status];
}

export default function GlobalQuickSearch() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [recentTickets, setRecentTickets] = useState<TicketRecord[]>([]);
  const [recentTicketCount, setRecentTicketCount] = useState(0);
  const [searchedTickets, setSearchedTickets] = useState<TicketRecord[]>([]);
  const [searchedTicketCount, setSearchedTicketCount] = useState(0);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [initialLoading, setInitialLoading] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [ticketError, setTicketError] = useState(false);
  const [assetError, setAssetError] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const initialRequestRef = useRef(false);

  const loadInitialData = useCallback(() => {
    if (initialRequestRef.current) return;
    initialRequestRef.current = true;
    setInitialLoading(true);
    setTicketError(false);
    setAssetError(false);

    Promise.allSettled([
      getTickets({ scope: 'requested', limit: 5 }),
      getRequesterTicketCount({ scope: 'requested' }),
      getMyAssignedAssets(),
    ]).then(([ticketsResult, countResult, assetsResult]) => {
      if (ticketsResult.status === 'fulfilled') {
        setRecentTickets(ticketsResult.value);
      } else {
        setTicketError(true);
      }
      if (countResult.status === 'fulfilled') {
        setRecentTicketCount(countResult.value);
      } else {
        setTicketError(true);
      }
      if (assetsResult.status === 'fulfilled') {
        setAssets(assetsResult.value);
      } else {
        setAssetError(true);
      }
      setInitialLoaded(true);
    }).finally(() => {
      initialRequestRef.current = false;
      setInitialLoading(false);
    });
  }, []);

  const openPanel = useCallback(() => {
    setOpen(true);
    if (!initialLoaded) loadInitialData();
  }, [initialLoaded, loadInitialData]);

  const closePanel = useCallback(() => {
    setOpen(false);
    setQuery('');
    setSelectedIndex(0);
    setSearchLoading(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (open) {
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        closePanel();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (open) closePanel();
        else openPanel();
      }
    };
    document.addEventListener('keydown', handleShortcut);
    return () => document.removeEventListener('keydown', handleShortcut);
  }, [open, closePanel, openPanel]);

  useEffect(() => {
    if (!open || !initialLoaded || !query.trim()) return;
    let active = true;
    const term = query.trim();
    const timeout = window.setTimeout(() => {
      setSearchLoading(true);
      setTicketError(false);
      Promise.all([
        getTickets({ scope: 'requested', search: term, limit: 8 }),
        getRequesterTicketCount({ scope: 'requested', search: term }),
      ]).then(([found, count]) => {
        if (!active) return;
        setSearchedTickets(found);
        setSearchedTicketCount(count);
      }).catch(() => {
        if (active) setTicketError(true);
      }).finally(() => {
        if (active) setSearchLoading(false);
      });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [open, initialLoaded, query, reloadKey]);

  const normalizedQuery = normalizeText(query);
  const showAction = !normalizedQuery || QUICK_ACTION_TERMS.includes(normalizedQuery);
  const ticketResults = normalizedQuery ? searchedTickets : recentTickets;
  const ticketCount = normalizedQuery ? searchedTicketCount : recentTicketCount;
  const assetResults = normalizedQuery
    ? assets.filter((asset) => matchesAsset(asset, normalizedQuery))
    : assets;

  const selectableResults: SearchResult[] = [
    ...(showAction ? [{ kind: 'action' as const, key: 'create-ticket' }] : []),
    ...ticketResults.map((ticket) => ({ kind: 'ticket' as const, key: ticket.id, ticket })),
    ...assetResults.map((asset) => ({ kind: 'asset' as const, key: asset.id, asset })),
  ];

  const selectResult = (result: SearchResult) => {
    if (result.kind === 'action') {
      navigate('/requester/tickets/new');
    } else if (result.kind === 'ticket') {
      navigate(`/requester/tickets/${encodeURIComponent(result.ticket.id)}`);
    } else {
      navigate(`/requester/assets?asset=${encodeURIComponent(result.asset.id)}`);
    }
    closePanel();
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex((index) => Math.min(index + 1, selectableResults.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const selected = selectableResults[selectedIndex];
      if (selected) selectResult(selected);
    }
  };

  const renderTicket = (ticket: TicketRecord) => {
    const resultIndex = selectableResults.findIndex(
      (result) => result.kind === 'ticket' && result.ticket.id === ticket.id,
    );
    return (
      <button
        type="button"
        role="option"
        aria-selected={selectedIndex === resultIndex}
        className={`global-search-result${selectedIndex === resultIndex ? ' is-selected' : ''}`}
        key={ticket.id}
        onMouseEnter={() => setSelectedIndex(resultIndex)}
        onClick={() => selectResult({ kind: 'ticket', key: ticket.id, ticket })}
      >
        <strong className="global-search-result-code">{ticket.code}</strong>
        <span className="global-search-result-title" title={ticket.title}>
          {ticket.title}
        </span>
        <Tag color={STATUS_METADATA[ticket.status].color}>
          {STATUS_METADATA[ticket.status].label}
        </Tag>
      </button>
    );
  };

  const renderAsset = (asset: AssetRecord) => {
    const resultIndex = selectableResults.findIndex(
      (result) => result.kind === 'asset' && result.asset.id === asset.id,
    );
    return (
      <button
        type="button"
        role="option"
        aria-selected={selectedIndex === resultIndex}
        className={`global-search-result${selectedIndex === resultIndex ? ' is-selected' : ''}`}
        key={asset.id}
        onMouseEnter={() => setSelectedIndex(resultIndex)}
        onClick={() => selectResult({ kind: 'asset', key: asset.id, asset })}
      >
        <strong className="global-search-result-code">{asset.code}</strong>
        <span
          className="global-search-result-title"
          title={`${asset.name}${asset.model ? ` · ${asset.model}` : ''}`}
        >
          {asset.name}{asset.model ? ` · ${asset.model}` : ''}
        </span>
        <span className="global-search-status">{getAssetIndicator(asset)}</span>
      </button>
    );
  };

  const actionResultIndex = selectableResults.findIndex((result) => result.kind === 'action');
  const isSearching = initialLoading || searchLoading;
  const hasResults = selectableResults.length > 0;

  return (
    <div className="global-search">
      <button
        ref={triggerRef}
        type="button"
        className="global-search-trigger"
        aria-label="Mở tìm kiếm nhanh"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={openPanel}
      >
        <SearchOutlined />
        <span>Nhập mã ticket, tên thiết bị hoặc thao tác nhanh...</span>
        <kbd><span>Ctrl</span><span className="global-search-shortcut-plus">+</span><span>K</span></kbd>
      </button>

      {open && (
        <div
          className="global-search-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closePanel();
          }}
        >
          <section
            className="global-search-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Tìm kiếm nhanh"
            onMouseDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key !== 'Tab') return;
              const focusable = Array.from(
                event.currentTarget.querySelectorAll<HTMLElement>(
                  'input:not(:disabled), button:not(:disabled)',
                ),
              );
              const first = focusable[0];
              const last = focusable[focusable.length - 1];
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }}
          >
            <div className="global-search-input-row">
              <SearchOutlined className="global-search-input-icon" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                aria-label="Tìm ticket, thiết bị hoặc thao tác"
                placeholder="Nhập mã ticket, tên thiết bị hoặc thao tác nhanh..."
                onChange={(event) => {
                  setQuery(event.target.value);
                  setSelectedIndex(0);
                  setSearchedTickets([]);
                  setSearchedTicketCount(0);
                  setTicketError(false);
                  setSearchLoading(Boolean(event.target.value.trim()));
                }}
                onKeyDown={handleInputKeyDown}
              />
              {query && (
                <button
                  type="button"
                  className="global-search-clear"
                  aria-label="Xóa nội dung tìm kiếm"
                  onClick={() => {
                    setQuery('');
                    setSelectedIndex(0);
                    setSearchLoading(false);
                    inputRef.current?.focus();
                  }}
                >
                  <CloseOutlined />
                </button>
              )}
              <kbd className="global-search-escape">ESC</kbd>
            </div>

            <div className="global-search-results" role="list">
              {isSearching && (
                <div className="global-search-loading">
                  <Spin size="small" />
                  <span>Đang tìm kiếm...</span>
                </div>
              )}

              {showAction && (
                <section className="global-search-group" aria-label="Thao tác nhanh">
                  <h2>THAO TÁC NHANH</h2>
                  <div role="listbox" aria-label="Thao tác nhanh">
                    <button
                      type="button"
                      role="option"
                      aria-selected={selectedIndex === actionResultIndex}
                      className={`global-search-result global-search-action${selectedIndex === actionResultIndex ? ' is-selected' : ''}`}
                      onMouseEnter={() => setSelectedIndex(actionResultIndex)}
                      onClick={() => selectResult({ kind: 'action', key: 'create-ticket' })}
                    >
                      <span className="global-search-result-copy">
                        Tạo yêu cầu hỗ trợ IT mới
                      </span>
                      <span className="global-search-result-indicator">Action</span>
                    </button>
                  </div>
                </section>
              )}

              {(!normalizedQuery || !!ticketResults.length) && (
                <section className="global-search-group" aria-label="Yêu cầu hỗ trợ">
                  <h2>YÊU CẦU HỖ TRỢ ({initialLoading ? '…' : ticketCount})</h2>
                  {ticketResults.length ? (
                    <div role="listbox" aria-label="Kết quả yêu cầu hỗ trợ">
                      {ticketResults.map(renderTicket)}
                    </div>
                  ) : initialLoaded && !ticketError ? (
                    <div className="global-search-group-empty">Chưa có yêu cầu hỗ trợ.</div>
                  ) : null}
                </section>
              )}

              {(!normalizedQuery || !!assetResults.length) && (
                <section className="global-search-group" aria-label="Thiết bị cấp phát">
                  <h2>THIẾT BỊ CẤP PHÁT ({initialLoading ? '…' : assetResults.length})</h2>
                  {assetResults.length ? (
                    <div role="listbox" aria-label="Kết quả thiết bị cấp phát">
                      {assetResults.map(renderAsset)}
                    </div>
                  ) : initialLoaded && !assetError ? (
                    <div className="global-search-group-empty">
                      Chưa có thiết bị được cấp phát.
                    </div>
                  ) : null}
                </section>
              )}

              {!isSearching && !hasResults && !ticketError && !assetError && (
                <div className="global-search-empty">
                  <Typography.Text type="secondary">Không tìm thấy kết quả phù hợp.</Typography.Text>
                </div>
              )}

              {(ticketError || assetError) && (
                <Alert
                  className="global-search-error"
                  type="error"
                  showIcon
                  message="Một số kết quả chưa thể tải."
                  description="Kiểm tra kết nối rồi thử tải lại."
                  action={
                    <button
                      type="button"
                      onClick={() => {
                        setInitialLoaded(false);
                        setReloadKey((key) => key + 1);
                        loadInitialData();
                      }}
                    >
                      Thử lại
                    </button>
                  }
                />
              )}
            </div>

            <footer className="global-search-footer">
              <span><kbd>↑</kbd><kbd>↓</kbd> Di chuyển</span>
              <span><kbd>Enter</kbd> Mở kết quả</span>
              <span><kbd>Esc</kbd> Đóng</span>
              <ArrowRightOutlined />
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}

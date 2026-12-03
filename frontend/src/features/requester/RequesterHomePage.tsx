import { useEffect, useState } from 'react';
import { Alert, Button, ConfigProvider, Empty, Spin } from 'antd';
import { ArrowRightOutlined, PlusOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { getRequesterTicketCount, getTickets } from '../../shared/api/tickets';
import type { TicketRecord } from '../../shared/api/types';
import TicketTable from '../../shared/components/tickets/TicketTable';
import { toTicketRow } from '../../shared/components/tickets/ticketAdapter';
import { useAuth } from '../../shared/auth/useAuth';
import SmartDeskLogo from '../../shared/components/SmartDeskLogo';
import './RequesterHomePage.css';

const REQUESTER_HOME_THEME = {
  token: {
    colorPrimary: '#18181b',
    colorLink: '#18181b',
    colorLinkHover: '#52525b',
    borderRadius: 6,
    fontSize: 13.5,
  },
} as const;

export default function RequesterHomePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [counts, setCounts] = useState({ new: 0, inProgress: 0, resolved: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      getTickets({ scope: 'requested', limit: 5 }),
      getRequesterTicketCount({ status: 'NEW' }),
      getRequesterTicketCount({ status: 'IN_PROGRESS' }),
      getRequesterTicketCount({ status: 'RESOLVED' }),
    ])
      .then(([recent, newlyCreated, inProgress, resolved]) => {
        if (active) {
          setTickets(recent);
          setCounts({ new: newlyCreated, inProgress, resolved });
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error ? cause.message : 'Không tải được yêu cầu.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

  // Press 'N' (outside inputs) to quickly create a new ticket
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        navigate('/requester/tickets/new');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  const totalTracked = Math.max(
    1,
    counts.new + counts.inProgress + counts.resolved,
  );

  return (
    <ConfigProvider theme={REQUESTER_HOME_THEME}>
      <div className="rh-page">
        <div className="rh-header">
          <div className="rh-header-copy">
            <div className="rh-kicker-row">
              <span className="rh-kicker">REQUESTER / OVERVIEW</span>
              <span className="rh-telemetry-pill">
                <span className="rh-telemetry-dot" aria-hidden="true" />
                Hệ thống IT trực tuyến
              </span>
            </div>
            <h1 className="rh-title">Xin chào, {user?.fullName ?? 'bạn'}</h1>
            <p className="rh-subtitle">
              Theo dõi trạng thái xử lý sự cố và gửi yêu cầu kỹ thuật tới bộ
              phận IT.
            </p>
          </div>

          <Button
            type="primary"
            className="rh-btn-primary"
            icon={<PlusOutlined />}
            onClick={() => navigate('/requester/tickets/new')}
          >
            <span>Tạo yêu cầu mới</span>
            <kbd className="rh-kbd">N</kbd>
          </Button>
        </div>

        {/* High-Contrast Dark Obsidian AI Command Strip */}
        <div className="rh-triage-bar">
          <div className="rh-triage-left">
            <SmartDeskLogo size={40} variant="sidebar" />
            <div className="rh-triage-copy">
              <span className="rh-triage-badge">SMARTDESK AI DIAGNOSTICS</span>
              <h2 className="rh-triage-title">
                Gặp sự cố IT? Chẩn đoán nhanh trước khi tạo Ticket.
              </h2>
              <p className="rh-triage-desc">
                Mô tả triệu chứng để AI gợi ý các bước kiểm tra ban đầu, hoặc tự
                động dựng sẵn bản nháp sự cố chuẩn kỹ thuật.
              </p>
            </div>
          </div>

          <Button
            className="rh-btn-light"
            onClick={() => navigate('/requester/ai')}
          >
            Nhờ AI hỗ trợ <ArrowRightOutlined />
          </Button>
        </div>

        {!loading && !error && (
          <div>
            <div className="rh-section-header">
              <h2 className="rh-section-label">Yêu cầu hỗ trợ của bạn</h2>
            </div>

            <div className="rh-bezel">
              <div className="rh-stats-grid">
                <div className="rh-stat-card">
                  <div className="rh-stat-top">
                    <span className="rh-stat-label">Chờ tiếp nhận</span>
                    <span className="rh-stat-tag">
                      <span
                        className="rh-stat-dot rh-stat-dot--new"
                        aria-hidden="true"
                      />
                      NEW
                    </span>
                  </div>
                  <div className="rh-stat-value">{counts.new}</div>
                  <div className="rh-stat-bar">
                    <div
                      className="rh-stat-bar-fill"
                      style={{
                        width: `${Math.round((counts.new / totalTracked) * 100)}%`,
                        background: '#f59e0b',
                      }}
                    />
                  </div>
                </div>

                <div className="rh-stat-card">
                  <div className="rh-stat-top">
                    <span className="rh-stat-label">Đang xử lý</span>
                    <span className="rh-stat-tag">
                      <span
                        className="rh-stat-dot rh-stat-dot--progress"
                        aria-hidden="true"
                      />
                      IN_PROGRESS
                    </span>
                  </div>
                  <div className="rh-stat-value">{counts.inProgress}</div>
                  <div className="rh-stat-bar">
                    <div
                      className="rh-stat-bar-fill"
                      style={{
                        width: `${Math.round((counts.inProgress / totalTracked) * 100)}%`,
                        background: '#2563eb',
                      }}
                    />
                  </div>
                </div>

                <div className="rh-stat-card">
                  <div className="rh-stat-top">
                    <span className="rh-stat-label">Đã giải quyết</span>
                    <span className="rh-stat-tag">
                      <span
                        className="rh-stat-dot rh-stat-dot--resolved"
                        aria-hidden="true"
                      />
                      RESOLVED
                    </span>
                  </div>
                  <div className="rh-stat-value">{counts.resolved}</div>
                  <div className="rh-stat-bar">
                    <div
                      className="rh-stat-bar-fill"
                      style={{
                        width: `${Math.round((counts.resolved / totalTracked) * 100)}%`,
                        background: '#10b981',
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="rh-bezel">
          <div className="rh-table-card">
            <div className="rh-table-header">
              <div className="rh-table-title-group">
                <h2 className="rh-table-title">Yêu cầu gần đây</h2>
                {!loading && (
                  <span className="rh-table-count">{tickets.length}</span>
                )}
              </div>
              <Button
                className="rh-btn-ghost"
                onClick={() => navigate('/requester/tickets')}
              >
                Xem tất cả <ArrowRightOutlined />
              </Button>
            </div>

            <div className="rh-table-body">
              {error && (
                <Alert
                  className="rh-table-alert"
                  showIcon
                  type="error"
                  title="Không tải được yêu cầu"
                  description={error}
                />
              )}

              {loading ? (
                <div className="rh-loading">
                  <Spin />
                </div>
              ) : tickets.length === 0 && !error ? (
                <div className="rh-empty">
                  <Empty description="Bạn chưa có yêu cầu hỗ trợ nào">
                    <Button
                      type="primary"
                      className="rh-btn-primary"
                      onClick={() => navigate('/requester/tickets/new')}
                    >
                      Tạo yêu cầu đầu tiên
                    </Button>
                  </Empty>
                </div>
              ) : (
                !error && (
                  <TicketTable
                    tickets={tickets.slice(0, 5).map(toTicketRow)}
                    emptyText="Chưa có yêu cầu hỗ trợ"
                    onViewDetail={(ticket) =>
                      navigate(`/requester/tickets/${ticket.id}`)
                    }
                  />
                )
              )}
            </div>
          </div>
        </div>
      </div>
    </ConfigProvider>
  );
}

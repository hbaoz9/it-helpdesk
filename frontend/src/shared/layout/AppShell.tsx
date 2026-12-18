import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  BarChartOutlined,
  BellOutlined,
  CheckOutlined,
  DesktopOutlined,
  DownOutlined,
  ExportOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  HomeOutlined,
  LaptopOutlined,
  LogoutOutlined,
  MenuOutlined,
  PlusCircleOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  SettingOutlined,
  SwapOutlined,
  TeamOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Drawer,
  Dropdown,
  Empty,
  Layout,
  Menu,
  Popover,
  Spin,
  Tag,
  Typography,
  message,
} from 'antd';
import type { MenuProps } from 'antd';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/remoteSupport';
import { getMyAssignedAssets } from '../api/assets';
import { getRequesterTicketCount } from '../api/tickets';
import type { NotificationRecord } from '../api/types';
import { useAuth } from '../auth/useAuth';
import { menu, workspaces } from '../../app/workspaces';
import type { Workspace } from '../../app/workspaces';
import '../../features/requester/RequesterPage.css';
import '../../styles/InternalWorkspace.css';
import './AppShell.css';
import AIChatWidget from '../../features/ai/AIChatWidget';
import type { TicketAiDraft } from '../../features/requester/ticketAiDraft';
import GlobalQuickSearch from './GlobalQuickSearch';
import BrandMark from './BrandMark';
import { shellTokenStyle } from '../../app/designTokens';

const { Sider, Header, Content } = Layout;
const icons: Record<string, ReactNode> = {
  '/requester': <HomeOutlined />,
  '/requester/tickets': <FileTextOutlined />,
  '/requester/tickets/new': <PlusCircleOutlined />,
  '/requester/assets': <LaptopOutlined />,
  '/technician': <HomeOutlined />,
  '/technician/tickets': <UnorderedListOutlined />,
  '/technician/assets/dashboard': <BarChartOutlined />,
  '/technician/assets': <UnorderedListOutlined />,
  '/technician/asset-maintenance': <SettingOutlined />,
  '/technician/asset-history': <FileTextOutlined />,
  '/supervisor': <HomeOutlined />,
  '/supervisor/queue': <UnorderedListOutlined />,
  '/supervisor/assignments': <TeamOutlined />,
  '/supervisor/dashboard': <BarChartOutlined />,
  '/supervisor/assets/dashboard': <BarChartOutlined />,
  '/supervisor/assets': <UnorderedListOutlined />,
  '/supervisor/assets/assignments': <TeamOutlined />,
  '/supervisor/asset-maintenance': <SettingOutlined />,
  '/supervisor/asset-history': <FileTextOutlined />,
  '/admin': <TeamOutlined />,
  '/admin/categories': <UnorderedListOutlined />,
  '/admin/sla': <SettingOutlined />,
  '/admin/devices': <DesktopOutlined />,
  '/admin/audit': <FileSearchOutlined />,
  '/admin/assets/dashboard': <BarChartOutlined />,
  '/admin/assets': <UnorderedListOutlined />,
  '/admin/assets/assignments': <TeamOutlined />,
  '/admin/asset-maintenance': <SettingOutlined />,
  '/admin/asset-history': <FileTextOutlined />,
  '/admin/asset-categories': <SettingOutlined />,
};

const workspaceProfileLabels: Record<Workspace, string> = {
  requester: 'Requester',
  technician: 'Technician',
  supervisor: 'Coordinator',
  admin: 'Administrator',
};

interface NotificationSnapshot {
  request: { userId: string | undefined };
  data: Awaited<ReturnType<typeof getMyNotifications>> | null;
  failed: boolean;
}

function getInitials(fullName?: string): string {
  if (!fullName) return 'U';
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getShellViewport() {
  if (!window.matchMedia('(min-width: 768px)').matches) return 'mobile';
  return window.matchMedia('(min-width: 1200px)').matches ? 'wide' : 'compact';
}

export interface RequesterAiOutletContext {
  openAiChat: (trigger: HTMLElement) => void;
  registerAiDraftHandler: (handler: (draft: TicketAiDraft) => void) => () => void;
}

export default function AppShell({ workspace }: { workspace: Workspace }) {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [viewport, setViewport] = useState(getShellViewport);
  const [collapsedOverride, setCollapsedOverride] = useState<boolean | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const aiChatTrigger = useRef<HTMLElement | null>(null);
  const aiDraftHandler = useRef<((draft: TicketAiDraft) => void) | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notificationSnapshot, setNotificationSnapshot] = useState<NotificationSnapshot | null>(null);
  const [notifTick, setNotifTick] = useState(0);
  const [requesterNavCounts, setRequesterNavCounts] = useState<{
    tickets: number | null;
    assets: number | null;
  }>({ tickets: null, assets: null });
  const [messageApi, contextHolder] = message.useMessage();

  const isRequester = workspace === 'requester';
  const isMobile = viewport === 'mobile';
  const sidebarCollapsed = collapsedOverride ?? viewport === 'compact';
  const userId = user?.id;
  const notificationRequest = useMemo(() => ({ userId, pathname, notifTick }), [userId, pathname, notifTick]);
  const currentSnapshot = notificationSnapshot?.request.userId === userId ? notificationSnapshot : null;
  const notifications = currentSnapshot?.data?.notifications ?? null;
  const unreadCount = currentSnapshot?.data?.unreadCount ?? 0;
  const notificationsRefreshing = Boolean(userId) && currentSnapshot?.request !== notificationRequest;
  const notificationLoadFailed = currentSnapshot?.failed ?? false;
  const refreshNotifications = () => setNotifTick((value) => value + 1);
  const changeNotificationOpen = (open: boolean) => {
    setNotifOpen(open);
    if (open) refreshNotifications();
  };

  useEffect(() => {
    const updateViewport = () => {
      const nextViewport = getShellViewport();
      setViewport(nextViewport);
      setCollapsedOverride(null);
      if (nextViewport !== 'mobile') setMobileOpen(false);
    };
    const breakpoints = [window.matchMedia('(min-width: 768px)'), window.matchMedia('(min-width: 1200px)')];
    for (const breakpoint of breakpoints) breakpoint.addEventListener('change', updateViewport);
    return () => {
      for (const breakpoint of breakpoints) breakpoint.removeEventListener('change', updateViewport);
    };
  }, []);

  const openAiChat = (trigger: HTMLElement) => {
    aiChatTrigger.current = trigger;
    setAiChatOpen(true);
  };

  const registerAiDraftHandler = useCallback<RequesterAiOutletContext['registerAiDraftHandler']>((handler) => {
    aiDraftHandler.current = handler;
    return () => {
      if (aiDraftHandler.current === handler) {
        aiDraftHandler.current = null;
        aiChatTrigger.current = null;
      }
    };
  }, []);

  const closeAiChat = useCallback((fallbackTrigger: HTMLElement | null, restoreFocus = true) => {
    setAiChatOpen(false);
    const trigger = aiChatTrigger.current;
    aiChatTrigger.current = null;
    if (!restoreFocus) return;
    window.requestAnimationFrame(() => {
      (trigger?.isConnected ? trigger : fallbackTrigger)?.focus({ preventScroll: true });
    });
  }, []);

  const applyAiDraft = (draft: TicketAiDraft) => {
    const handler = aiDraftHandler.current;
    if (!handler) return false;
    handler(draft);
    return true;
  };

  const available = (Object.keys(workspaces) as Workspace[]).filter((key) =>
    user?.roles.includes(workspaces[key].role),
  );
  const currentMenu = menu.filter((item) => item.workspace === workspace);
  const assetMenu = currentMenu.filter(
    (item) => item.path.includes('/assets') || item.path.includes('/asset-'),
  );
  const getRequesterBadge = (path: string) => {
    if (!isRequester) return null;
    if (path === '/requester/tickets' && requesterNavCounts.tickets !== null) {
      return requesterNavCounts.tickets;
    }
    if (path === '/requester/assets' && requesterNavCounts.assets !== null) {
      return requesterNavCounts.assets;
    }
    return null;
  };
  const menuItem = (item: (typeof currentMenu)[number]) => {
    const badgeCount = getRequesterBadge(item.path);
    return {
      key: item.path,
      icon: icons[item.path],
      title: item.label,
      label: (
        <Link
          to={item.path}
          className="smartdesk-nav-link"
          title={item.label}
          onClick={() => setMobileOpen(false)}
        >
          <span>{item.label}</span>
          {badgeCount !== null && (
            <span className="smartdesk-nav-badge">{badgeCount}</span>
          )}
        </Link>
      ),
    };
  };
  const menuItems: MenuProps['items'] =
    workspace === 'requester'
      ? currentMenu.map(menuItem)
      : [
          ...currentMenu
            .filter((item) => !assetMenu.includes(item))
            .map(menuItem),
          ...(assetMenu.length
            ? [
                {
                  type: 'group' as const,
                  label: 'QUẢN LÝ TÀI SẢN',
                  children: assetMenu.map(menuItem),
                },
              ]
            : []),
        ];
  const selected = currentMenu
    .filter(
      (item) => pathname === item.path || pathname.startsWith(`${item.path}/`),
    )
    .reduce<(typeof currentMenu)[number] | undefined>(
      (mostSpecific, item) =>
        !mostSpecific || item.path.length > mostSpecific.path.length
          ? item
          : mostSpecific,
      undefined,
    );

  useEffect(() => {
    if (!user || !isRequester) return;
    let active = true;
    Promise.allSettled([
      getRequesterTicketCount({ scope: 'requested' }),
      getMyAssignedAssets(),
    ]).then(([ticketCountRes, assetsRes]) => {
      if (!active) return;
      setRequesterNavCounts({
        tickets: ticketCountRes.status === 'fulfilled' ? ticketCountRes.value : null,
        assets: assetsRes.status === 'fulfilled' ? assetsRes.value.length : null,
      });
    });
    return () => {
      active = false;
    };
  }, [user, isRequester, pathname]);

  useEffect(() => {
    if (!notificationRequest.userId) return;
    let active = true;
    getMyNotifications(false, 12)
      .then((data) => {
        if (active) setNotificationSnapshot({ request: notificationRequest, data, failed: false });
      })
      .catch(() => {
        if (!active) return;
        setNotificationSnapshot((previous) => ({
          request: notificationRequest,
          data: previous && previous.request.userId === notificationRequest.userId ? previous.data : null,
          failed: true,
        }));
      });
    return () => {
      active = false;
    };
  }, [notificationRequest]);

  const signOut = async () => {
    try {
      await logout();
      navigate('/', { replace: true });
    } catch (error) {
      messageApi.error(
        error instanceof Error ? error.message : 'Không thể đăng xuất.',
      );
    }
  };

  const handleNotificationClick = async (item: NotificationRecord) => {
    if (!item.readAt) {
      try {
        await markNotificationRead(item.id);
        refreshNotifications();
      } catch {
        messageApi.error('Không thể đánh dấu thông báo đã đọc.');
      }
    }
    setNotifOpen(false);
    if (item.ticketId) {
      if (workspace === 'requester') {
        navigate(`/requester/tickets/${item.ticketId}`);
      } else if (workspace === 'technician') {
        navigate(`/technician/tickets/${item.ticketId}`);
      } else if (workspace === 'supervisor') {
        navigate(`/supervisor/dashboard?ticket=${encodeURIComponent(item.ticketId)}`);
      }
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      refreshNotifications();
    } catch {
      messageApi.error('Không thể đánh dấu tất cả thông báo đã đọc.');
    }
  };

  const notificationContent = (
    <div className="smartdesk-notifications" style={shellTokenStyle} aria-busy={notificationsRefreshing}>
      <div className="smartdesk-notifications-heading">
        <Typography.Text strong>
          {notifications ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'}
        </Typography.Text>
        {unreadCount > 0 && (
          <Button type="link" size="small" icon={<CheckOutlined />} onClick={() => void handleMarkAllRead()}>
            Đọc tất cả
          </Button>
        )}
      </div>
      {notificationLoadFailed && (
        <Alert
          showIcon
          type={notifications ? 'warning' : 'error'}
          title={notifications
            ? 'Không thể cập nhật. Đang hiển thị dữ liệu đã tải trước đó.'
            : 'Không thể tải thông báo.'}
          action={<Button size="small" loading={notificationsRefreshing} onClick={refreshNotifications}>Thử lại</Button>}
        />
      )}
      {notificationsRefreshing && (
        <div className="smartdesk-notifications-loading" role="status">
          <Spin size="small" /> Đang tải thông báo…
        </div>
      )}
      {notifications?.length === 0 && (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có thông báo nào" />
      )}
      {notifications && notifications.length > 0 && (
        <ul className="smartdesk-notification-list">
          {notifications.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={item.readAt ? 'smartdesk-notification' : 'smartdesk-notification is-unread'}
                onClick={() => void handleNotificationClick(item)}
              >
                <span className="smartdesk-notification-title">
                  <strong>{item.title}</strong>
                  {!item.readAt && <Tag color="blue">Mới</Tag>}
                </span>
                <span>{item.message}</span>
                <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString('vi-VN')}</time>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const notificationButton = (
    <Button
      type="text"
      className="smartdesk-bell"
      icon={<Badge count={unreadCount} size="small" offset={[-6, -5]}><BellOutlined /></Badge>}
      aria-label="Thông báo hệ thống"
      aria-expanded={notifOpen}
      onClick={isMobile ? () => changeNotificationOpen(true) : undefined}
    />
  );

  const handleNavigation: MenuProps['onClick'] = ({ key, domEvent }) => {
    if (domEvent.target instanceof Element && domEvent.target.closest('a')) return;
    setMobileOpen(false);
    navigate(key);
  };

  const renderSidebar = (collapsed: boolean) => (
    <nav
      aria-label={workspaces[workspace].label}
      className={collapsed ? 'smartdesk-sidebar is-collapsed' : 'smartdesk-sidebar'}
    >
      <Link
        className="smartdesk-brand"
        aria-label="SmartDesk – Trang chủ workspace"
        title={collapsed ? 'SmartDesk – Trang chủ workspace' : undefined}
        to={workspaces[workspace].path}
        onClick={() => setMobileOpen(false)}
      >
        <BrandMark className="smartdesk-logo" size={32} />
        <strong className="smartdesk-brand-name">SmartDesk</strong>
      </Link>
      <div className="smartdesk-sidebar-label">
        {workspaces[workspace].label.toUpperCase()}
      </div>
      <Menu
        mode="inline"
        inlineCollapsed={collapsed}
        onClick={handleNavigation}
        selectedKeys={[selected?.path ?? workspaces[workspace].path]}
        items={menuItems}
      />
      {available.length > 1 && (
        <>
          <div className="smartdesk-sidebar-label">WORKSPACE KHÁC</div>
          <Menu
            mode="inline"
            inlineCollapsed={collapsed}
            onClick={handleNavigation}
            selectedKeys={[]}
            items={available
              .filter((key) => key !== workspace)
              .map((key) => ({
                key: workspaces[key].path,
                title: workspaces[key].label,
                icon: isRequester ? <SettingOutlined /> : <SwapOutlined />,
                label: (
                  <Link
                    to={workspaces[key].path}
                    className="smartdesk-nav-link"
                    title={workspaces[key].label}
                    onClick={() => setMobileOpen(false)}
                  >
                    <span>{workspaces[key].label}</span>
                    {isRequester && (
                      <ExportOutlined className="smartdesk-nav-external" />
                    )}
                  </Link>
                ),
              }))}
          />
        </>
      )}
      <div className="smartdesk-sidebar-spacer" />
      <div className="smartdesk-sidebar-profile">
        <div className="smartdesk-sidebar-profile-avatar" title={collapsed ? user?.fullName : undefined}>
          {getInitials(user?.fullName)}
        </div>
        <div className="smartdesk-sidebar-profile-info">
          <div className="smartdesk-sidebar-profile-top">
            <strong>{user?.fullName ?? workspaces[workspace].label}</strong>
            <span className="smartdesk-role-pill">{workspaceProfileLabels[workspace]}</span>
          </div>
          <small title={user?.email}>{user?.email}</small>
        </div>
      </div>
    </nav>
  );

  return (
    <Layout className={isRequester ? 'smartdesk-shell smartdesk-shell--requester' : 'smartdesk-shell'} style={shellTokenStyle}>
      {contextHolder}
      <Sider width={224} collapsedWidth={64} collapsed={sidebarCollapsed} className="smartdesk-sider">
        {renderSidebar(sidebarCollapsed)}
      </Sider>
      <Drawer
        title="Điều hướng"
        placement="left"
        open={isMobile && mobileOpen}
        onClose={() => setMobileOpen(false)}
        rootClassName="smartdesk-drawer"
        rootStyle={shellTokenStyle}
        size={280}
      >
        {renderSidebar(false)}
      </Drawer>
      <Layout className="smartdesk-main">
        <Header className="smartdesk-header">
          <div className="smartdesk-header-left">
            <Button
              className="smartdesk-menu-toggle"
              type="text"
              icon={<MenuOutlined />}
              aria-label="Mở menu"
              onClick={() => setMobileOpen(true)}
            />
            <Button
              className="smartdesk-collapse-toggle"
              type="text"
              icon={sidebarCollapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              aria-label={sidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
              aria-expanded={!sidebarCollapsed}
              onClick={() => setCollapsedOverride(!sidebarCollapsed)}
            />
            <BrandMark className="smartdesk-header-logo" size={26} />
            <span className="smartdesk-breadcrumb">
              <span className="smartdesk-breadcrumb-prefix">{workspaces[workspace].label} / </span>
              <strong>{selected?.label ?? 'Chi tiết Ticket'}</strong>
            </span>
          </div>
          {workspace === 'requester' && <GlobalQuickSearch />}
          <div className="smartdesk-header-actions">
            {isMobile ? (
              <>
                {notificationButton}
                <Drawer
                  title="Thông báo hệ thống"
                  placement="right"
                  size={360}
                  open={notifOpen}
                  onClose={() => changeNotificationOpen(false)}
                  rootClassName="smartdesk-notification-drawer"
                >
                  {notificationContent}
                </Drawer>
              </>
            ) : (
              <Popover
                content={notificationContent}
                trigger="click"
                open={notifOpen}
                onOpenChange={changeNotificationOpen}
                placement="bottomRight"
              >
                {notificationButton}
              </Popover>
            )}
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  {
                    key: 'account',
                    label: (
                      <span className="smartdesk-account-details">
                        <strong>{user?.fullName}</strong>
                        <span>{user?.email}</span>
                      </span>
                    ),
                    disabled: true,
                  },
                  { type: 'divider' },
                  {
                    key: 'logout',
                    icon: <LogoutOutlined />,
                    label: 'Đăng xuất',
                    onClick: signOut,
                  },
                ],
              }}
            >
              <Button type="text" className="smartdesk-account" aria-label="Tài khoản" title={user?.fullName}>
                <Avatar size={30}>{getInitials(user?.fullName)}</Avatar>
                <span className="smartdesk-account-name">{user?.fullName}</span>
                <DownOutlined className="smartdesk-account-chevron" />
              </Button>
            </Dropdown>
          </div>
        </Header>
        <Content className="smartdesk-content">
          <Outlet
            context={isRequester
              ? { openAiChat, registerAiDraftHandler } satisfies RequesterAiOutletContext
              : undefined}
          />
        </Content>
      </Layout>
      {isRequester && (
        <AIChatWidget open={aiChatOpen} onOpen={openAiChat} onClose={closeAiChat} onApplyDraft={applyAiDraft} />
      )}
    </Layout>
  );
}

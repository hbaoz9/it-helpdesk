/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type {
  AgentDevice,
  AgentRemoteSession,
  AgentSnapshot,
  DesktopCaptureSource,
} from '../shared/contracts';
import { LoginView } from './components/LoginView';
import { InventoryPanel } from './components/InventoryPanel';
import type { DinoPose } from './components/PixelDino';
import {
  ConnectingMonitorIcon,
  GuideAcceptIcon,
  GuideControlGrantIcon,
  GuideEndSessionIcon,
  GuidePickScreenIcon,
  GuideTroubleshootIcon,
  KeyboardMouseIcon,
  ShieldLockIcon,
  ThinArrow,
} from './components/SpecIcons';
import {
  TabletShowcase,
  type ActiveTicketSummary,
  type DeviceTrustStatus,
  type EndSequencePhase,
  type ShareSourceId,
  type TabletNotification,
  type TabletStage,
} from './components/TabletShowcase';
import { AgentRtcClient, getAgentBridge } from './rtc-client';
import {
  APPROACH_DURATION_MS,
  FADEOUT_DURATION_MS,
  GAMEOVER_BLINK_DURATION_MS,
  RESPAWN_BLINK_DURATION_MS,
  isQueueLockedState,
  isQueueStackedState,
  shouldShowSessionActions,
} from './utils/sessionState';

function LogoutIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M7 3H4.5C3.67 3 3 3.67 3 4.5V13.5C3 14.33 3.67 15 4.5 15H7"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M11.5 12L15 9L11.5 6"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="7"
        y1="9"
        x2="14.5"
        y2="9"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface SupportDevice {
  id: string;
  name: string;
  deviceType: string;
  resolution: string;
  status: DeviceTrustStatus;
}

interface HelpdeskTicket {
  id: string;
  code: string;
  title: string;
  technician: string;
  targetDevice: string;
  deviceId: string;
  requestedAt: string;
  approvalExpiresAt: string | null;
}

function mapDeviceStatus(device: AgentDevice): DeviceTrustStatus {
  if (!device.active || device.verificationStatus === 'REVOKED') return 'locked';
  if (device.verificationStatus === 'PENDING') return 'unverified';
  return 'verified';
}

function mapRemoteSessionToTicket(session: AgentRemoteSession): HelpdeskTicket {
  return {
    id: session.id,
    code: session.ticketCode,
    title: session.ticketTitle,
    technician: session.technician.fullName,
    targetDevice: session.deviceLabel,
    deviceId: session.deviceId,
    requestedAt: session.requestedAt,
    approvalExpiresAt: session.approvalExpiresAt,
  };
}

function toActiveTicketSummary(ticket: HelpdeskTicket | null): ActiveTicketSummary | null {
  if (!ticket) return null;
  return {
    id: ticket.code,
    title: ticket.title,
    technician: ticket.technician,
  };
}

function getErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : 'Đã xảy ra lỗi khi kết nối SmartDesk.';
  const cleaned = raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^(AgentApiError|Error):\s*/i, '')
    .trim();
  if (/invalid email or password/i.test(cleaned)) {
    return 'Email hoặc mật khẩu không đúng.';
  }
  return cleaned || 'Đã xảy ra lỗi khi kết nối SmartDesk.';
}

function RequesterAvatar({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full bg-[#DFE6F6] text-[#17243D] shrink-0 ${
        compact ? 'w-7 h-7' : 'w-9 h-9'
      }`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={compact ? 'w-4 h-4' : 'w-5 h-5'}
      >
        <circle cx="12" cy="8.2" r="3.4" fill="#2F4375" />
        <path
          d="M5.5 19.5C6.3 15.8 8.9 14 12 14C15.1 14 17.7 15.8 18.5 19.5"
          stroke="#17243D"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

function DeviceStatusBadge({
  status,
  compact = false,
}: {
  status: DeviceTrustStatus;
  compact?: boolean;
}) {
  if (status === 'verified') {
    return (
      <span
        className={`inline-flex items-center rounded px-1.5 py-[2px] bg-[#DDF3E8] text-[#17654B] font-display font-bold tracking-[0.06em] uppercase whitespace-nowrap shrink-0 ${
          compact ? 'text-[8px]' : 'text-[9px] lg:text-[9.5px]'
        }`}
      >
        VERIFIED
      </span>
    );
  }

  if (status === 'unverified') {
    return (
      <span
        className={`inline-flex items-center rounded px-1.5 py-[2px] bg-[#FDE2E2] text-[#B91C1C] font-display font-bold tracking-[0.06em] uppercase whitespace-nowrap shrink-0 ${
          compact ? 'text-[8px]' : 'text-[9px] lg:text-[9.5px]'
        }`}
      >
        UNVERIFIED
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-[2px] bg-[#E2E8F0] text-[#475569] font-display font-bold tracking-[0.06em] uppercase whitespace-nowrap shrink-0 ${
        compact ? 'text-[8px]' : 'text-[9px] lg:text-[9.5px]'
      }`}
    >
      LOCKED
    </span>
  );
}

function DeviceDisplayName({ name }: { name: string }) {
  const parts = name.split(' • ');
  if (parts.length !== 2) return <>{name}</>;
  return (
    <>
      <span>{parts[0]}</span>
      <span className="mx-1.5 opacity-60">•</span>
      <span>{parts[1]}</span>
    </>
  );
}

function DeviceMonitorIcon({
  status,
  colored = true,
  compact = false,
}: {
  status: DeviceTrustStatus;
  colored?: boolean;
  compact?: boolean;
}) {
  const screenStroke = !colored
    ? '#516BA4'
    : status === 'verified'
      ? '#16A34A'
      : status === 'unverified'
        ? '#DC2626'
        : '#2F4375';
  const baseStroke = !colored
    ? '#2F4375'
    : status === 'verified'
      ? '#16A34A'
      : status === 'unverified'
        ? '#DC2626'
        : '#17243D';

  return (
    <svg
      viewBox="0 0 18 14"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={compact ? 'w-3.5 h-3 shrink-0' : 'w-4 h-3.5 shrink-0'}
      aria-hidden="true"
    >
      <rect
        x="2"
        y="1.2"
        width="14"
        height="9.6"
        rx="1.2"
        fill="none"
        stroke={screenStroke}
        strokeWidth="1.5"
      />
      <line x1="0.8" y1="12.5" x2="17.2" y2="12.5" stroke={baseStroke} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function HelpdeskTicketCard({
  ticket,
  index,
  disabled,
  torn = false,
  compact = false,
  iconOnly = false,
  onAccept,
  onReject,
}: {
  ticket: HelpdeskTicket;
  index: number;
  disabled: boolean;
  torn?: boolean;
  compact?: boolean;
  iconOnly?: boolean;
  onAccept: (ticketId: string) => void;
  onReject: (ticketId: string) => void;
}) {
  const prevTornRef = useRef<boolean>(torn);
  const [isTearing, setIsTearing] = useState<boolean>(false);
  const [collapseStubSlot, setCollapseStubSlot] = useState<boolean>(false);
  const [isRestoring, setIsRestoring] = useState<boolean>(false);
  const [expandStubSlot, setExpandStubSlot] = useState<boolean>(false);

  useEffect(() => {
    if (!prevTornRef.current && torn) {
      prevTornRef.current = torn;
      setIsRestoring(false);
      setExpandStubSlot(false);
      setIsTearing(true);
      setCollapseStubSlot(false);
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setCollapseStubSlot(true);
        });
      });
      const timer = window.setTimeout(() => {
        setIsTearing(false);
        setCollapseStubSlot(false);
      }, 720);
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
        window.clearTimeout(timer);
      };
    }

    if (prevTornRef.current && !torn) {
      prevTornRef.current = torn;
      setIsTearing(false);
      setCollapseStubSlot(false);
      setIsRestoring(true);
      setExpandStubSlot(false);
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setExpandStubSlot(true);
        });
      });
      const timer = window.setTimeout(() => {
        setIsRestoring(false);
        setExpandStubSlot(false);
      }, 500);
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
        window.clearTimeout(timer);
      };
    }

    prevTornRef.current = torn;
  }, [torn]);

  const bodyMaskClass = compact ? 'ticket-body-mask-compact' : 'ticket-body-mask';
  const stubMaskClass = compact ? 'ticket-stub-piece-mask-compact' : 'ticket-stub-piece-mask';
  const isStubInactive = disabled || torn || isTearing;

  const stubContent = (
    <>
      <button
        type="button"
        disabled={isStubInactive}
        tabIndex={torn || isTearing ? -1 : 0}
        onClick={() => onAccept(ticket.id)}
        aria-label="Chấp nhận"
        title="Chấp nhận"
        className={`w-full rounded-[5px] bg-[#17243D] enabled:hover:bg-[#16A34A] text-white font-display font-semibold leading-none inline-flex items-center justify-center gap-1 whitespace-nowrap shadow-[0_1px_2px_rgba(23,36,61,0.18)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375] ${
          compact
            ? 'py-1.5 px-1'
            : iconOnly
              ? 'py-1.5 px-1'
              : 'py-[5px] px-2 text-[9.5px] lg:text-[10px]'
        }`}
      >
        <svg viewBox="0 0 12 12" fill="none" className="w-2.5 h-2.5 shrink-0" aria-hidden="true">
          <path
            d="M2.5 6.2L5 8.7L9.5 3.5"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {!compact && !iconOnly && <span>Chấp nhận</span>}
      </button>
      <button
        type="button"
        disabled={isStubInactive}
        tabIndex={torn || isTearing ? -1 : 0}
        onClick={() => onReject(ticket.id)}
        aria-label="Từ chối"
        title="Từ chối"
        className={`w-full rounded-[5px] bg-[#E7EBF3] enabled:hover:bg-[#DC2626] enabled:hover:text-white text-[#2F4375] font-display font-semibold leading-none inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375] ${
          compact
            ? 'py-1.5 px-1'
            : iconOnly
              ? 'py-1.5 px-1'
              : 'py-[5px] px-2 text-[9.5px] lg:text-[10px]'
        }`}
      >
        <svg viewBox="0 0 12 12" fill="none" className="w-2.5 h-2.5 shrink-0" aria-hidden="true">
          <path
            d="M3.2 3.2L8.8 8.8M8.8 3.2L3.2 8.8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
        {!compact && !iconOnly && <span>Từ chối</span>}
      </button>
    </>
  );

  return (
    <div className="drop-shadow-[0_3px_8px_rgba(23,36,61,0.14)]">
      <div className={`flex items-stretch ${compact ? 'h-[56px]' : 'h-[70px]'}`}>
        <div className={`flex-1 min-w-0 bg-white flex items-stretch ${bodyMaskClass}`}>
          <div
            className={`bg-[#17243D] flex flex-col items-center justify-between shrink-0 ${
              compact ? 'w-[14px] py-1.5' : 'w-[18px] py-2'
            }`}
            aria-hidden="true"
          >
            <span className="w-1 h-1 rounded-full bg-[#8499C7]/65" />
            <span
              className={`font-mono-tech font-bold tabular-nums text-[#B4BDDE] leading-none select-none ${
                compact ? 'text-[7.5px]' : 'text-[9px]'
              }`}
            >
              {index + 1}
            </span>
            <span className="w-1 h-1 rounded-full bg-[#8499C7]/65" />
          </div>

          <div
            className={`flex-1 min-w-0 flex flex-col border-r-[1.5px] border-dashed transition-colors duration-300 ${
              torn || isTearing ? 'border-[#B4BDDE]' : 'border-transparent'
            }`}
          >
            <div
              className={`border-b border-[#E7EBF3] ${
                compact ? 'px-2 pt-1.5 pb-1' : 'px-2.5 pt-1.5 pb-1.5'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`font-mono-tech font-semibold tracking-[0.04em] text-[#2F4375] truncate ${
                    compact ? 'text-[8.5px]' : 'text-[9.5px]'
                  }`}
                >
                  {ticket.code}
                </span>
                <span
                  className={`font-display font-bold uppercase tracking-[0.1em] text-[#8499C7] shrink-0 ${
                    compact ? 'text-[7px]' : 'text-[7.5px]'
                  }`}
                >
                  TICKET
                </span>
              </div>

              <p
                className={`font-display font-bold text-[#17243D] leading-[1.25] truncate ${
                  compact ? 'mt-1 text-[9.5px]' : 'mt-1 text-[11px] lg:text-[11.5px]'
                }`}
              >
                {ticket.title}
              </p>
            </div>

            <div
              className={`flex-1 flex items-center min-w-0 ${
                compact ? 'px-2 py-1' : 'px-2.5 py-1.5'
              }`}
            >
              <p
                className={`font-display font-normal text-[#516BA4] leading-[1.2] truncate ${
                  compact ? 'text-[8px]' : 'text-[9.5px]'
                }`}
              >
                {ticket.technician} · {ticket.targetDevice}
              </p>
            </div>
          </div>
        </div>

        {!torn && !isTearing && !isRestoring ? (
          <div
            className={`shrink-0 ${
              compact ? 'w-[42px]' : iconOnly ? 'w-[48px]' : 'w-[108px]'
            }`}
          >
            <div
              className={`h-full border-l-[1.5px] border-dashed border-[#B4BDDE] bg-[#F8FAFD] rounded-r-[4px] flex flex-col justify-center gap-1.5 ${stubMaskClass} ${
                compact
                  ? 'w-[42px] px-1.5 py-1.5'
                  : iconOnly
                    ? 'w-[48px] px-2 py-2'
                    : 'w-[108px] px-2 py-2'
              }`}
            >
              {stubContent}
            </div>
          </div>
        ) : !torn && isRestoring ? (
          <div
            className={`shrink-0 overflow-hidden transition-[width,opacity] duration-[480ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
              expandStubSlot
                ? compact
                  ? 'w-[42px] opacity-100'
                  : iconOnly
                    ? 'w-[48px] opacity-100'
                    : 'w-[108px] opacity-100'
                : 'w-0 opacity-0'
            }`}
          >
            <div
              className={`h-full border-l-[1.5px] border-dashed border-[#B4BDDE] bg-[#F8FAFD] rounded-r-[4px] flex flex-col justify-center gap-1.5 ${stubMaskClass} ${
                compact
                  ? 'w-[42px] px-1.5 py-1.5'
                  : iconOnly
                    ? 'w-[48px] px-2 py-2'
                    : 'w-[108px] px-2 py-2'
              }`}
            >
              {stubContent}
            </div>
          </div>
        ) : isTearing ? (
          <div
            aria-hidden="true"
            className={`shrink-0 overflow-visible transition-[width] duration-[560ms] delay-[160ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
              collapseStubSlot
                ? 'w-0'
                : compact
                  ? 'w-[42px]'
                  : iconOnly
                    ? 'w-[48px]'
                    : 'w-[108px]'
            }`}
          >
            <div
              className={`h-full border-l-[1.5px] border-dashed border-[#B4BDDE] bg-[#F8FAFD] rounded-r-[4px] flex flex-col justify-center gap-1.5 pointer-events-none animate-ticket-stub-tear ${stubMaskClass} ${
                compact
                  ? 'w-[42px] px-1.5 py-1.5'
                  : iconOnly
                    ? 'w-[48px] px-2 py-2'
                    : 'w-[108px] px-2 py-2'
              }`}
            >
              {stubContent}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default function App() {
  const bridge = getAgentBridge();
  const dinoPose: DinoPose = 'run';

  const [snapshot, setSnapshot] = useState<AgentSnapshot | null>(null);
  const [tabletStage, setTabletStage] = useState<TabletStage>(1);
  const [endSequencePhase, setEndSequencePhase] = useState<EndSequencePhase>('idle');
  const [endSequenceFromStage, setEndSequenceFromStage] = useState<TabletStage>(4);
  const [isScreenPickerOpen, setIsScreenPickerOpen] = useState<boolean>(false);
  const [isHudControlsHidden, setIsHudControlsHidden] = useState<boolean>(false);
  const [selectedShareSource, setSelectedShareSource] = useState<ShareSourceId>('full-screen');
  const [isRemoteControlGranted, setIsRemoteControlGranted] = useState<boolean>(false);
  const [tabletNotification, setTabletNotification] = useState<TabletNotification | null>(null);
  const [rejectConfirmTicket, setRejectConfirmTicket] = useState<HelpdeskTicket | null>(null);
  const [rejectNotice, setRejectNotice] = useState<{
    noticeId: number;
    ticket: HelpdeskTicket;
    index: number;
  } | null>(null);
  const [isLogoutConfirmOpen, setIsLogoutConfirmOpen] = useState<boolean>(false);
  const [isCloseConfirmOpen, setIsCloseConfirmOpen] = useState<boolean>(false);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('all');
  const [isDeviceMenuOpen, setIsDeviceMenuOpen] = useState<boolean>(false);
  const [sortOrder, setSortOrder] = useState<'default' | 'expiring' | 'newest' | 'oldest'>('default');
  const [isSortMenuOpen, setIsSortMenuOpen] = useState<boolean>(false);
  const [pendingRequests, setPendingRequests] = useState<HelpdeskTicket[]>([]);
  const [activeTicket, setActiveTicket] = useState<HelpdeskTicket | null>(null);
  const [endingTicket, setEndingTicket] = useState<HelpdeskTicket | null>(null);
  const [displaySources, setDisplaySources] = useState<DesktopCaptureSource[] | undefined>(undefined);
  const [isDisplayLoading, setIsDisplayLoading] = useState<boolean>(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);

  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1440,
    h: typeof window !== 'undefined' ? window.innerHeight : 900,
  });
  const [inventoryPreviewHost, setInventoryPreviewHost] = useState<HTMLDivElement | null>(null);
  const [countCenterX, setCountCenterX] = useState<number | null>(null);
  const [wideDividerShiftX, setWideDividerShiftX] = useState<number>(0);

  const deviceMenuRef = useRef<HTMLDivElement>(null);
  const deviceChevronRef = useRef<SVGSVGElement>(null);
  const wideAvatarRef = useRef<HTMLDivElement>(null);
  const wideDeviceColRef = useRef<HTMLDivElement>(null);
  const wideDividerWrapRef = useRef<HTMLDivElement>(null);
  const ticketHeaderRowRef = useRef<HTMLDivElement>(null);
  const ticketHeadingRef = useRef<HTMLHeadingElement>(null);
  const ticketCountRef = useRef<HTMLSpanElement>(null);
  const hiddenVideoRef = useRef<HTMLVideoElement>(null);
  const frameInFlightRef = useRef<object | null>(null);
  const hiddenCanvasRef = useRef<HTMLCanvasElement>(null);
  const endTimersRef = useRef<number[]>([]);
  const rtcClientRef = useRef<AgentRtcClient | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const pushFrameTimerRef = useRef<number | null>(null);
  const pendingRejectRef = useRef<{ ticketId: string; timer: number } | null>(null);
  const streamingSessionIdRef = useRef<string | null>(null);
  const isPreparingShareRef = useRef<boolean>(false);
  const shareRequestTokenRef = useRef<number>(0);
  const framePushFailedRef = useRef<boolean>(false);
  const pausedLocallyRef = useRef<boolean>(false);
  const expectedStopRef = useRef<boolean>(false);
  const endSequencePhaseRef = useRef<EndSequencePhase>('idle');
  const prevActiveStatusRef = useRef<string | null>(null);

  endSequencePhaseRef.current = endSequencePhase;

  const isAuthenticated = Boolean(snapshot?.user);
  const availableDevices: SupportDevice[] = (snapshot?.devices ?? []).map((device) => ({
    id: device.id,
    name: device.osName ? `${device.label} • ${device.osName}` : device.label,
    deviceType: device.osName ?? device.label,
    resolution: device.osName ?? 'Chưa xác định',
    status: mapDeviceStatus(device),
  }));
  const currentUser = {
    fullName: snapshot?.user?.fullName ?? 'Requester',
    email: snapshot?.user?.email ?? '',
  };

  const selectedDevice =
    selectedDeviceId === 'all'
      ? null
      : availableDevices.find((device) => device.id === selectedDeviceId) ?? null;
  const isDeviceSelected = selectedDevice !== null;
  const isQueueInteractive = !isDeviceSelected || selectedDevice.status === 'verified';
  const isControlsActive = isDeviceSelected && selectedDevice.status === 'verified';
  const isSessionActive = activeTicket !== null || tabletStage !== 1 || endSequencePhase !== 'idle';
  const isLiveSessionEntered =
    isControlsActive && (tabletStage === 4 || tabletStage === 5) && endSequencePhase === 'idle';
  const canGrantControl =
    isLiveSessionEntered &&
    tabletStage === 4 &&
    Boolean(localStream || snapshot?.localScreenSharing);
  const isQueueLocked = isQueueLockedState(activeTicket !== null, endSequencePhase);
  const isQueueStacked = isQueueStackedState(
    activeTicket !== null,
    tabletStage,
    endSequencePhase,
  );
  const isSessionActionsVisible = shouldShowSessionActions(
    activeTicket !== null,
    tabletStage,
    endSequencePhase,
  );

  const nextNotificationIdRef = useRef<number>(1);
  const nextNotificationId = () => {
    nextNotificationIdRef.current += 1;
    return nextNotificationIdRef.current;
  };

  const visibleRequests = (
    selectedDevice === null
      ? pendingRequests
      : pendingRequests.filter((ticket) => ticket.deviceId === selectedDevice.id)
  )
    .slice()
    .sort((a, b) => {
      if (sortOrder === 'default') return 0;
      if (sortOrder === 'newest') {
        return Date.parse(b.requestedAt) - Date.parse(a.requestedAt);
      }
      if (sortOrder === 'oldest') {
        return Date.parse(a.requestedAt) - Date.parse(b.requestedAt);
      }
      const aExp = a.approvalExpiresAt ? Date.parse(a.approvalExpiresAt) : Number.POSITIVE_INFINITY;
      const bExp = b.approvalExpiresAt ? Date.parse(b.approvalExpiresAt) : Number.POSITIVE_INFINITY;
      if (aExp !== bExp) return aExp - bExp;
      return Date.parse(a.requestedAt) - Date.parse(b.requestedAt);
    });
  const tabletResolution = selectedDevice?.resolution ?? 'Chưa xác định';
  const tabletDeviceType = selectedDevice?.deviceType ?? 'Chưa xác định';
  const tabletDeviceStatus: DeviceTrustStatus = selectedDevice?.status ?? 'unverified';

  const isPortraitMobile = viewport.w < 640 && viewport.h > viewport.w;
  const isWideHeader = !isPortraitMobile && viewport.w >= 1280;

  const clearEndSequenceTimers = () => {
    endTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    endTimersRef.current = [];
  };

  const stopMediaStream = useCallback(() => {
    shareRequestTokenRef.current += 1;
    isPreparingShareRef.current = false;
    if (pushFrameTimerRef.current !== null) {
      window.clearInterval(pushFrameTimerRef.current);
      pushFrameTimerRef.current = null;
    }
    rtcClientRef.current?.stop();
    frameInFlightRef.current = null;
    streamingSessionIdRef.current = null;
    const stream = mediaStreamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (hiddenVideoRef.current) {
      hiddenVideoRef.current.srcObject = null;
    }
    setLocalStream(null);
    framePushFailedRef.current = false;
  }, []);

  const pushVideoFrame = useCallback(
    (sessionId: string) => {
      if (!bridge) return;
      const rtc = rtcClientRef.current;
      const video = hiddenVideoRef.current;
      const canvas = hiddenCanvasRef.current;
      const stream = mediaStreamRef.current;
      if (
        rtc?.isConnected ||
        frameInFlightRef.current !== null ||
        streamingSessionIdRef.current !== sessionId ||
        !stream ||
        !video ||
        !canvas ||
        !stream.getVideoTracks()[0] ||
        video.readyState < 2 ||
        !video.videoWidth
      ) {
        return;
      }

      const scale = Math.min(1, 1280 / video.videoWidth, 720 / video.videoHeight);
      const width = Math.max(64, Math.round(video.videoWidth * scale));
      const height = Math.max(64, Math.round(video.videoHeight * scale));
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, width, height);
      const frameDataUrl = canvas.toDataURL('image/jpeg', 0.62);
      const operation = {};
      frameInFlightRef.current = operation;
      bridge
        .pushFrame(sessionId, { frameDataUrl, width, height })
        .catch((error: unknown) => {
          if (frameInFlightRef.current === operation && !framePushFailedRef.current) {
            framePushFailedRef.current = true;
            setAgentError(getErrorMessage(error));
          }
        })
        .finally(() => {
          if (frameInFlightRef.current === operation) frameInFlightRef.current = null;
        });
    },
    [bridge],
  );

  const schedulePushFrame = useCallback(
    (sessionId: string) => {
      if (pushFrameTimerRef.current !== null) {
        window.clearInterval(pushFrameTimerRef.current);
      }
      pushFrameTimerRef.current = window.setInterval(() => {
        pushVideoFrame(sessionId);
      }, 650);
      pushVideoFrame(sessionId);
    },
    [pushVideoFrame],
  );

  const applyBridgeSnapshot = useCallback(
    (next: AgentSnapshot) => {
      setSnapshot(next);
      if (!next.user) {
        stopMediaStream();
        pausedLocallyRef.current = false;
        prevActiveStatusRef.current = null;
        setActiveTicket(null);
        setPendingRequests([]);
        setSelectedDeviceId('all');
        setTabletStage(1);
        setIsRemoteControlGranted(false);
        return;
      }

      if (!next.activeSession) {
        setSelectedDeviceId(next.selectedDeviceId ?? 'all');
      }

      const pendingRejectId = pendingRejectRef.current?.ticketId ?? null;
      setPendingRequests(
        next.pendingSessions
          .map(mapRemoteSessionToTicket)
          .filter((item) => item.id !== pendingRejectId),
      );
      setIsRemoteControlGranted(next.localRemoteControl);
      if (next.error) {
        setAgentError(next.error);
      }

      const session = next.activeSession;
      if (!next.localScreenSharing && mediaStreamRef.current && !isPreparingShareRef.current) {
        stopMediaStream();
      }
      if (!session && (mediaStreamRef.current || isPreparingShareRef.current)) {
        stopMediaStream();
      }
      if (endSequencePhaseRef.current !== 'idle') {
        return;
      }

      if (!session) {
        pausedLocallyRef.current = false;
        prevActiveStatusRef.current = null;
        setActiveTicket(null);
        setTabletStage(1);
        setIsScreenPickerOpen(false);
        setIsHudControlsHidden(false);
        return;
      }

      setActiveTicket(mapRemoteSessionToTicket(session));
      setSelectedDeviceId(session.deviceId);
      const prevStatus = prevActiveStatusRef.current;
      prevActiveStatusRef.current = session.status;

      if (session.status === 'APPROVED') {
        pausedLocallyRef.current = false;
        setTabletStage(2);
      } else if (session.status === 'IN_PROGRESS') {
        if (next.localScreenSharing && mediaStreamRef.current) {
          pausedLocallyRef.current = false;
          setTabletStage(4);
        } else if (pausedLocallyRef.current) {
          setTabletStage(5);
        } else {
          setTabletStage(3);
        }
        if (prevStatus === 'APPROVED') {
          setIsScreenPickerOpen(false);
        }
      }

      if (next.live && session.id === streamingSessionIdRef.current) {
        void rtcClientRef.current?.sync(next.live.webrtc);
      }
    },
    [stopMediaStream],
  );

  useEffect(() => {
    if (!bridge) return;
    const rtc = new AgentRtcClient(bridge, () => {});
    rtcClientRef.current = rtc;

    const unsubscribeState = bridge.onState((nextState) => {
      applyBridgeSnapshot(nextState);
    });
    const unsubscribeClose = bridge.onCloseRequested(() => {
      setIsLogoutConfirmOpen(false);
      setRejectConfirmTicket(null);
      setIsCloseConfirmOpen(true);
    });
    const unsubscribeEmergency = bridge.onEmergencyStop((reason) => {
      stopMediaStream();
      if (expectedStopRef.current || endSequencePhaseRef.current !== 'idle') {
        expectedStopRef.current = false;
        return;
      }
      setAgentError(reason);
    });
    const handleRtcError = (event: Event) => {
      const detail =
        event instanceof CustomEvent && typeof event.detail === 'string'
          ? event.detail
          : 'Lỗi trao đổi tín hiệu WebRTC.';
      setAgentError(detail);
    };

    window.addEventListener('agent:rtc-error', handleRtcError);
    return () => {
      unsubscribeState();
      unsubscribeClose();
      unsubscribeEmergency();
      window.removeEventListener('agent:rtc-error', handleRtcError);
      rtc.stop();
      rtcClientRef.current = null;
    };
  }, [bridge, applyBridgeSnapshot, stopMediaStream]);

  useEffect(() => {
    return () => {
      clearEndSequenceTimers();
      stopMediaStream();
      if (pendingRejectRef.current) {
        const { ticketId, timer } = pendingRejectRef.current;
        window.clearTimeout(timer);
        pendingRejectRef.current = null;
        if (bridge) {
          void bridge.rejectSession(ticketId).catch(() => {});
        }
      }
    };
  }, [stopMediaStream]);

  useEffect(() => {
    const updateSize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  useEffect(() => {
    if (!isDeviceMenuOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (deviceMenuRef.current && !deviceMenuRef.current.contains(event.target as Node)) {
        setIsDeviceMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsDeviceMenuOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDeviceMenuOpen]);

  useLayoutEffect(() => {
    if (!isAuthenticated) return;

    const updateCountAnchor = () => {
      const row = ticketHeaderRowRef.current;
      const heading = ticketHeadingRef.current;
      const target = isWideHeader ? wideAvatarRef.current : deviceChevronRef.current;
      if (!row || !target) return;

      const rowRect = row.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const targetCenterX = targetRect.left + targetRect.width / 2 - rowRect.left;
      const minLeft = heading ? heading.getBoundingClientRect().width + 10 : 0;
      const nextCountCenterX = Math.max(targetCenterX, minLeft);
      setCountCenterX(nextCountCenterX);

      if (
        isWideHeader &&
        heading &&
        wideDividerWrapRef.current &&
        wideDeviceColRef.current &&
        wideAvatarRef.current
      ) {
        const headingRight = heading.getBoundingClientRect().right;
        const countWidth = ticketCountRef.current?.getBoundingClientRect().width ?? 0;
        const countLeft = rowRect.left + nextCountCenterX - countWidth / 2;
        const midpointX = (headingRight + countLeft) / 2;

        const minAllowedX = wideDeviceColRef.current.getBoundingClientRect().right + 8;
        const maxAllowedX = wideAvatarRef.current.getBoundingClientRect().left - 8;
        const clampedX = Math.max(minAllowedX, Math.min(maxAllowedX, midpointX));

        const dividerRect = wideDividerWrapRef.current.getBoundingClientRect();
        const naturalCenterX = dividerRect.left + dividerRect.width / 2;
        setWideDividerShiftX(Math.round((clampedX - naturalCenterX) * 10) / 10);
      } else {
        setWideDividerShiftX(0);
      }
    };

    updateCountAnchor();
    const ro = new ResizeObserver(updateCountAnchor);
    if (ticketHeaderRowRef.current) ro.observe(ticketHeaderRowRef.current);
    if (deviceChevronRef.current) ro.observe(deviceChevronRef.current);
    if (wideAvatarRef.current) ro.observe(wideAvatarRef.current);
    if (wideDeviceColRef.current) ro.observe(wideDeviceColRef.current);
    if (wideDividerWrapRef.current) ro.observe(wideDividerWrapRef.current);
    window.addEventListener('resize', updateCountAnchor);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateCountAnchor);
    };
  }, [
    isAuthenticated,
    isPortraitMobile,
    isWideHeader,
    selectedDeviceId,
    pendingRequests.length,
    viewport.w,
    viewport.h,
  ]);

  useEffect(() => {
    if (isSessionActive && isDeviceMenuOpen) {
      setIsDeviceMenuOpen(false);
    }
    if (isSessionActive && isLogoutConfirmOpen) {
      setIsLogoutConfirmOpen(false);
    }
    if (isSessionActive && rejectConfirmTicket) {
      setRejectConfirmTicket(null);
    }
  }, [isSessionActive, isDeviceMenuOpen, isLogoutConfirmOpen, rejectConfirmTicket]);

  useEffect(() => {
    if (!isLogoutConfirmOpen && !rejectConfirmTicket) return;
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsLogoutConfirmOpen(false);
        setRejectConfirmTicket(null);
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isLogoutConfirmOpen, rejectConfirmTicket]);

  useEffect(() => {
    if (!rejectNotice) return;
    const timer = window.setTimeout(() => {
      setRejectNotice(null);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [rejectNotice]);

  useEffect(() => {
    if (!agentError) return;
    const timer = window.setTimeout(() => {
      setAgentError(null);
    }, 6500);
    return () => window.clearTimeout(timer);
  }, [agentError]);

  const handleLoginSubmit = async (credentials: {
    apiBaseUrl: string;
    email: string;
    password: string;
  }) => {
    setAgentError(null);
    if (bridge) {
      const next = await bridge.login(credentials);
      applyBridgeSnapshot(next);
      if (!next.activeSession) setSelectedDeviceId(next.selectedDeviceId ?? 'all');
      return;
    }

    throw new Error('Vui lòng mở ứng dụng SmartDesk Remote Agent (Electron) để đăng nhập.');
  };

  const handleAcceptRequest = async (ticketId: string) => {
    if (!isQueueInteractive || isQueueLocked || endSequencePhase !== 'idle') return;
    const accepted = pendingRequests.find((item) => item.id === ticketId) ?? null;
    if (!accepted) return;

    if (bridge) {
      try {
        if (accepted.deviceId !== snapshot?.selectedDeviceId) {
          await bridge.selectDevice(accepted.deviceId);
        }
        const next = await bridge.approveSession(ticketId);
        clearEndSequenceTimers();
        setEndSequencePhase('idle');
        setEndingTicket(null);
        setRejectConfirmTicket(null);
        setRejectNotice(null);
        pausedLocallyRef.current = false;
        setIsScreenPickerOpen(false);
        setIsHudControlsHidden(false);
        setTabletNotification(null);
        applyBridgeSnapshot(next);
      } catch (error) {
        setAgentError(getErrorMessage(error));
      }
      return;
    }

    clearEndSequenceTimers();
    setEndSequencePhase('idle');
    setEndingTicket(null);
    setRejectConfirmTicket(null);
    setRejectNotice(null);
    setActiveTicket(accepted);
    setSelectedDeviceId(accepted.deviceId);
    setPendingRequests((prev) => prev.filter((item) => item.id !== ticketId));
    setIsScreenPickerOpen(false);
    setIsHudControlsHidden(false);
    setTabletNotification(null);
    setTabletStage(2);
  };

  const handleRejectRequest = (ticketId: string) => {
    if (!isQueueInteractive || isQueueLocked || endSequencePhase !== 'idle') return;
    const rejected = pendingRequests.find((item) => item.id === ticketId) ?? null;
    if (!rejected) return;
    setIsLogoutConfirmOpen(false);
    setRejectNotice(null);
    setRejectConfirmTicket(rejected);
  };

  const handleCancelRejectConfirm = () => {
    setRejectConfirmTicket(null);
  };

  const commitPendingReject = useCallback(async () => {
    const pending = pendingRejectRef.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pendingRejectRef.current = null;
    if (!bridge) return;
    try {
      const next = await bridge.rejectSession(pending.ticketId);
      applyBridgeSnapshot(next);
    } catch (error) {
      setAgentError(getErrorMessage(error));
    }
  }, [bridge, applyBridgeSnapshot]);

  const handleDismissRejectNotice = () => {
    setRejectNotice(null);
    void commitPendingReject();
  };

  const handleConfirmReject = async () => {
    if (!rejectConfirmTicket) return;
    const idx = pendingRequests.findIndex((item) => item.id === rejectConfirmTicket.id);
    if (idx < 0) {
      setRejectConfirmTicket(null);
      return;
    }
    const rejected = pendingRequests[idx];
    if (!rejected) {
      setRejectConfirmTicket(null);
      return;
    }

    await commitPendingReject();
    setPendingRequests((prev) => prev.filter((item) => item.id !== rejected.id));
    setRejectConfirmTicket(null);
    setRejectNotice({
      noticeId: nextNotificationId(),
      ticket: rejected,
      index: idx,
    });

    const timer = window.setTimeout(() => {
      setRejectNotice((prev) => (prev?.ticket.id === rejected.id ? null : prev));
      void commitPendingReject();
    }, 5000);
    pendingRejectRef.current = { ticketId: rejected.id, timer };
  };

  const handleUndoReject = () => {
    if (!rejectNotice) return;
    const { ticket, index } = rejectNotice;
    if (pendingRejectRef.current?.ticketId === ticket.id) {
      window.clearTimeout(pendingRejectRef.current.timer);
      pendingRejectRef.current = null;
    }
    setPendingRequests((prev) => {
      if (prev.some((item) => item.id === ticket.id)) return prev;
      const next = [...prev];
      const insertAt = Math.min(Math.max(index, 0), next.length);
      next.splice(insertAt, 0, ticket);
      return next;
    });
    setRejectNotice(null);
  };

  const handleRequestGrantControl = () => {
    if (!canGrantControl) return;
    setTabletNotification({
      id: nextNotificationId(),
      kind: isRemoteControlGranted ? 'stop-control' : 'grant-control',
    });
  };

  const handleAllowControl = async () => {
    if (bridge) {
      try {
        const next = await bridge.setRemoteControl(true);
        applyBridgeSnapshot(next);
        setTabletNotification(null);
      } catch (error) {
        setAgentError(getErrorMessage(error));
        setTabletNotification(null);
      }
      return;
    }

    setIsRemoteControlGranted(true);
    setTabletNotification(null);
  };

  const handleDenyControl = () => {
    setIsRemoteControlGranted(false);
    setTabletNotification(null);
  };

  const handleStopControl = async () => {
    const shouldPromptEnd =
      tabletNotification?.kind === 'stop-control' && tabletNotification.followUpEndSession;
    if (bridge) {
      try {
        if (snapshot?.localRemoteControl) {
          const next = await bridge.setRemoteControl(false);
          applyBridgeSnapshot(next);
        } else {
          setIsRemoteControlGranted(false);
        }
      } catch (error) {
        setAgentError(getErrorMessage(error));
      }
      setTabletNotification(
        shouldPromptEnd ? { id: nextNotificationId(), kind: 'end-session' } : null,
      );
      return;
    }

    setIsRemoteControlGranted(false);
    setTabletNotification(
      shouldPromptEnd ? { id: nextNotificationId(), kind: 'end-session' } : null,
    );
  };

  const handleDeclineStopControl = () => {
    const shouldPromptEnd =
      tabletNotification?.kind === 'stop-control' && tabletNotification.followUpEndSession;
    setTabletNotification(
      shouldPromptEnd ? { id: nextNotificationId(), kind: 'end-session' } : null,
    );
  };

  const handleRequestEndSession = () => {
    if (!isControlsActive || endSequencePhase !== 'idle') return;
    setTabletNotification({ id: nextNotificationId(), kind: 'end-session' });
  };

  const handleConfirmEndSession = async () => {
    clearEndSequenceTimers();
    const fromStage = tabletStage;
    const ticketSnapshot = activeTicket;
    setTabletNotification(null);
    setIsRemoteControlGranted(false);
    setIsScreenPickerOpen(false);
    setIsHudControlsHidden(false);
    setEndingTicket(ticketSnapshot);
    setEndSequenceFromStage(fromStage);
    setEndSequencePhase('approaching');

    if (bridge) {
      expectedStopRef.current = true;
      pausedLocallyRef.current = false;
      stopMediaStream();
      bridge.cancelSession().catch((error: unknown) => {
        expectedStopRef.current = false;
        setAgentError(getErrorMessage(error));
      });
    }

    const t1 = window.setTimeout(() => {
      setEndSequencePhase('gameover-blink');
    }, APPROACH_DURATION_MS);

    const t2 = window.setTimeout(() => {
      setEndSequencePhase('fadeout');
    }, APPROACH_DURATION_MS + GAMEOVER_BLINK_DURATION_MS);

    const t3 = window.setTimeout(() => {
      setEndSequencePhase('respawn');
      setActiveTicket(null);
      setEndingTicket(null);
      setTabletStage(1);
    }, APPROACH_DURATION_MS + GAMEOVER_BLINK_DURATION_MS + FADEOUT_DURATION_MS);

    const t4 = window.setTimeout(() => {
      setEndSequencePhase('idle');
    }, APPROACH_DURATION_MS + GAMEOVER_BLINK_DURATION_MS + FADEOUT_DURATION_MS + RESPAWN_BLINK_DURATION_MS);

    endTimersRef.current = [t1, t2, t3, t4];
  };

  const handleOpenScreenPicker = async () => {
    if (!isControlsActive || endSequencePhase !== 'idle') return;
    setIsScreenPickerOpen(true);
    if (bridge) {
      setIsDisplayLoading(true);
      try {
        const sources = await bridge.listDisplays();
        setDisplaySources(sources);
        if (sources.length === 0) {
          setAgentError('Không tìm thấy màn hình để chia sẻ.');
        }
      } catch (error) {
        setDisplaySources([]);
        setAgentError(getErrorMessage(error));
      } finally {
        setIsDisplayLoading(false);
      }
    }
  };

  const handleSelectShareSource = (source: ShareSourceId) => {
    if (!isControlsActive || endSequencePhase !== 'idle') return;
    setSelectedShareSource(source);
    setIsScreenPickerOpen(false);
    setIsHudControlsHidden(false);
    setTabletNotification(null);
    setTabletStage(4);
  };

  const stopBridgeScreenShare = useCallback(
    async (silent = false) => {
      if (!bridge) return;
      expectedStopRef.current = true;
      stopMediaStream();
      try {
        await bridge.stopScreenShare();
      } catch (error) {
        if (!silent) {
          setAgentError(getErrorMessage(error));
        }
      } finally {
        expectedStopRef.current = false;
      }
    },
    [bridge, stopMediaStream],
  );

  const handleSelectDisplaySource = async (source: DesktopCaptureSource) => {
    if (!bridge || !isControlsActive || endSequencePhase !== 'idle' || isPreparingShareRef.current) return;
    const session = snapshot?.activeSession;
    if (!session || session.status !== 'IN_PROGRESS') {
      setAgentError('Chọn một màn hình hợp lệ trong phiên đang hỗ trợ.');
      return;
    }

    const token = ++shareRequestTokenRef.current;
    isPreparingShareRef.current = true;
    try {
      await bridge.prepareScreenShare(source.id, source.width, source.height);
    } catch (error) {
      if (shareRequestTokenRef.current === token) {
        isPreparingShareRef.current = false;
        setAgentError(getErrorMessage(error));
      }
      return;
    }
    if (shareRequestTokenRef.current !== token) return;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: 1280, max: 1280 },
          height: { ideal: 720, max: 720 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: false,
      });
    } catch (error) {
      if (shareRequestTokenRef.current !== token) return;
      isPreparingShareRef.current = false;
      setAgentError(getErrorMessage(error));
      expectedStopRef.current = true;
      await bridge.stopScreenShare().catch(() => {});
      expectedStopRef.current = false;
      return;
    }

    if (shareRequestTokenRef.current !== token) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    mediaStreamRef.current = stream;
    streamingSessionIdRef.current = session.id;
    if (hiddenVideoRef.current) {
      hiddenVideoRef.current.srcObject = stream;
    }
    setLocalStream(stream);

    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) {
      isPreparingShareRef.current = false;
      await stopBridgeScreenShare();
      setAgentError('Không lấy được hình ảnh từ màn hình đã chọn.');
      return;
    }

    videoTrack.onended = () => {
      if (shareRequestTokenRef.current !== token) return;
      pausedLocallyRef.current = false;
      void stopBridgeScreenShare(true);
    };

    try {
      const next = await bridge.confirmScreenShare();
      if (shareRequestTokenRef.current !== token) return;
      isPreparingShareRef.current = false;
      pausedLocallyRef.current = false;
      setIsScreenPickerOpen(false);
      setIsHudControlsHidden(false);
      setTabletNotification(null);
      setTabletStage(4);
      applyBridgeSnapshot(next);
    } catch (error) {
      if (shareRequestTokenRef.current !== token) return;
      isPreparingShareRef.current = false;
      setAgentError(getErrorMessage(error));
      await stopBridgeScreenShare();
      return;
    }

    if (shareRequestTokenRef.current === token) {
      if (rtcClientRef.current) {
        try {
          await rtcClientRef.current.start(session.id, stream);
        } catch (error) {
          if (shareRequestTokenRef.current !== token) return;
          setAgentError(
            `Không tạo được WebRTC trực tiếp: ${getErrorMessage(error)}. Đang thử ảnh dự phòng.`,
          );
        }
      }
      if (shareRequestTokenRef.current === token) schedulePushFrame(session.id);
    }
  };

  const handleToggleSharePause = async () => {
    if (!isControlsActive || endSequencePhase !== 'idle') return;
    if (bridge) {
      if (tabletStage === 4) {
        pausedLocallyRef.current = true;
        setIsHudControlsHidden(false);
        setIsRemoteControlGranted(false);
        setTabletStage(5);
        await stopBridgeScreenShare();
        setTabletNotification({
          id: nextNotificationId(),
          kind: 'end-session',
        });
      } else if (tabletStage === 5) {
        pausedLocallyRef.current = false;
        setIsHudControlsHidden(false);
        setTabletNotification((prev) => (prev?.kind === 'stop-control' ? null : prev));
        setTabletStage(3);
        void handleOpenScreenPicker();
      }
      return;
    }

    if (tabletStage === 4) {
      setIsHudControlsHidden(false);
      setIsRemoteControlGranted(false);
      setTabletNotification({
        id: nextNotificationId(),
        kind: 'end-session',
      });
      setTabletStage(5);
    } else if (tabletStage === 5) {
      setIsHudControlsHidden(false);
      setTabletNotification((prev) => (prev?.kind === 'stop-control' ? null : prev));
      setTabletStage(4);
    }
  };

  const handleRequestLogout = () => {
    if (isSessionActive) return;
    setIsDeviceMenuOpen(false);
    setRejectConfirmTicket(null);
    setRejectNotice(null);
    void commitPendingReject();
    setIsLogoutConfirmOpen(true);
  };

  const handleCancelLogout = () => {
    setIsLogoutConfirmOpen(false);
  };

  const handleConfirmLogout = async () => {
    clearEndSequenceTimers();
    setIsLogoutConfirmOpen(false);
    setRejectConfirmTicket(null);
    setRejectNotice(null);
    setIsDeviceMenuOpen(false);
    setIsScreenPickerOpen(false);
    setIsHudControlsHidden(false);
    setTabletNotification(null);
    setSelectedDeviceId('all');
    pausedLocallyRef.current = false;

    if (bridge) {
      expectedStopRef.current = true;
      stopMediaStream();
      try {
        await bridge.logout();
      } catch (error) {
        setAgentError(getErrorMessage(error));
      } finally {
        expectedStopRef.current = false;
      }
      setSnapshot(null);
      return;
    }

  };

  const renderEmergencyError = () =>
    agentError ? (
      <div
        data-testid="agent-error-notice"
        role="alert"
        aria-live="assertive"
        className="fixed top-3.5 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,448px)] pointer-events-auto"
      >
        <div className="animate-tablet-push-in drop-shadow-[0_14px_30px_rgba(23,36,61,0.22)]">
          <div className="notice-ticket-mask bg-white overflow-hidden">
            <div className="h-[40px] bg-[#17243D] px-4 flex items-center justify-between gap-2 text-white">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-5 h-5 rounded-md bg-[#DC2626] flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 12 12" fill="none" className="w-3 h-3 text-white" aria-hidden="true">
                    <path
                      d="M6 3V6.6M6 8.8H6.01"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                <span className="font-mono-tech text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#DFE6F6] truncate">
                  SMARTDESK · CẢNH BÁO
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAgentError(null)}
                aria-label="Đóng thông báo lỗi"
                className="text-[#8499C7] hover:text-white transition-colors p-0.5 cursor-pointer leading-none shrink-0"
              >
                <svg viewBox="0 0 12 12" fill="none" className="w-3 h-3" aria-hidden="true">
                  <path
                    d="M3 3L9 9M9 3L3 9"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </div>

            <div className="border-t-[1.5px] border-dashed border-[#B4BDDE] border-x border-b border-x-[#B4BDDE]/70 border-b-[#B4BDDE]/70 bg-white px-4 pt-3 pb-3.5">
              <p className="font-display text-[12px] font-bold leading-snug text-[#B91C1C]">
                {agentError}
              </p>
              <div className="mt-2.5 pt-2 border-t border-[#E7EBF3] flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setAgentError(null)}
                  className="rounded-lg bg-[#17243D] hover:bg-[#2F4375] px-3 py-1.5 font-display text-[10.5px] font-semibold leading-none text-white transition-colors cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    ) : null;

  const renderRejectConfirmNotification = () =>
    rejectConfirmTicket ? (
      <div
        key={`confirm-${rejectConfirmTicket.id}`}
        data-testid="reject-confirm-ticket"
        role="alertdialog"
        aria-modal="false"
        aria-label="Xác nhận từ chối yêu cầu"
        className="fixed top-3.5 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,448px)] pointer-events-auto"
      >
        <div className="animate-tablet-push-in drop-shadow-[0_14px_30px_rgba(23,36,61,0.22)]">
          <div className="notice-ticket-mask bg-white overflow-hidden">
            <div className="h-[40px] bg-[#17243D] px-4 flex items-center justify-between gap-2 text-white">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-5 h-5 rounded-md bg-[#D97706] flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 12 12" fill="none" className="w-3 h-3 text-white" aria-hidden="true">
                    <path
                      d="M6 3V6.6M6 8.8H6.01"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                <span className="font-mono-tech text-[9.5px] font-bold uppercase tracking-[0.12em] text-[#DFE6F6] truncate">
                  SMARTDESK · XÁC NHẬN TỪ CHỐI
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-tech text-[8.5px] font-semibold tracking-[0.08em] text-[#FCD34D]">
                  XÁC NHẬN
                </span>
                <button
                  type="button"
                  onClick={handleCancelRejectConfirm}
                  aria-label="Đóng hộp thoại xác nhận từ chối"
                  className="text-[#8499C7] hover:text-white transition-colors p-0.5 cursor-pointer leading-none"
                >
                  <svg viewBox="0 0 12 12" fill="none" className="w-3 h-3" aria-hidden="true">
                    <path
                      d="M3 3L9 9M9 3L3 9"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
            </div>

            <div className="border-t-[1.5px] border-dashed border-[#B4BDDE] border-x border-b border-x-[#B4BDDE]/70 border-b-[#B4BDDE]/70 bg-white px-4 pt-3 pb-3.5">
              <p className="font-display text-[12px] font-bold leading-snug text-[#17243D]">
                Bạn có muốn từ chối yêu cầu {rejectConfirmTicket.code}?
              </p>
              <p className="mt-1 font-display text-[10.5px] font-normal leading-[1.45] text-[#2F4375] break-words">
                {rejectConfirmTicket.title} · {rejectConfirmTicket.technician} ·{' '}
                {rejectConfirmTicket.targetDevice}
              </p>

              <div className="mt-3 pt-2.5 border-t border-[#E7EBF3] flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[8.5px] font-medium tracking-[0.06em] text-[#8499C7] uppercase">
                  PHIẾU · HỦY YÊU CẦU
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="btn-cancel-reject"
                    onClick={handleCancelRejectConfirm}
                    className="rounded-lg bg-[#EAEFF8] hover:bg-[#DFE5F3] px-3 py-1.5 font-display text-[10.5px] font-semibold leading-none text-[#2F4375] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375]"
                  >
                    Giữ lại
                  </button>
                  <button
                    type="button"
                    data-testid="btn-confirm-reject"
                    onClick={handleConfirmReject}
                    className="rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] px-3 py-1.5 font-display text-[10.5px] font-semibold leading-none text-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DC2626]"
                  >
                    Từ chối
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    ) : null;

  const renderRejectNotification = () =>
    rejectNotice ? (
      <div
        key={rejectNotice.noticeId}
        data-testid="reject-ticket-notice"
        role="status"
        aria-live="polite"
        className="fixed top-3.5 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,448px)] pointer-events-auto"
      >
        <div className="animate-tablet-push-in drop-shadow-[0_14px_30px_rgba(23,36,61,0.22)]">
          <div className="notice-ticket-mask bg-white overflow-hidden">
            <div className="h-[40px] bg-[#17243D] px-4 flex items-center justify-between gap-2 text-white">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-5 h-5 rounded-md bg-[#DC2626] flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 12 12" fill="none" className="w-3 h-3 text-white" aria-hidden="true">
                    <path
                      d="M3.2 3.2L8.8 8.8M8.8 3.2L3.2 8.8"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                <span className="font-mono-tech text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#DFE6F6] truncate">
                  SMARTDESK · TỪ CHỐI YÊU CẦU
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-tech text-[8.5px] font-semibold tracking-[0.08em] text-[#FCA5A5]">
                  ĐÃ TỪ CHỐI
                </span>
                <button
                  type="button"
                  data-testid="btn-close-reject-notice"
                  onClick={handleDismissRejectNotice}
                  aria-label="Đóng thông báo từ chối"
                  className="text-[#8499C7] hover:text-white transition-colors p-0.5 cursor-pointer leading-none"
                >
                  <svg viewBox="0 0 12 12" fill="none" className="w-3 h-3" aria-hidden="true">
                    <path
                      d="M3 3L9 9M9 3L3 9"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
            </div>

            <div className="border-t-[1.5px] border-dashed border-[#B4BDDE] border-x border-b border-x-[#B4BDDE]/70 border-b-[#B4BDDE]/70 bg-white px-4 pt-3 pb-3.5">
              <p className="font-display text-[12.5px] font-bold leading-snug text-[#17243D]">
                Đã từ chối yêu cầu {rejectNotice.ticket.code}
              </p>
              <p className="mt-1 font-display text-[11px] font-normal leading-[1.45] text-[#2F4375] break-words">
                {rejectNotice.ticket.title} · {rejectNotice.ticket.technician}
              </p>

              <div className="mt-3 pt-2.5 border-t border-[#E7EBF3] flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[8.5px] font-medium tracking-[0.06em] text-[#8499C7] uppercase">
                  PHIẾU · ĐÃ TỪ CHỐI
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="btn-undo-reject"
                    onClick={handleUndoReject}
                    className="rounded-lg bg-[#EAEFF8] hover:bg-[#DFE5F3] px-3 py-1.5 font-display text-[10.5px] font-semibold leading-none text-[#2F4375] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375]"
                  >
                    Hoàn tác
                  </button>
                  <button
                    type="button"
                    data-testid="btn-dismiss-reject"
                    onClick={handleDismissRejectNotice}
                    className="rounded-lg bg-[#17243D] hover:bg-[#2F4375] px-3 py-1.5 font-display text-[10.5px] font-semibold leading-none text-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375]"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    ) : null;

  const SORT_OPTIONS: readonly {
    id: 'default' | 'expiring' | 'newest' | 'oldest';
    label: string;
    icon: ReactNode;
  }[] = [
    {
      id: 'default',
      label: 'Tất cả',
      icon: (
        <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
          <path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      id: 'expiring',
      label: 'Sắp hết hạn',
      icon: (
        <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 5v3.2l2 1.3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      id: 'newest',
      label: 'Mới nhất',
      icon: (
        <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
          <path d="M8 3v10M4.5 9.5 8 13l3.5-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      id: 'oldest',
      label: 'Cũ nhất',
      icon: (
        <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
          <path d="M8 13V3M4.5 6.5 8 3l3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
  ];

  const renderSortMenuButton = () => (
    <div className={`relative ml-auto shrink-0 ${isSortMenuOpen ? 'z-50' : 'z-10'}`}>
      <button
        type="button"
        data-testid="btn-sort-queue"
        aria-label="Sắp xếp yêu cầu chờ"
        aria-expanded={isSortMenuOpen}
        title="Sắp xếp yêu cầu chờ"
        onClick={() => setIsSortMenuOpen((prev) => !prev)}
        className={`relative z-50 inline-flex h-6 w-6 items-center justify-center rounded-md border transition-colors cursor-pointer ${
          isSortMenuOpen || sortOrder !== 'default'
            ? 'border-[#2F4375] bg-[#E8EEF9] text-[#17243D]'
            : 'border-transparent bg-transparent text-[#516BA4] hover:border-[#C8D1E6] hover:bg-white'
        }`}
      >
        {sortOrder === 'default' ? (
          <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" aria-hidden="true">
            <path
              d="M2.5 4h11M4.5 8h7M6.5 12h3"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          SORT_OPTIONS.find((opt) => opt.id === sortOrder)?.icon
        )}
      </button>

      {isSortMenuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="menu"
            style={(() => {
              const btn = document.querySelector('[data-testid="btn-sort-queue"]');
              if (!btn) return undefined;
              const rect = btn.getBoundingClientRect();
              return {
                position: 'fixed',
                top: `${Math.round(rect.bottom + 6)}px`,
                right: `${Math.round(window.innerWidth - rect.right)}px`,
              };
            })()}
            className="z-[60] w-44 rounded-xl border border-[#C8D1E6] bg-white p-1.5 shadow-[0_12px_28px_rgba(23,36,61,0.16)]"
          >
            {SORT_OPTIONS.map((opt) => {
              const active = sortOrder === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    setSortOrder(opt.id);
                    setIsSortMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-display text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#E8EEF9] text-[#17243D] font-semibold'
                      : opt.id === 'default'
                        ? 'text-[#516BA4]/75 hover:bg-[#F4F6FB] hover:text-[#2F4375]'
                        : 'text-[#2F4375] hover:bg-[#F4F6FB]'
                  }`}
                >
                  {opt.icon}
                  <span className="flex-1 truncate">{opt.label}</span>
                  {active && (
                    <svg viewBox="0 0 14 14" fill="none" className="w-3 h-3 shrink-0 text-[#1B6B52]" aria-hidden="true">
                      <path d="M3 7.2 5.6 9.8 11 4.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );

  const handleConfirmCloseApp = () => {
    setIsCloseConfirmOpen(false);
    expectedStopRef.current = true;
    stopMediaStream();
    if (bridge) {
      void bridge.confirmClose();
    }
  };

  const renderCloseConfirmNotification = () =>
    isCloseConfirmOpen ? (
      <div
        data-testid="close-confirm-ticket"
        role="alertdialog"
        aria-modal="false"
        aria-label="Xác nhận thoát ứng dụng"
        className="fixed top-3.5 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,448px)] pointer-events-auto"
      >
        <div className="animate-tablet-push-in drop-shadow-[0_14px_30px_rgba(23,36,61,0.22)]">
          <div className="notice-ticket-mask bg-white overflow-hidden">
            <div className="h-[40px] bg-[#17243D] px-4 flex items-center justify-between gap-2 text-white">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-5 h-5 rounded-md bg-[#D97706] flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 12 12" fill="none" className="w-3 h-3 text-white" aria-hidden="true">
                    <path d="M6 2.5V6.5M6 9H6.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </span>
                <span className="font-mono-tech text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#DFE6F6] truncate">
                  SMARTDESK · XÁC NHẬN THOÁT
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-tech text-[8.5px] font-semibold tracking-[0.08em] text-[#FDE68A]">
                  CẢNH BÁO
                </span>
                <button
                  type="button"
                  onClick={() => setIsCloseConfirmOpen(false)}
                  aria-label="Đóng thông báo thoát"
                  className="text-[#8499C7] hover:text-white transition-colors p-0.5 cursor-pointer leading-none"
                >
                  <svg viewBox="0 0 12 12" fill="none" className="w-3 h-3" aria-hidden="true">
                    <path d="M3 3L9 9M9 3L3 9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
            </div>

            <div className="border-t-[1.5px] border-dashed border-[#B4BDDE] border-x border-b border-x-[#B4BDDE]/70 border-b-[#B4BDDE]/70 bg-white px-4 pt-3 pb-3.5">
              <p className="font-display text-[12.5px] font-bold leading-snug text-[#17243D]">
                Đang có phiên hỗ trợ hoạt động. Bạn muốn thoát ứng dụng?
              </p>
              <p className="mt-1 font-display text-[11px] font-normal leading-[1.45] text-[#2F4375] break-words">
                Hệ thống sẽ tự động dừng chia sẻ màn hình, thu hồi quyền điều khiển, kết thúc phiên hỗ trợ và đăng xuất khỏi ứng dụng trước khi đóng.
              </p>

              <div className="mt-3 pt-2.5 border-t border-[#E7EBF3] flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[8.5px] font-medium tracking-[0.06em] text-[#8499C7] uppercase">
                  PHIẾU · THOÁT ỨNG DỤNG
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="btn-cancel-close"
                    onClick={() => setIsCloseConfirmOpen(false)}
                    className="rounded-lg bg-[#EAEFF8] hover:bg-[#DFE5F3] px-3 py-1.5 font-display text-[10.5px] font-semibold leading-none text-[#2F4375] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375]"
                  >
                    Ở lại
                  </button>
                  <button
                    type="button"
                    data-testid="btn-confirm-close"
                    onClick={handleConfirmCloseApp}
                    className="rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] px-3 py-1.5 font-display text-[10.5px] font-semibold leading-none text-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DC2626]"
                  >
                    Dừng phiên &amp; thoát
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    ) : null;

  const renderLogoutConfirmNotification = () =>
    isLogoutConfirmOpen ? (
      <div
        data-testid="logout-confirm-ticket"
        role="alertdialog"
        aria-modal="false"
        aria-label="Xác nhận đăng xuất"
        className="fixed top-3.5 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,448px)] pointer-events-auto"
      >
        <div className="animate-tablet-push-in drop-shadow-[0_14px_30px_rgba(23,36,61,0.22)]">
          <div className="notice-ticket-mask bg-white overflow-hidden">
            <div className="h-[40px] bg-[#17243D] px-4 flex items-center justify-between gap-2 text-white">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-5 h-5 rounded-md bg-[#2F4375] flex items-center justify-center shrink-0">
                  <LogoutIcon className="w-3 h-3 text-[#F4F6FB]" />
                </span>
                <span className="font-mono-tech text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#DFE6F6] truncate">
                  SMARTDESK · TÀI KHOẢN
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-tech text-[8.5px] font-semibold tracking-[0.08em] text-[#8499C7]">
                  ĐĂNG XUẤT
                </span>
                <button
                  type="button"
                  onClick={handleCancelLogout}
                  aria-label="Đóng thông báo đăng xuất"
                  className="text-[#8499C7] hover:text-white transition-colors p-0.5 cursor-pointer leading-none"
                >
                  <svg viewBox="0 0 12 12" fill="none" className="w-3 h-3" aria-hidden="true">
                    <path
                      d="M3 3L9 9M9 3L3 9"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
            </div>

            <div className="border-t-[1.5px] border-dashed border-[#B4BDDE] border-x border-b border-x-[#B4BDDE]/70 border-b-[#B4BDDE]/70 bg-white px-4 pt-3 pb-3.5">
              <p className="font-display text-[12.5px] font-bold leading-snug text-[#17243D]">
                Bạn có muốn đăng xuất?
              </p>
              <p className="mt-1 font-display text-[11px] font-normal leading-[1.4] text-[#2F4375]">
                Phiên làm việc của tài khoản{' '}
                <span className="font-semibold text-[#17243D]">{currentUser.fullName}</span> (
                {currentUser.email}) sẽ kết thúc trên thiết bị này.
              </p>

              <div className="mt-3 pt-2.5 border-t border-[#E7EBF3] flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[8.5px] font-medium tracking-[0.06em] text-[#8499C7] uppercase">
                  PHIẾU · ĐĂNG XUẤT
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="btn-cancel-logout"
                    onClick={handleCancelLogout}
                    className="rounded-lg bg-[#EAEFF8] hover:bg-[#DFE5F3] px-3 py-1.5 font-display text-[10.5px] font-semibold leading-none text-[#2F4375] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375]"
                  >
                    Ở lại
                  </button>
                  <button
                    type="button"
                    data-testid="btn-confirm-logout"
                    onClick={handleConfirmLogout}
                    className="rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] px-3 py-1.5 font-display text-[10.5px] font-semibold leading-none text-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DC2626]"
                  >
                    Đăng xuất
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    ) : null;

  const renderDeviceSelector = (compact = false, menuAlign: 'left' | 'right' = 'right') => (
    <div ref={deviceMenuRef} className={`relative ${isDeviceMenuOpen ? 'z-50' : 'z-10'}`}>
      <button
        type="button"
        data-testid="device-selector-trigger"
        disabled={isSessionActive}
        onClick={() => !isSessionActive && setIsDeviceMenuOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={!isSessionActive && isDeviceMenuOpen}
        title={isSessionActive ? 'Kết thúc phiên hỗ trợ hiện tại để đổi thiết bị' : undefined}
        className={`flex items-center justify-between gap-2.5 rounded-lg bg-[#E7EBF3] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375] ${
          isSessionActive ? 'opacity-65 cursor-not-allowed' : 'hover:bg-[#DCE2EE] cursor-pointer'
        } ${compact ? 'px-2 py-1 text-[9.5px]' : 'px-2.5 py-1 text-[11px] lg:text-[11.5px]'}`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {selectedDevice && (
            <DeviceMonitorIcon status={selectedDevice.status} colored compact={compact} />
          )}
          <span
            className={`font-display truncate ${
              selectedDevice === null
                ? 'font-medium text-[#516BA4]'
                : 'font-semibold text-[#17243D]'
            }`}
          >
            {selectedDevice ? <DeviceDisplayName name={selectedDevice.name} /> : '- Chọn thiết bị -'}
          </span>
        </span>

        <svg
          ref={deviceChevronRef}
          viewBox="0 0 12 12"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={`w-3 h-3 text-[#516BA4] shrink-0 transition-transform duration-150 ${
            isDeviceMenuOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        >
          <path
            d="M3 4.5L6 7.5L9 4.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {isDeviceMenuOpen && (
        <ul
          role="listbox"
          data-testid="device-selector-menu"
          aria-label="Chọn thiết bị hỗ trợ"
          className={`absolute ${
            menuAlign === 'left' ? 'left-0' : 'right-0'
          } top-full mt-1.5 z-50 min-w-full w-max rounded-lg border border-[#B4BDDE] bg-white py-1 shadow-[0_18px_38px_-8px_rgba(23,36,61,0.32)]`}
        >
          <li role="option" aria-selected={selectedDevice === null}>
            <button
              type="button"
              onClick={() => {
                setSelectedDeviceId('all');
                setIsDeviceMenuOpen(false);
                setIsScreenPickerOpen(false);
              }}
              className={`w-full flex items-center px-3 py-1.5 text-left transition-colors cursor-pointer ${
                selectedDevice === null
                  ? 'bg-[#E6ECF8] text-[#17243D] font-semibold'
                  : 'text-[#516BA4] hover:bg-[#F4F6FB]'
              } ${compact ? 'text-[9.5px]' : 'text-[11px] lg:text-[11.5px]'}`}
            >
              <span>- Chọn thiết bị -</span>
            </button>
          </li>
          {availableDevices.map((device) => {
            const isSelected = device.id === selectedDevice?.id;
            return (
              <li key={device.id} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  onClick={async () => {
                    setSelectedDeviceId(device.id);
                    setIsDeviceMenuOpen(false);
                    if (device.status !== 'verified') {
                      setIsScreenPickerOpen(false);
                    }
                    if (bridge) {
                      try {
                        const next = await bridge.selectDevice(device.id);
                        applyBridgeSnapshot(next);
                      } catch (error) {
                        setAgentError(getErrorMessage(error));
                      }
                    }
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-1.5 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#E6ECF8] text-[#17243D] font-semibold'
                      : 'text-[#2F4375] hover:bg-[#F4F6FB]'
                  } ${compact ? 'text-[9.5px]' : 'text-[11px] lg:text-[11.5px]'}`}
                >
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <DeviceMonitorIcon status={device.status} colored={false} compact={compact} />
                    <span>
                      <DeviceDisplayName name={device.name} />
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span className="font-mono-tech text-[9.5px] text-[#516BA4]">
                      {device.resolution}
                    </span>
                    <DeviceStatusBadge status={device.status} compact={compact} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  if (!bridge) {
    return (
      <main className="min-h-screen w-full bg-[#F4F6FB] text-[#17243D] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-[#C8D1E6] bg-white p-6 shadow-sm text-center">
          <h1 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#17243D]">
            SmartDesk Remote Agent
          </h1>
          <p className="mt-2 font-display text-xs leading-relaxed text-[#2F4375]">
            Ứng dụng này chỉ hoạt động với dữ liệu thật trong cửa sổ Electron. Vui lòng mở bằng lệnh{' '}
            <code className="rounded bg-[#EAEFF8] px-1.5 py-0.5 font-mono-tech text-[11px]">npm run dev</code>{' '}
            hoặc bản cài đặt desktop.
          </p>
        </div>
      </main>
    );
  }

  if (!isAuthenticated) {
    return (
      <LoginView
        initialApiBaseUrl={snapshot?.apiBaseUrl || 'http://localhost:3000/api/v1'}
        onSubmit={handleLoginSubmit}
      />
    );
  }

  const activeTicketSummary = toActiveTicketSummary(activeTicket);
  const endingTicketSummary = toActiveTicketSummary(endingTicket);

  const hiddenMediaElements = (
    <>
      <video ref={hiddenVideoRef} autoPlay muted playsInline hidden />
      <video id="remote-preview" autoPlay muted playsInline hidden />
      <canvas ref={hiddenCanvasRef} hidden />
    </>
  );

  if (isPortraitMobile) {
    return (
      <>
        {hiddenMediaElements}
        <div className="w-screen h-dvh overflow-y-auto bg-[#F4F6FB] text-[#17243D] flex flex-col px-3.5 pt-2 pb-0">
          {renderEmergencyError()}
          {renderLogoutConfirmNotification()}
      {renderCloseConfirmNotification()}
      {isSortMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#17243D]/12 backdrop-blur-[1.5px]"
          onClick={() => setIsSortMenuOpen(false)}
          aria-hidden="true"
        />
      )}
          {renderRejectConfirmNotification()}
          {renderRejectNotification()}
          {isDeviceMenuOpen && (
            <div
              data-testid="device-dropdown-backdrop"
              className="fixed inset-0 z-40 bg-[#17243D]/25 backdrop-blur-[2px] transition-opacity"
              onClick={() => setIsDeviceMenuOpen(false)}
              aria-hidden="true"
            />
          )}
          <header className="relative flex items-center justify-between gap-2 shrink-0 pb-2 border-b border-[#B4BDDE]/70">
            <div className="min-w-0 flex flex-col items-start">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-display text-[clamp(1.25rem,5.2vw,1.55rem)] font-extrabold tracking-[-0.02em] leading-none text-[#17243D]">
                  SmartDesk
                </h1>
              </div>
              <p className="mt-1.5 font-display text-[8px] font-semibold tracking-[0.18em] text-[#17243D]/60 uppercase leading-[1.1]">
                REMOTE AGENT
              </p>
              <div className="mt-2 flex items-center gap-1">
                <ShieldLockIcon className="w-3 h-3.5 shrink-0" />
                <h2 className="font-display text-[9.5px] font-bold tracking-[0.02em] text-[#1B6B52]">
                  Kết nối an toàn
                </h2>
              </div>
            </div>

            <div className="shrink-0 max-w-[60%] grid grid-cols-[auto_auto] gap-x-2 items-center text-right">
              <div className="col-start-1 row-start-1 min-w-0 text-right">
                <p className="font-display text-[11px] font-semibold leading-[1.1] text-[#17243D]">
                  {currentUser.fullName}
                </p>
                <p className="mt-1.5 font-display text-[9px] font-normal leading-[1.1] text-[#17243D]/60 truncate">
                  {currentUser.email}
                </p>
              </div>
              <div className="col-start-2 row-start-1 flex items-center">
                <RequesterAvatar compact />
              </div>

              <div className="col-start-1 row-start-2 mt-2 flex flex-col items-end">
                <p className="font-display text-[9px] font-normal text-[#17243D]/60 leading-[1.1] pb-1">
                  Thiết bị cần hỗ trợ
                </p>
                {renderDeviceSelector(true, 'right')}
              </div>
            </div>
          </header>

          <section className="shrink-0 py-1.5" aria-label="SmartDesk Tablet Interface">
            <TabletShowcase
              dinoPose={dinoPose}
              tabletStage={tabletStage}
              endSequencePhase={endSequencePhase}
              endSequenceFromStage={endSequenceFromStage}
              isScreenPickerOpen={isScreenPickerOpen}
              selectedShareSource={selectedShareSource}
              activeTicket={activeTicketSummary}
              endingTicket={endingTicketSummary}
              notification={tabletNotification}
              onDismissNotification={() => setTabletNotification(null)}
              onAllowControl={handleAllowControl}
              onDenyControl={handleDenyControl}
              onStopControl={handleStopControl}
              onDeclineStopControl={handleDeclineStopControl}
              onConfirmEndSession={handleConfirmEndSession}
              onOpenScreenPicker={handleOpenScreenPicker}
              onCloseScreenPicker={() => setIsScreenPickerOpen(false)}
              onSelectShareSource={handleSelectShareSource}
              displaySources={displaySources ?? []}
              isDisplayLoading={isDisplayLoading}
              onSelectDisplaySource={handleSelectDisplaySource}
              localStream={localStream}
              onToggleSharePause={handleToggleSharePause}
              resolution={tabletResolution}
              deviceType={tabletDeviceType}
              deviceStatus={tabletDeviceStatus}
              isDeviceSelected={isDeviceSelected}
              isHudControlsHidden={isHudControlsHidden}
              onToggleHudControls={setIsHudControlsHidden}
              compact
            />
          </section>

          <InventoryPanel
            bridge={bridge}
            deviceId={selectedDevice?.id ?? null}
            deviceLabel={selectedDevice?.name ?? null}
            enabled={!isSessionActive && selectedDevice?.status === 'verified'}
            onError={setAgentError}
          />

          <div className={`flex-1 flex flex-col ${isSessionActionsVisible ? 'min-h-[180px]' : 'min-h-[106px]'}`}>
            <div
              aria-hidden={!isSessionActionsVisible}
              style={{ willChange: 'flex-grow, opacity' }}
              className={`overflow-hidden min-h-0 flex flex-col border-b transition-[flex-grow,opacity,border-color,margin-bottom] duration-[480ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isSessionActionsVisible
                  ? 'grow basis-0 border-[#B4BDDE]/70 mb-0 opacity-100'
                  : 'grow-0 basis-0 border-transparent -mb-px opacity-0 pointer-events-none'
              }`}
            >
              <section
                className={`flex-1 min-h-0 flex flex-col py-2 transition-[transform,opacity] duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isSessionActionsVisible ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0'
                }`}
              >
                <div
                  className={`flex-1 min-h-0 flex flex-col transition-opacity duration-300 ${
                    !isLiveSessionEntered ? 'opacity-45 pointer-events-none' : ''
                  }`}
                >
                  <h2 className="shrink-0 pb-1 font-display text-[9px] font-semibold tracking-[0.08em] leading-none text-[#2F4375] uppercase">
                    THAO TÁC PHIÊN HỖ TRỢ
                  </h2>
                  <div className="mt-1 flex-1 min-h-0 flex items-center justify-evenly">
                    <button
                      type="button"
                      data-testid="btn-grant-control"
                      disabled={!canGrantControl}
                      onClick={handleRequestGrantControl}
                      aria-pressed={isRemoteControlGranted}
                      title={!canGrantControl ? 'Hãy chia sẻ màn hình trước khi cấp quyền điều khiển' : undefined}
                      className={`box-border border-0 w-fit max-w-full max-h-full min-w-0 group flex flex-col items-center justify-center text-center rounded-md px-3.5 py-2 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375] ${
                        canGrantControl ? 'cursor-pointer' : 'cursor-not-allowed opacity-45'
                      } ${
                        isRemoteControlGranted && canGrantControl
                          ? 'bg-[#DFE5F3]'
                          : canGrantControl
                            ? 'bg-transparent hover:bg-[#E7ECF7]'
                            : 'bg-transparent'
                      }`}
                    >
                      <KeyboardMouseIcon className="block h-[20px] w-auto shrink-0" />
                      <span className="mt-1.5 font-display text-[8.5px] font-medium leading-none text-[#2F4375] whitespace-nowrap">
                        Cấp quyền
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="btn-end-session"
                      disabled={!isLiveSessionEntered}
                      onClick={handleRequestEndSession}
                      className={`box-border border-0 w-fit max-w-full max-h-full min-w-0 group flex flex-col items-center justify-center text-center rounded-md px-3.5 py-2 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375] ${
                        isLiveSessionEntered ? 'cursor-pointer' : 'cursor-not-allowed'
                      } ${
                        tabletNotification?.kind === 'end-session' && isLiveSessionEntered
                          ? 'bg-[#FDE2E2]'
                          : isLiveSessionEntered
                            ? 'bg-transparent hover:bg-[#E7ECF7]'
                            : 'bg-transparent'
                      }`}
                    >
                      <GuideEndSessionIcon
                        centered
                        hoverTone="red"
                        active={tabletNotification?.kind === 'end-session'}
                        className="block h-[20px] w-auto shrink-0"
                      />
                      <span
                        className={`mt-1.5 font-display text-[8.5px] font-medium leading-none transition-colors duration-200 whitespace-nowrap ${
                          tabletNotification?.kind === 'end-session'
                            ? 'text-[#DC2626]'
                            : 'text-[#2F4375] group-hover:text-[#DC2626]'
                        }`}
                      >
                        Kết thúc phiên
                      </span>
                    </button>
                  </div>
                </div>
              </section>
            </div>

            <section
              style={{ willChange: 'flex-grow, opacity' }}
              className={`min-h-0 basis-auto flex flex-col border-b border-[#B4BDDE]/70 py-2 transition-[flex-grow,opacity] duration-[480ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isSessionActionsVisible ? 'grow-0' : 'grow'
              } ${!isQueueInteractive ? 'opacity-75 pointer-events-none' : ''}`}
            >
              <div className="shrink-0 pb-1">
                <div ref={ticketHeaderRowRef} className="relative flex items-center">
                  <h2
                    ref={ticketHeadingRef}
                    className="font-display text-[9px] font-semibold tracking-[0.08em] leading-none text-[#2F4375] uppercase"
                  >
                    Yêu cầu hỗ trợ chờ chấp nhận
                  </h2>
                  <span
                    style={
                      countCenterX !== null
                        ? { left: `${countCenterX}px`, transform: 'translate(-50%, -50%)' }
                        : undefined
                    }
                    className={`${
                      countCenterX !== null ? 'absolute top-1/2' : 'ml-2'
                    } font-display text-[9.5px] font-bold tabular-nums leading-none ${
                      pendingRequests.length > 0 ? 'text-[#DC2626]' : 'text-[#516BA4]/70'
                    }`}
                  >
                    {pendingRequests.length}
                  </span>
                </div>
              </div>

              <div
                data-testid="ticket-queue-dashed-box"
                className={`mt-1 rounded-lg border border-dashed border-[#8499C7]/85 bg-[#EAEFF8]/75 p-1.5 grow basis-auto min-h-0 overflow-y-auto ${
                  !isQueueInteractive || visibleRequests.length === 0
                    ? 'min-h-[40px] flex flex-col justify-center'
                    : ''
                }`}
              >
                {!isQueueInteractive ? (
                  <p className="text-center font-display text-[9px] font-normal leading-snug px-2 text-[#2F4375]/55">
                    Thiết bị không hoạt động
                  </p>
                ) : visibleRequests.length === 0 ? (
                  <p className="text-center font-display text-[9px] font-normal leading-snug px-2 text-[#2F4375]/55">
                    {selectedDevice ? (
                      <span className="inline-flex flex-wrap items-center justify-center gap-x-1">
                        <span className="whitespace-nowrap">Không có yêu cầu nào</span>
                        <span className="whitespace-nowrap">cho thiết bị này</span>
                      </span>
                    ) : (
                      'Không có yêu cầu nào'
                    )}
                  </p>
                ) : (
                  <div
                    className={isQueueLocked ? 'pointer-events-none select-none' : undefined}
                    title={isQueueLocked ? 'Đang trong phiên hỗ trợ' : undefined}
                    style={{
                      position: 'relative',
                      height: `${
                        isQueueStacked
                          ? 56 + (Math.min(visibleRequests.length, 4) - 1) * 8
                          : visibleRequests.length * 56 + Math.max(0, visibleRequests.length - 1) * 6
                      }px`,
                      transition: 'height 480ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  >
                    {visibleRequests.map((ticket, index) => {
                      const stackStep = Math.min(index, 3);
                      const stackedScale =
                        stackStep === 0 ? 1 : stackStep === 1 ? 0.985 : stackStep === 2 ? 0.97 : 0.955;
                      const translateY = isQueueStacked ? stackStep * 8 : index * (56 + 6);
                      const opacity = isQueueStacked && index > 3 ? 0 : 1;

                      return (
                        <div
                          key={ticket.id}
                          style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            right: 0,
                            zIndex: 20 - index,
                            transform: `translate3d(0, ${translateY}px, 0) scale(${
                              isQueueStacked ? stackedScale : 1
                            })`,
                            transformOrigin: 'top center',
                            opacity,
                            willChange: 'transform, opacity',
                            transition:
                              'transform 480ms cubic-bezier(0.22, 1, 0.36, 1), opacity 480ms cubic-bezier(0.22, 1, 0.36, 1)',
                          }}
                        >
                          <HelpdeskTicketCard
                            ticket={ticket}
                            index={index}
                            disabled={!isQueueInteractive || isQueueLocked}
                            torn={isQueueLocked}
                            compact
                            iconOnly
                            onAccept={handleAcceptRequest}
                            onReject={handleRejectRequest}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>

          <section className="shrink-0 border-b border-[#B4BDDE]/70 py-2" aria-label="Quy trình hỗ trợ">
            <h2 className="pb-1 font-display text-[9px] font-semibold tracking-[0.08em] leading-none text-[#2F4375] uppercase">
              Quy trình hỗ trợ
            </h2>
            <div className="mt-1 select-none">
              <div className="flex items-start justify-between gap-0.5">
                <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                  <div className="h-[22px] flex items-center justify-center shrink-0">
                    <GuideAcceptIcon className="w-[26px] h-auto" />
                  </div>
                  <span className="mt-0.5 font-display text-[7.5px] font-normal leading-none text-[#2F4375]">
                    Chấp nhận yêu cầu
                  </span>
                </div>

                <div className="h-[22px] flex items-center justify-center shrink-0">
                  <ThinArrow className="w-2.5 h-2" />
                </div>

                <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                  <div className="h-[22px] flex items-center justify-center shrink-0">
                    <ConnectingMonitorIcon className="w-[28px] h-auto" />
                  </div>
                  <span className="mt-0.5 font-display text-[7.5px] font-normal leading-none text-[#2F4375]">
                    Chờ bắt đầu phiên
                  </span>
                </div>

                <div className="h-[22px] flex items-center justify-center shrink-0">
                  <ThinArrow className="w-2.5 h-2" />
                </div>

                <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                  <div className="h-[22px] flex items-center justify-center shrink-0">
                    <GuidePickScreenIcon className="w-[26px] h-auto" />
                  </div>
                  <span className="mt-0.5 font-display text-[7.5px] font-normal leading-none text-[#2F4375]">
                    Chọn màn hình
                  </span>
                </div>
              </div>

              <div className="mt-1.5 flex items-start justify-between gap-0.5">
                <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                  <div className="h-[22px] flex items-center justify-center shrink-0">
                    <GuideControlGrantIcon className="w-[26px] h-auto" />
                  </div>
                  <span className="mt-0.5 font-display text-[7.5px] font-normal leading-none text-[#2F4375]">
                    Cấp quyền điều khiển
                  </span>
                </div>

                <div className="h-[22px] flex items-center justify-center shrink-0">
                  <ThinArrow className="w-2.5 h-2" />
                </div>

                <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                  <div className="h-[22px] flex items-center justify-center shrink-0">
                    <GuideTroubleshootIcon className="w-[26px] h-auto" />
                  </div>
                  <span className="mt-0.5 font-display text-[7.5px] font-normal leading-none text-[#2F4375]">
                    Xử lý sự cố
                  </span>
                </div>

                <div className="h-[22px] flex items-center justify-center shrink-0">
                  <ThinArrow className="w-2.5 h-2" />
                </div>

                <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                  <div className="h-[22px] flex items-center justify-center shrink-0">
                    <GuideEndSessionIcon className="w-[26px] h-auto" />
                  </div>
                  <span className="mt-0.5 font-display text-[7.5px] font-normal leading-none text-[#2F4375]">
                    Kết thúc phiên
                  </span>
                </div>
              </div>
            </div>
          </section>

          <section className="shrink-0 py-2 flex items-center justify-between gap-2">
            <p className="font-display italic -skew-x-6 text-[8px] font-normal leading-none text-[#17243D]/42 truncate">
              Sẵn sàng hỗ trợ từ xa
            </p>
            <button
              type="button"
              data-testid="btn-logout"
              disabled={isSessionActive}
              onClick={handleRequestLogout}
              title={isSessionActive ? 'Kết thúc phiên hỗ trợ hiện tại trước khi đăng xuất' : 'Đăng xuất'}
              className={`group inline-flex items-center gap-1.5 rounded-lg bg-[#FEE2E2] pl-1 pr-2.5 py-1 font-display text-[9px] font-semibold leading-none text-[#DC2626] transition-colors duration-200 shrink-0 focus-visible:outline-none ${
                isSessionActive
                  ? 'opacity-40 cursor-not-allowed'
                  : 'hover:bg-[#DC2626] hover:text-white hover:italic focus:bg-[#DC2626] focus:text-white focus:italic focus-visible:bg-[#DC2626] focus-visible:text-white focus-visible:italic cursor-pointer'
              }`}
            >
              <span
                className={`w-4.5 h-4.5 rounded-md bg-[#F4F6FB] flex items-center justify-center transition-colors duration-200 ${
                  isSessionActive
                    ? ''
                    : 'group-hover:bg-[#B91C1C] group-focus:bg-[#B91C1C] group-focus-visible:bg-[#B91C1C]'
                }`}
              >
                <LogoutIcon
                  className={`w-2.5 h-2.5 shrink-0 transition-transform duration-150 ${
                    isSessionActive
                      ? ''
                      : 'group-hover:translate-x-0.5 group-hover:-skew-x-6 group-focus:-skew-x-6 group-focus-visible:-skew-x-6'
                  }`}
                />
              </span>
              <span
                className={
                  isSessionActive
                    ? ''
                    : 'group-hover:italic group-focus:italic group-focus-visible:italic'
                }
              >
                Đăng xuất
              </span>
            </button>
          </section>
        </div>
      </>
    );
  }

  return (
    <>
      {hiddenMediaElements}
      <div className="w-screen h-dvh overflow-hidden bg-[#F4F6FB] text-[#17243D]">
        {renderEmergencyError()}
        {renderLogoutConfirmNotification()}
      {renderCloseConfirmNotification()}
      {isSortMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#17243D]/12 backdrop-blur-[1.5px]"
          onClick={() => setIsSortMenuOpen(false)}
          aria-hidden="true"
        />
      )}
        {renderRejectConfirmNotification()}
        {renderRejectNotification()}
        {isDeviceMenuOpen && (
          <div
            data-testid="device-dropdown-backdrop"
            className="fixed inset-0 z-40 bg-[#17243D]/25 backdrop-blur-[2px] transition-opacity"
            onClick={() => setIsDeviceMenuOpen(false)}
            aria-hidden="true"
          />
        )}
        <main className="w-full h-full px-5 pt-2.5 pb-0 sm:px-7 sm:pt-3 sm:pb-0 lg:px-8 xl:px-7 lg:pt-3 lg:pb-0 flex flex-col">
          {isWideHeader ? (
            <header className="relative grid grid-cols-[1.62fr_1fr] items-center shrink-0 pb-2.5 sm:pb-3 lg:pb-3 border-b border-[#B4BDDE]/70">
              <div className="min-w-0 pr-4 sm:pr-6 lg:pr-8 flex flex-col items-start">
                <div className="flex items-end gap-3.5 xl:gap-4 flex-wrap">
                  <h1 className="font-display text-[clamp(1.45rem,1.9vw,1.95rem)] font-extrabold tracking-[-0.025em] leading-[0.88] text-[#17243D]">
                    SmartDesk
                  </h1>
                  <div className="mb-[3px] inline-flex items-center gap-1.5 leading-none">
                    <ShieldLockIcon className="w-3.5 h-3.5 shrink-0" />
                    <h2 className="font-display text-[11px] font-bold tracking-[0.015em] leading-none text-[#1B6B52] whitespace-nowrap">
                      Kết nối an toàn
                    </h2>
                  </div>
                </div>
                <p className="mt-2 font-display text-[10px] font-semibold tracking-[0.22em] text-[#17243D]/60 uppercase leading-[1.2]">
                  REMOTE AGENT
                </p>
              </div>

              <div className="min-w-0 pl-4 sm:pl-6 lg:pl-8 xl:pl-5 grid grid-cols-[minmax(max-content,1fr)_auto_minmax(max-content,1fr)] items-center">
                <div className="min-w-0 flex flex-col items-start text-left">
                  <div ref={wideDeviceColRef} className="w-max flex flex-col items-start text-left">
                    <p className="font-display text-[10px] lg:text-[11px] font-semibold tracking-[0.1em] text-[#2F4375] uppercase leading-[1.2] pb-1.5 whitespace-nowrap">
                      Thiết bị cần hỗ trợ
                    </p>
                    <div className="ml-6 2xl:ml-7">
                      {renderDeviceSelector(false, 'left')}
                    </div>
                  </div>
                </div>

                <div
                  ref={wideDividerWrapRef}
                  className="px-2 2xl:px-3 flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <div
                    style={
                      wideDividerShiftX !== 0
                        ? { transform: `translateX(${wideDividerShiftX}px)` }
                        : undefined
                    }
                    className="h-10 w-0 border-l border-[#B4BDDE]/70"
                  />
                </div>

                <div className="min-w-0 pl-1.5 2xl:pl-2 flex items-center gap-2.5">
                  <div ref={wideAvatarRef} className="shrink-0 flex items-center">
                    <RequesterAvatar />
                  </div>
                  <div className="min-w-0 text-left">
                    <p className="font-display text-[13.5px] font-semibold leading-[1.1] text-[#17243D] truncate max-w-[200px]">
                      {currentUser.fullName}
                    </p>
                    <p className="mt-1.5 font-display text-[11px] font-normal leading-[1.1] text-[#17243D]/60 truncate">
                      {currentUser.email}
                    </p>
                  </div>
                </div>
              </div>
            </header>
          ) : (
            <header className="relative flex items-center justify-between gap-6 shrink-0 pb-2.5 sm:pb-3 lg:pb-3 border-b border-[#B4BDDE]/70">
              <div className="min-w-0 flex flex-col items-start">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="font-display text-[clamp(1.45rem,2.2vw,1.95rem)] font-extrabold tracking-[-0.025em] leading-none text-[#17243D]">
                    SmartDesk
                  </h1>
                </div>
                <p className="mt-2 font-display text-[10px] font-semibold tracking-[0.2em] text-[#17243D]/60 uppercase leading-[1.2]">
                  REMOTE AGENT
                </p>
                <div className="mt-2.5 flex items-center gap-1.5">
                  <ShieldLockIcon className="w-3.5 h-3.5 shrink-0" />
                  <h2 className="font-display text-[11px] lg:text-[11.5px] font-bold tracking-[0.015em] text-[#1B6B52]">
                    Kết nối an toàn
                  </h2>
                </div>
              </div>

              <div className="shrink-0 grid grid-cols-[auto_auto] gap-x-2.5 items-center text-right">
                <div className="col-start-1 row-start-1 min-w-0 text-right">
                  <p className="font-display text-[13.5px] font-semibold leading-[1.1] text-[#17243D] truncate max-w-[200px]">
                    {currentUser.fullName}
                  </p>
                  <p className="mt-1.5 font-display text-[11px] font-normal leading-[1.1] text-[#17243D]/60">
                    {currentUser.email}
                  </p>
                </div>
                <div className="col-start-2 row-start-1 flex items-center">
                  <RequesterAvatar />
                </div>

                <div className="col-start-1 row-start-2 mt-2 flex flex-col items-end">
                  <p className="font-display text-[11px] font-normal text-[#17243D]/60 leading-[1.1] pb-1">
                    Thiết bị cần hỗ trợ
                  </p>
                  {renderDeviceSelector(false, 'right')}
                </div>
              </div>
            </header>
          )}

          <div className="flex-1 min-h-0 grid grid-cols-[1.62fr_1fr] items-stretch">
            <div className="flex min-h-0 min-w-0 flex-col overflow-y-auto">
              <section
                className="flex flex-1 min-h-32 min-w-0 items-center justify-center py-3 lg:py-3.5 pr-4 sm:pr-6 lg:pr-8 [container-type:size]"
                aria-label="SmartDesk Tablet Interface"
              >
                {/* Fit the 1.52:1 screen in the space left by the preview, allowing for the frame. */}
                <div className="w-full max-w-[calc((100cqh-24px)*1.52)]">
                  <TabletShowcase
                    dinoPose={dinoPose}
                    tabletStage={tabletStage}
                    endSequencePhase={endSequencePhase}
                    endSequenceFromStage={endSequenceFromStage}
                    isScreenPickerOpen={isScreenPickerOpen}
                    selectedShareSource={selectedShareSource}
                    activeTicket={activeTicketSummary}
                    endingTicket={endingTicketSummary}
                    notification={tabletNotification}
                    onDismissNotification={() => setTabletNotification(null)}
                    onAllowControl={handleAllowControl}
                    onDenyControl={handleDenyControl}
                    onStopControl={handleStopControl}
                    onDeclineStopControl={handleDeclineStopControl}
                    onConfirmEndSession={handleConfirmEndSession}
                    onOpenScreenPicker={handleOpenScreenPicker}
                    onCloseScreenPicker={() => setIsScreenPickerOpen(false)}
                    onSelectShareSource={handleSelectShareSource}
                    displaySources={displaySources ?? []}
                    isDisplayLoading={isDisplayLoading}
                    onSelectDisplaySource={handleSelectDisplaySource}
                    localStream={localStream}
                    onToggleSharePause={handleToggleSharePause}
                    resolution={tabletResolution}
                    deviceType={tabletDeviceType}
                    deviceStatus={tabletDeviceStatus}
                    isDeviceSelected={isDeviceSelected}
                    isHudControlsHidden={isHudControlsHidden}
                    onToggleHudControls={setIsHudControlsHidden}
                  />
                </div>
              </section>
              <div ref={setInventoryPreviewHost} className="shrink-0 pr-4 sm:pr-6 lg:pr-8 empty:hidden" />
            </div>

            <aside
              data-testid="right-sidebar"
              className="relative h-full min-h-0 min-w-0 pl-4 sm:pl-6 lg:pl-8 xl:pl-5 flex flex-col [@media(max-height:560px)]:overflow-y-auto"
              aria-label="System Specifications and Controls"
            >
              <span
                aria-hidden="true"
                data-testid="right-sidebar-divider"
                className="pointer-events-none absolute left-0 top-3.5 bottom-3.5 xl:top-4 xl:bottom-4 w-0 border-l border-[#B4BDDE]/70"
              />

              <div
                aria-hidden={!isSessionActionsVisible}
                style={{ willChange: 'flex-grow, opacity' }}
                className={`overflow-hidden min-h-0 flex flex-col border-b transition-[flex-grow,opacity,border-color,margin-bottom] duration-[480ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isSessionActionsVisible
                    ? 'grow basis-0 border-[#B4BDDE]/70 mb-0 opacity-100'
                    : 'grow-0 basis-0 border-transparent -mb-px opacity-0 pointer-events-none'
                }`}
              >
                <section
                  data-testid="section-session-actions"
                  className={`flex-1 min-h-0 flex flex-col pt-4 pb-3 lg:pt-[18px] lg:pb-3.5 xl:pt-[21px] xl:pb-4 transition-[transform,opacity] duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isSessionActionsVisible ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0'
                  }`}
                >
                  <div
                    className={`flex-1 min-h-0 flex flex-col transition-opacity duration-300 ${
                      !isLiveSessionEntered ? 'opacity-45 pointer-events-none' : ''
                    }`}
                  >
                    <h2 className="shrink-0 pb-1.5 lg:pb-2 font-display text-[10px] lg:text-[11px] font-semibold tracking-[0.1em] leading-none text-[#2F4375] uppercase">
                      THAO TÁC PHIÊN HỖ TRỢ
                    </h2>
                    <div className="-ml-4 sm:-ml-6 lg:-ml-8 xl:-ml-5 mt-1 lg:mt-1.5 flex-1 min-h-0 flex items-center justify-evenly">
                      <button
                        type="button"
                        data-testid="btn-grant-control"
                        disabled={!canGrantControl}
                        onClick={handleRequestGrantControl}
                        title={!canGrantControl ? 'Hãy chia sẻ màn hình trước khi cấp quyền điều khiển' : undefined}
                        className={`box-border border-0 w-fit max-w-full max-h-full min-w-0 group flex flex-col items-center justify-center text-center rounded-lg lg:rounded-xl xl:rounded-2xl px-3.5 py-2 lg:px-[22px] lg:py-[11px] xl:px-[28px] xl:py-[14px] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375] ${
                          canGrantControl ? 'cursor-pointer' : 'cursor-not-allowed opacity-45'
                        } ${
                          isRemoteControlGranted && canGrantControl
                            ? 'bg-[#DFE5F3]'
                            : canGrantControl
                              ? 'bg-transparent hover:bg-[#E7ECF7]'
                              : 'bg-transparent'
                        }`}
                        aria-pressed={isRemoteControlGranted}
                      >
                        <KeyboardMouseIcon className="block h-[22px] lg:h-[30px] xl:h-[38px] w-auto shrink-0" />
                        <span className="mt-1.5 lg:mt-2 xl:mt-2.5 font-display text-[9.5px] lg:text-[10.5px] xl:text-[13px] font-medium leading-none text-[#2F4375] whitespace-nowrap">
                          Cấp quyền
                        </span>
                      </button>

                      <button
                        type="button"
                        data-testid="btn-end-session"
                        disabled={!isLiveSessionEntered}
                        onClick={handleRequestEndSession}
                        className={`box-border border-0 w-fit max-w-full max-h-full min-w-0 group flex flex-col items-center justify-center text-center rounded-lg lg:rounded-xl xl:rounded-2xl px-3.5 py-2 lg:px-[22px] lg:py-[11px] xl:px-[28px] xl:py-[14px] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4375] ${
                          isLiveSessionEntered ? 'cursor-pointer' : 'cursor-not-allowed'
                        } ${
                          tabletNotification?.kind === 'end-session' && isLiveSessionEntered
                            ? 'bg-[#FDE2E2]'
                            : isLiveSessionEntered
                              ? 'bg-transparent hover:bg-[#E7ECF7]'
                              : 'bg-transparent'
                        }`}
                      >
                        <GuideEndSessionIcon
                          centered
                          hoverTone="red"
                          active={tabletNotification?.kind === 'end-session'}
                          className="block h-[22px] lg:h-[30px] xl:h-[38px] w-auto shrink-0"
                        />
                        <span
                          className={`mt-1.5 lg:mt-2 xl:mt-2.5 font-display text-[9.5px] lg:text-[10.5px] xl:text-[13px] font-medium leading-none transition-colors duration-200 whitespace-nowrap ${
                            tabletNotification?.kind === 'end-session'
                              ? 'text-[#DC2626]'
                              : 'text-[#2F4375] group-hover:text-[#DC2626]'
                          }`}
                        >
                          Kết thúc phiên
                        </span>
                      </button>
                    </div>
                  </div>
                </section>
              </div>

              <InventoryPanel
                bridge={bridge}
                deviceId={selectedDevice?.id ?? null}
                deviceLabel={selectedDevice?.name ?? null}
                enabled={!isSessionActive && selectedDevice?.status === 'verified'}
                onError={setAgentError}
                previewHost={inventoryPreviewHost}
              />

              <section
                data-testid="section-ticket-queue"
                style={{ willChange: 'flex-grow, opacity' }}
                className={`min-h-[106px] basis-auto flex flex-col border-b border-[#B4BDDE]/70 pb-3 lg:pb-3.5 xl:pb-4 transition-[flex-grow,opacity,padding-top] duration-[480ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isSessionActionsVisible
                    ? 'grow-0 pt-3 lg:pt-3.5 xl:pt-4'
                    : 'grow pt-[17px] lg:pt-[19px] xl:pt-[22px]'
                } ${!isQueueInteractive ? 'opacity-75 pointer-events-none' : ''}`}
              >
                <div className="shrink-0 pb-1.5 lg:pb-2">
                  <div ref={ticketHeaderRowRef} className="relative flex items-center">
                    <h2
                      ref={ticketHeadingRef}
                      className="font-display text-[10px] lg:text-[11px] font-semibold tracking-[0.1em] leading-none text-[#2F4375] uppercase"
                    >
                      Yêu cầu hỗ trợ chờ chấp nhận
                    </h2>
                    <span
                      ref={ticketCountRef}
                      className={`ml-2 shrink-0 font-display text-[10.5px] lg:text-[11px] font-bold tabular-nums leading-none ${
                        pendingRequests.length > 0 ? 'text-[#DC2626]' : 'text-[#516BA4]/70'
                      }`}
                    >
                      {pendingRequests.length}
                    </span>
                    {renderSortMenuButton()}
                  </div>
                </div>

                <div
                  data-testid="ticket-queue-dashed-box"
                  className={`mt-1 rounded-lg border border-dashed border-[#8499C7]/85 bg-[#EAEFF8]/75 p-2 xl:p-2.5 grow basis-auto min-h-0 ${
                    viewport.h >= 780 && visibleRequests.length <= 4
                      ? 'overflow-visible'
                      : 'overflow-y-auto'
                  } ${
                    !isQueueInteractive || visibleRequests.length === 0
                      ? 'min-h-[64px] flex flex-col justify-center'
                      : ''
                  }`}
                >
                  {!isQueueInteractive ? (
                    <p className="text-center font-display text-[10px] lg:text-[10.5px] xl:text-[11px] font-normal leading-snug px-2 text-[#2F4375]/55">
                      Thiết bị không hoạt động
                    </p>
                  ) : visibleRequests.length === 0 ? (
                    <p
                      data-testid="empty-queue-message"
                      className="text-center font-display text-[10px] lg:text-[10.5px] xl:text-[11px] font-normal leading-snug px-2 text-[#2F4375]/55"
                    >
                      {selectedDevice ? (
                        <span className="inline-flex flex-wrap items-center justify-center gap-x-1">
                          <span className="whitespace-nowrap">Không có yêu cầu nào</span>
                          <span className="whitespace-nowrap">cho thiết bị này</span>
                        </span>
                      ) : (
                        'Không có yêu cầu nào'
                      )}
                    </p>
                  ) : (
                    <div
                      className={isQueueLocked ? 'pointer-events-none select-none' : undefined}
                      title={isQueueLocked ? 'Đang trong phiên hỗ trợ' : undefined}
                      style={{
                        position: 'relative',
                        height: `${
                          isQueueStacked
                            ? 70 + (Math.min(visibleRequests.length, 4) - 1) * 8
                            : visibleRequests.length * 70 + Math.max(0, visibleRequests.length - 1) * 6
                        }px`,
                        transition: 'height 480ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    >
                      {visibleRequests.map((ticket, index) => {
                        const stackStep = Math.min(index, 3);
                        const stackedScale =
                          stackStep === 0 ? 1 : stackStep === 1 ? 0.985 : stackStep === 2 ? 0.97 : 0.955;
                        const translateY = isQueueStacked ? stackStep * 8 : index * (70 + 6);
                        const opacity = isQueueStacked && index > 3 ? 0 : 1;

                        return (
                          <div
                            key={ticket.id}
                            style={{
                              position: 'absolute',
                              top: 0,
                              left: 0,
                              right: 0,
                              zIndex: 20 - index,
                              transform: `translate3d(0, ${translateY}px, 0) scale(${
                                isQueueStacked ? stackedScale : 1
                              })`,
                              transformOrigin: 'top center',
                              opacity,
                              willChange: 'transform, opacity',
                              transition:
                                'transform 480ms cubic-bezier(0.22, 1, 0.36, 1), opacity 480ms cubic-bezier(0.22, 1, 0.36, 1)',
                            }}
                          >
                            <HelpdeskTicketCard
                              ticket={ticket}
                              index={index}
                              disabled={!isQueueInteractive || isQueueLocked}
                              torn={isQueueLocked}
                              iconOnly={!isWideHeader}
                              onAccept={handleAcceptRequest}
                              onReject={handleRejectRequest}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>

              <section
                data-testid="section-support-flow"
                className="shrink-0 border-b border-[#B4BDDE]/70 py-3 lg:py-3.5 xl:py-4"
                aria-label="Quy trình hỗ trợ"
              >
                <h2 className="pb-1.5 lg:pb-2 font-display text-[10px] lg:text-[11px] font-semibold tracking-[0.1em] leading-none text-[#2F4375] uppercase">
                  Quy trình hỗ trợ
                </h2>
                <div className="mt-1 xl:mt-1.5 select-none">
                  <div className="flex items-start justify-between gap-1">
                    <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                      <div className="h-[26px] lg:h-[30px] flex items-center justify-center shrink-0">
                        <GuideAcceptIcon className="w-[32px] lg:w-[36px] h-auto" />
                      </div>
                      <span className="mt-1 font-display text-[9px] lg:text-[9.5px] font-normal leading-none text-[#2F4375]">
                        Chấp nhận yêu cầu
                      </span>
                    </div>

                    <div className="h-[26px] lg:h-[30px] flex items-center justify-center shrink-0">
                      <ThinArrow className="w-3 h-2.5" />
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                      <div className="h-[26px] lg:h-[30px] flex items-center justify-center shrink-0">
                        <ConnectingMonitorIcon className="w-[32px] lg:w-[36px] h-auto" />
                      </div>
                      <span className="mt-1 font-display text-[9px] lg:text-[9.5px] font-normal leading-none text-[#2F4375]">
                        Chờ bắt đầu phiên
                      </span>
                    </div>

                    <div className="h-[26px] lg:h-[30px] flex items-center justify-center shrink-0">
                      <ThinArrow className="w-3 h-2.5" />
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                      <div className="h-[26px] lg:h-[30px] flex items-center justify-center shrink-0">
                        <GuidePickScreenIcon className="w-[32px] lg:w-[36px] h-auto" />
                      </div>
                      <span className="mt-1 font-display text-[9px] lg:text-[9.5px] font-normal leading-none text-[#2F4375]">
                        Chọn màn hình
                      </span>
                    </div>
                  </div>

                  <div className="mt-2.5 xl:mt-3.5 flex items-start justify-between gap-1">
                    <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                      <div className="h-[26px] lg:h-[30px] flex items-center justify-center shrink-0">
                        <GuideControlGrantIcon className="w-[32px] lg:w-[36px] h-auto" />
                      </div>
                      <span className="mt-1 font-display text-[9px] lg:text-[9.5px] font-normal leading-none text-[#2F4375]">
                        Cấp quyền điều khiển
                      </span>
                    </div>

                    <div className="h-[26px] lg:h-[30px] flex items-center justify-center shrink-0">
                      <ThinArrow className="w-3 h-2.5" />
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                      <div className="h-[26px] lg:h-[30px] flex items-center justify-center shrink-0">
                        <GuideTroubleshootIcon className="w-[32px] lg:w-[36px] h-auto" />
                      </div>
                      <span className="mt-1 font-display text-[9px] lg:text-[9.5px] font-normal leading-none text-[#2F4375]">
                        Xử lý sự cố
                      </span>
                    </div>

                    <div className="h-[26px] lg:h-[30px] flex items-center justify-center shrink-0">
                      <ThinArrow className="w-3 h-2.5" />
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                      <div className="h-[26px] lg:h-[30px] flex items-center justify-center shrink-0">
                        <GuideEndSessionIcon className="w-[32px] lg:w-[36px] h-auto" />
                      </div>
                      <span className="mt-1 font-display text-[9px] lg:text-[9.5px] font-normal leading-none text-[#2F4375]">
                        Kết thúc phiên
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              <section className="shrink-0 py-2.5 lg:py-3 flex items-center justify-between gap-3">
                <p className="font-display italic -skew-x-6 text-[9.5px] lg:text-[10px] font-normal leading-none text-[#17243D]/42 truncate">
                  Sẵn sàng hỗ trợ từ xa
                </p>
                <button
                  type="button"
                  data-testid="btn-logout"
                  disabled={isSessionActive}
                  onClick={handleRequestLogout}
                  title={isSessionActive ? 'Kết thúc phiên hỗ trợ hiện tại trước khi đăng xuất' : 'Đăng xuất'}
                  className={`group inline-flex items-center gap-2 rounded-xl bg-[#FEE2E2] pl-1.5 pr-3.5 py-1.5 font-display text-[11px] font-semibold leading-none text-[#DC2626] transition-colors duration-200 shrink-0 focus-visible:outline-none ${
                    isSessionActive
                      ? 'opacity-40 cursor-not-allowed'
                      : 'hover:bg-[#DC2626] hover:text-white hover:italic focus:bg-[#DC2626] focus:text-white focus:italic focus-visible:bg-[#DC2626] focus-visible:text-white focus-visible:italic cursor-pointer'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-lg bg-[#F4F6FB] flex items-center justify-center transition-colors duration-200 ${
                      isSessionActive
                        ? ''
                        : 'group-hover:bg-[#B91C1C] group-focus:bg-[#B91C1C] group-focus-visible:bg-[#B91C1C]'
                    }`}
                  >
                    <LogoutIcon
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                        isSessionActive
                          ? ''
                          : 'group-hover:translate-x-0.5 group-hover:-skew-x-6 group-focus:-skew-x-6 group-focus-visible:-skew-x-6'
                      }`}
                    />
                  </span>
                  <span
                    className={
                      isSessionActive
                        ? ''
                        : 'group-hover:italic group-focus:italic group-focus-visible:italic'
                    }
                  >
                    Đăng xuất
                  </span>
                </button>
              </section>
            </aside>
          </div>
        </main>
      </div>
    </>
  );
}

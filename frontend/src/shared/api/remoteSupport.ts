import { apiRequest } from './client';
import type {
  DeviceVerificationStatus,
  LiveSessionStateRecord,
  NotificationRecord,
  RemoteInputEventRecord,
  RemoteInputKey,
  RemoteInputKind,
  RemoteSupportSessionRecord,
  RemoteSupportConfig,
  TicketRemoteSupportContext,
  UserDeviceRecord,
  WebRtcIceCandidateRecord,
  WebRtcSignalSnapshotRecord,
} from './types';

export interface CreateDevicePayload {
  label: string;
  osName?: string;
}

export interface UpdateDevicePayload {
  label?: string;
  osName?: string | null;
  active?: boolean;
}

export interface FlagTicketRemoteSupportPayload {
  remoteSupportRequested: boolean;
  preferredDeviceId?: string | null;
}

export interface RequestRemoteSessionPayload {
  deviceId: string;
  requestNote?: string;
}

export async function getRemoteSupportConfig(): Promise<RemoteSupportConfig> {
  const result = await apiRequest<{ config: RemoteSupportConfig }>(
    '/remote-support/config',
  );
  return result.config;
}

export async function getMyDevices(): Promise<UserDeviceRecord[]> {
  const result = await apiRequest<{ devices: UserDeviceRecord[] }>(
    '/remote-support/devices/my',
  );
  return result.devices;
}

export async function createMyDevice(
  payload: CreateDevicePayload,
): Promise<UserDeviceRecord> {
  const result = await apiRequest<{ device: UserDeviceRecord }>(
    '/remote-support/devices/my',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  return result.device;
}

export async function updateMyDevice(
  id: string,
  payload: UpdateDevicePayload,
): Promise<UserDeviceRecord> {
  const result = await apiRequest<{ device: UserDeviceRecord }>(
    `/remote-support/devices/my/${id}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  return result.device;
}

export async function verifyRemoteDevice(
  deviceId: string,
  payload: {
    verificationStatus: DeviceVerificationStatus;
    verificationMethod?: 'IN_PERSON';
    reason: string;
  },
): Promise<UserDeviceRecord> {
  const result = await apiRequest<{ device: UserDeviceRecord }>(
    `/remote-support/devices/${deviceId}/verify`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  return result.device;
}

export async function flagTicketRemoteSupport(
  ticketId: string,
  payload: FlagTicketRemoteSupportPayload,
): Promise<TicketRemoteSupportContext> {
  return apiRequest<TicketRemoteSupportContext>(
    `/remote-support/tickets/${ticketId}/flag`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
}

export async function getTicketRemoteSupportContext(
  ticketId: string,
): Promise<TicketRemoteSupportContext> {
  return apiRequest<TicketRemoteSupportContext>(
    `/remote-support/tickets/${ticketId}/sessions`,
  );
}

export async function requestRemoteSession(
  ticketId: string,
  payload: RequestRemoteSessionPayload,
): Promise<RemoteSupportSessionRecord> {
  const result = await apiRequest<{ session: RemoteSupportSessionRecord }>(
    `/remote-support/tickets/${ticketId}/sessions`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  return result.session;
}

export async function approveRemoteSession(
  sessionId: string,
): Promise<RemoteSupportSessionRecord> {
  const result = await apiRequest<{ session: RemoteSupportSessionRecord }>(
    `/remote-support/sessions/${sessionId}/approve`,
    {
      method: 'POST',
    },
  );
  return result.session;
}

export async function rejectRemoteSession(
  sessionId: string,
  reason?: string,
): Promise<RemoteSupportSessionRecord> {
  const result = await apiRequest<{ session: RemoteSupportSessionRecord }>(
    `/remote-support/sessions/${sessionId}/reject`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
  );
  return result.session;
}

export async function startRemoteSession(
  sessionId: string,
): Promise<RemoteSupportSessionRecord> {
  const result = await apiRequest<{ session: RemoteSupportSessionRecord }>(
    `/remote-support/sessions/${sessionId}/start`,
    {
      method: 'POST',
    },
  );
  return result.session;
}

export async function completeRemoteSession(
  sessionId: string,
  resultSummary: string,
): Promise<RemoteSupportSessionRecord> {
  const result = await apiRequest<{ session: RemoteSupportSessionRecord }>(
    `/remote-support/sessions/${sessionId}/complete`,
    {
      method: 'POST',
      body: JSON.stringify({ resultSummary }),
    },
  );
  return result.session;
}

export async function cancelRemoteSession(
  sessionId: string,
  reason?: string,
): Promise<RemoteSupportSessionRecord> {
  const result = await apiRequest<{ session: RemoteSupportSessionRecord }>(
    `/remote-support/sessions/${sessionId}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
  );
  return result.session;
}

export async function getMyNotifications(
  unreadOnly = false,
  limit = 15,
): Promise<{
  notifications: NotificationRecord[];
  unreadCount: number;
  total: number;
}> {
  const qs = new URLSearchParams();
  if (unreadOnly) qs.set('unreadOnly', 'true');
  qs.set('limit', String(limit));
  return apiRequest<{
    notifications: NotificationRecord[];
    unreadCount: number;
    total: number;
  }>(`/remote-support/notifications?${qs.toString()}`);
}

export async function markNotificationRead(
  notificationId: string,
): Promise<NotificationRecord> {
  const result = await apiRequest<{ notification: NotificationRecord }>(
    `/remote-support/notifications/${notificationId}/read`,
    {
      method: 'PATCH',
    },
  );
  return result.notification;
}

export async function markAllNotificationsRead(): Promise<{
  updatedCount: number;
}> {
  return apiRequest<{ updatedCount: number }>(
    '/remote-support/notifications/read-all',
    {
      method: 'PATCH',
    },
  );
}

export async function getLiveSessionState(
  sessionId: string,
  consumeInputs = false,
  options?: { signal?: AbortSignal; includeFrame?: boolean },
): Promise<LiveSessionStateRecord> {
  const query = new URLSearchParams();
  if (consumeInputs) query.set('consumeInputs', 'true');
  if (options?.includeFrame === false) query.set('includeFrame', 'false');
  const qs = query.size ? `?${query}` : '';
  const result = await apiRequest<{ live: LiveSessionStateRecord }>(
    `/remote-support/sessions/${sessionId}/live${qs}`,
    { signal: options?.signal },
  );
  return result.live;
}

export async function updateLiveControlSettings(
  sessionId: string,
  payload: {
    streaming?: boolean;
    remoteControlEnabled?: boolean;
  },
  signal?: AbortSignal,
): Promise<LiveSessionStateRecord> {
  const result = await apiRequest<{ live: LiveSessionStateRecord }>(
    `/remote-support/sessions/${sessionId}/live-settings`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5_000)]) : AbortSignal.timeout(5_000),
    },
  );
  return result.live;
}

export async function pushLiveFrame(
  sessionId: string,
  payload: { frameDataUrl: string; width: number; height: number },
  signal?: AbortSignal,
): Promise<{ ok: true; frameUpdatedAt: number }> {
  return apiRequest<{ ok: true; frameUpdatedAt: number }>(
    `/remote-support/sessions/${sessionId}/live-frame`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(4_000)]) : AbortSignal.timeout(4_000),
    },
  );
}

export async function sendRemoteInput(
  sessionId: string,
  payload: {
    kind: RemoteInputKind;
    xRatio?: number;
    yRatio?: number;
    button?: 'LEFT' | 'RIGHT' | 'MIDDLE';
    scrollX?: number;
    scrollY?: number;
    key?: RemoteInputKey;
    text?: string;
  },
  signal?: AbortSignal,
): Promise<{ event: RemoteInputEventRecord }> {
  return apiRequest<{ event: RemoteInputEventRecord }>(
    `/remote-support/sessions/${sessionId}/live-input`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    },
  );
}

export async function exchangeWebRtcSignal(
  sessionId: string,
  payload: {
    offerGeneration?: number;
    sdpOffer?: { type: 'offer'; sdp: string };
    sdpAnswer?: { type: 'answer'; sdp: string };
    iceCandidate?: WebRtcIceCandidateRecord;
    p2pConnected?: boolean;
    requestRenegotiate?: boolean;
  },
  signal?: AbortSignal,
): Promise<WebRtcSignalSnapshotRecord> {
  const result = await apiRequest<{ webrtc: WebRtcSignalSnapshotRecord }>(
    `/remote-support/sessions/${sessionId}/webrtc-signal`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5_000)]) : AbortSignal.timeout(5_000),
    },
  );
  return result.webrtc;
}

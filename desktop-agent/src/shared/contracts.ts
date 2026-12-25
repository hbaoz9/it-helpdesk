export type RemoteSessionStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';

export type RemoteInputKind =
  | 'LASER'
  | 'MOVE'
  | 'CLICK'
  | 'SCROLL'
  | 'KEY_DOWN'
  | 'KEY_UP'
  | 'TYPE_TEXT';

export type RemoteKeyName =
  | 'A'
  | 'B'
  | 'C'
  | 'D'
  | 'E'
  | 'F'
  | 'G'
  | 'H'
  | 'I'
  | 'J'
  | 'K'
  | 'L'
  | 'M'
  | 'N'
  | 'O'
  | 'P'
  | 'Q'
  | 'R'
  | 'S'
  | 'T'
  | 'U'
  | 'V'
  | 'W'
  | 'X'
  | 'Y'
  | 'Z'
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | 'ENTER'
  | 'TAB'
  | 'ESC'
  | 'SPACE'
  | 'BACKSPACE'
  | 'DELETE'
  | 'INSERT'
  | 'HOME'
  | 'END'
  | 'PAGEUP'
  | 'PAGEDOWN'
  | 'ARROWUP'
  | 'ARROWDOWN'
  | 'ARROWLEFT'
  | 'ARROWRIGHT'
  | 'F1'
  | 'F2'
  | 'F3'
  | 'F4'
  | 'F5'
  | 'F6'
  | 'F7'
  | 'F8'
  | 'F9'
  | 'F10'
  | 'F11'
  | 'F12';

export const REMOTE_KEY_NAMES: readonly RemoteKeyName[] = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'I',
  'J',
  'K',
  'L',
  'M',
  'N',
  'O',
  'P',
  'Q',
  'R',
  'S',
  'T',
  'U',
  'V',
  'W',
  'X',
  'Y',
  'Z',
  '0',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'ENTER',
  'TAB',
  'ESC',
  'SPACE',
  'BACKSPACE',
  'DELETE',
  'INSERT',
  'HOME',
  'END',
  'PAGEUP',
  'PAGEDOWN',
  'ARROWUP',
  'ARROWDOWN',
  'ARROWLEFT',
  'ARROWRIGHT',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
  'F12',
];

export interface AgentUser {
  id: string;
  email: string;
  fullName: string;
  roles: string[];
}

export interface AgentDevice {
  id: string;
  label: string;
  osName: string | null;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REVOKED';
  active: boolean;
}

export interface AgentRemoteSession {
  id: string;
  ticketId: string;
  ticketCode: string;
  ticketTitle: string;
  deviceId: string;
  deviceLabel: string;
  deviceOsName: string | null;
  status: RemoteSessionStatus;
  requestNote: string | null;
  requestedAt: string;
  approvalExpiresAt: string | null;
  requester: { id: string; fullName: string; email?: string };
  technician: { id: string; fullName: string; email?: string };
}

export interface RemoteInputCommand {
  id: string;
  kind: RemoteInputKind;
  xRatio?: number;
  yRatio?: number;
  button?: 'LEFT' | 'RIGHT' | 'MIDDLE';
  scrollX?: number;
  scrollY?: number;
  key?: RemoteKeyName;
  text?: string;
  textLength?: number;
  actorName: string;
  createdAt: number;
}

export interface WebRtcIceCandidate {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
}

export interface WebRtcSignal {
  offerGeneration: number;
  sdpOffer: { type: 'offer'; sdp: string } | null;
  sdpAnswer: { type: 'answer'; sdp: string } | null;
  requesterIceCandidates: WebRtcIceCandidate[];
  technicianIceCandidates: WebRtcIceCandidate[];
  p2pConnected: boolean;
  renegotiateRequested: boolean;
}

export interface LiveSessionState {
  sessionId: string;
  streaming: boolean;
  remoteControlEnabled: boolean;
  frameDataUrl: string | null;
  frameWidth: number;
  frameHeight: number;
  frameUpdatedAt: number | null;
  webrtc: WebRtcSignal;
  pendingInputs: RemoteInputCommand[];
}

export interface AgentSnapshot {
  apiBaseUrl: string;
  user: AgentUser | null;
  devices: AgentDevice[];
  selectedDeviceId: string | null;
  pendingSessions: AgentRemoteSession[];
  activeSession: AgentRemoteSession | null;
  live: Omit<LiveSessionState, 'pendingInputs'> | null;
  localScreenSharing: boolean;
  localRemoteControl: boolean;
  error: string | null;
}

export interface DesktopCaptureSource {
  id: string;
  name: string;
  displayId: string;
  width: number;
  height: number;
}

export interface DisplayTarget {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
}

export interface LiveInputPayload {
  kind: RemoteInputKind;
  xRatio?: number;
  yRatio?: number;
  button?: 'LEFT' | 'RIGHT' | 'MIDDLE';
  scrollX?: number;
  scrollY?: number;
  key?: RemoteKeyName;
  text?: string;
}

export interface WebRtcSignalPayload {
  offerGeneration?: number;
  sdpOffer?: { type: 'offer'; sdp: string };
  sdpAnswer?: { type: 'answer'; sdp: string };
  iceCandidate?: WebRtcIceCandidate;
  p2pConnected?: boolean;
  requestRenegotiate?: boolean;
}

import type { InventoryPreview, InventoryReceipt } from './hardware.js';

export interface AgentBridge {
  login(input: {
    apiBaseUrl: string;
    email: string;
    password: string;
  }): Promise<AgentSnapshot>;
  logout(): Promise<void>;
  refresh(): Promise<AgentSnapshot>;
  selectDevice(deviceId: string): Promise<AgentSnapshot>;
  prepareInventory(deviceId: string, includeHostname: boolean): Promise<InventoryPreview>;
  submitInventory(deviceId: string, previewId: string, includeHostname: boolean): Promise<InventoryReceipt>;
  discardInventory(): Promise<void>;
  approveSession(sessionId: string): Promise<AgentSnapshot>;
  rejectSession(sessionId: string): Promise<AgentSnapshot>;
  listDisplays(): Promise<DesktopCaptureSource[]>;
  prepareScreenShare(
    sourceId: string,
    width: number,
    height: number,
  ): Promise<void>;
  confirmScreenShare(): Promise<AgentSnapshot>;
  stopScreenShare(): Promise<void>;
  setRemoteControl(enabled: boolean): Promise<AgentSnapshot>;
  cancelSession(): Promise<void>;
  exchangeSignal(
    sessionId: string,
    payload: WebRtcSignalPayload,
  ): Promise<WebRtcSignal>;
  pushFrame(
    sessionId: string,
    payload: { frameDataUrl: string; width: number; height: number },
  ): Promise<void>;
  onState(listener: (state: AgentSnapshot) => void): () => void;
  confirmClose(): Promise<void>;
  onCloseRequested(listener: () => void): () => void;
  onEmergencyStop(listener: (reason: string) => void): () => void;
}

declare global {
  interface Window {
    smartDeskAgent: AgentBridge;
  }
}

export type RoleCode = 'REQUESTER' | 'TECHNICIAN' | 'SUPERVISOR' | 'ADMIN';
export type TicketStatus =
  | 'NEW'
  | 'TRIAGED'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'WAITING_REQUESTER'
  | 'RESOLVED'
  | 'CLOSED'
  | 'REJECTED';
export type TicketPriority = 'P1' | 'P2' | 'P3' | 'P4';
export type ImpactLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type UrgencyLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type SlaHealthStatus = 'MET' | 'ON_TRACK' | 'AT_RISK' | 'BREACHED' | 'EXCLUDED';
export type TicketStatusGroup = 'QUEUE' | 'IN_PROGRESS' | 'RESOLVED' | 'OPEN';
export type SupervisorSlaFilter =
  | SlaHealthStatus
  | 'ATTENTION'
  | 'COMPLETED_BREACHED'
  | 'UNKNOWN';
export type RemoteSessionStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';
export type DeviceVerificationStatus = 'PENDING' | 'VERIFIED' | 'REVOKED';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  roles: RoleCode[];
}

export interface Category {
  id: string;
  name: string;
  active: boolean;
}

export interface HardwareSnapshotRecord {
  hostname?: string | null;
  osName: string | null;
  osVersion: string | null;
  cpuModel: string | null;
  logicalCpus: number | null;
  ramBytes: string | null;
  capacityBytes: string | null;
  freeBytes: string | null;
  manufacturer: string | null;
  model: string | null;
  receivedAt: string;
}

export interface TicketRecord {
  id: string;
  code: string;
  type: 'INCIDENT' | 'SERVICE_REQUEST';
  title: string;
  description: string;
  assetId?: string | null;
  asset?: {
    id: string;
    assetTag: string;
    name: string;
    category: { id: string; name: string; code?: string };
    location: string | null;
    status: AssetStatus;
    manufacturer?: string | null;
    model?: string | null;
    condition?: AssetCondition;
    hardware?: HardwareSnapshotRecord | null;
  } | null;
  impact: ImpactLevel;
  urgency: UrgencyLevel;
  priority: TicketPriority;
  status: TicketStatus;
  category: { id: string; name: string };
  requester: { id: string; fullName: string; email?: string };
  assignee: { id: string; fullName: string } | null;
  createdAt: string;
  updatedAt: string;
  resolutionNote: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  sla?: TicketSlaSnapshot | null;
  remoteSupportRequested?: boolean;
  preferredDeviceId?: string | null;
  version: number;
}

export interface TicketActivity {
  id: string;
  type: 'STATUS' | 'COMMENT';
  visibility?: 'PUBLIC' | 'INTERNAL';
  content: string | null;
  fromStatus: TicketStatus | null;
  toStatus: TicketStatus | null;
  createdAt: string;
  actor: { id: string; fullName: string } | null;
}

export interface AdminUserRecord {
  id: string;
  email: string;
  fullName: string;
  active: boolean;
  roles: RoleCode[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminCategoryRecord {
  id: string;
  name: string;
  active: boolean;
  ticketCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminSlaPolicyRecord {
  id: string;
  priority: TicketPriority;
  responseMinutes: number;
  resolutionMinutes: number;
  revision: number;
  active: boolean;
  updatedAt: string;
}

export interface TicketSlaSnapshot {
  ticketId: string;
  priority: TicketPriority;
  status: TicketStatus;
  createdAt: string;
  deadlineBasis: 'AT_TICKET_CREATION';
  policyPriority: TicketPriority | null;
  policyRevision: number;
  responseTargetMinutes: number;
  resolutionTargetMinutes: number;
  responseDueAt: string;
  resolutionDueAt: string;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  responseStatus: SlaHealthStatus;
  resolutionStatus: SlaHealthStatus;
  overallStatus: SlaHealthStatus;
}

export interface SupervisorTechnicianSummary {
  id: string;
  fullName: string;
  email: string;
  activeAssignedCount: number;
  assignedCount: number;
  inProgressCount: number;
  waitingRequesterCount: number;
  resolvedCount: number;
  closedCount: number;
}

export interface SupervisorDashboardSummary {
  totalTickets: number;
  unassignedCount: number;
  triageQueueCount: number;
  inProgressCount: number;
  resolvedCount: number;
  byStatus: Record<TicketStatus, number>;
  byPriority: Record<TicketPriority, number>;
  sla: {
    onTrack: number;
    atRisk: number;
    breached: number;
    met: number;
    completedBreached: number;
    excluded: number;
    unknown: number;
    activeUnknown: number;
  };
  workloadByTechnician: SupervisorTechnicianSummary[];
}

export interface TechnicianTicketSummary {
  total: number;
  inProgress: number;
  waitingRequester: number;
  resolved: number;
  highPriority: number;
  requesterReplies: number;
  slaAtRisk: number;
  slaBreached: number;
  slaUnknown: number;
}

export interface RemoteSupportConfig {
  approvalTtlMinutes: number;
  enabled: boolean;
  screenView: 'BROWSER';
  osControl: 'AGENT_REQUIRED';
  agentStatus: 'INTEGRATED';
}

export interface UserDeviceRecord {
  id: string;
  ownerId: string;
  label: string;
  osName: string | null;
  verificationStatus: DeviceVerificationStatus;
  active: boolean;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RemoteSupportSessionRecord {
  id: string;
  ticketId: string;
  ticketCode: string;
  ticketTitle: string;
  deviceId: string;
  deviceLabel: string;
  deviceOsName: string | null;
  requester: { id: string; fullName: string; email?: string };
  technician: { id: string; fullName: string; email?: string };
  status: RemoteSessionStatus;
  requestNote: string | null;
  rejectionReason: string | null;
  cancelReason: string | null;
  resultSummary: string | null;
  requestedAt: string;
  approvedAt: string | null;
  approvalExpiresAt: string | null;
  rejectedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

export interface TicketRemoteSupportContext {
  ticketId: string;
  ticketCode: string;
  ticketStatus: TicketStatus;
  remoteSupportRequested: boolean;
  preferredDeviceId: string | null;
  preferredDevice: UserDeviceRecord | null;
  requesterDevices: UserDeviceRecord[];
  sessions: RemoteSupportSessionRecord[];
  remoteConfig: RemoteSupportConfig;
  consentBoundaryNotice?: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  ticketId: string | null;
  eventKey: string;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
  ticket?: { id: string; code: string; title: string } | null;
}

export interface AdminDeviceRecord {
  id: string;
  label: string;
  osName: string | null;
  verificationStatus: DeviceVerificationStatus;
  active: boolean;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
  owner: {
    id: string;
    fullName: string;
    email: string;
  };
  sessionCount: number;
}

export interface AdminAuditLogRecord {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  beforeJson: string | null;
  afterJson: string | null;
  createdAt: string;
  actor: { id: string; fullName: string; email: string } | null;
  ticket: { id: string; code: string; title: string } | null;
}

export type RemoteInputKind =
  | 'LASER'
  | 'MOVE'
  | 'CLICK'
  | 'SCROLL'
  | 'KEY_DOWN'
  | 'KEY_UP'
  | 'TYPE_TEXT';

export type RemoteInputKey =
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

export interface RemoteInputEventRecord {
  id: string;
  kind: RemoteInputKind;
  xRatio?: number;
  yRatio?: number;
  button?: 'LEFT' | 'RIGHT' | 'MIDDLE';
  scrollX?: number;
  scrollY?: number;
  key?: RemoteInputKey;
  textLength?: number;
  actorName: string;
  executedOnOs: boolean;
  createdAt: number;
}

export interface RemoteInputCommandRecord
  extends Omit<RemoteInputEventRecord, 'executedOnOs'> {
  text?: string;
}

export interface WebRtcIceCandidateRecord {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
}

export interface WebRtcSignalSnapshotRecord {
  offerGeneration: number;
  sdpOffer: { type: 'offer'; sdp: string } | null;
  sdpAnswer: { type: 'answer'; sdp: string } | null;
  requesterIceCandidates: WebRtcIceCandidateRecord[];
  technicianIceCandidates: WebRtcIceCandidateRecord[];
  p2pConnected: boolean;
  renegotiateRequested: boolean;
}

export interface LiveSessionStateRecord {
  sessionId: string;
  streaming: boolean;
  remoteControlEnabled: boolean;
  frameDataUrl: string | null;
  frameWidth: number;
  frameHeight: number;
  frameUpdatedAt: number | null;
  laserPointer: {
    xRatio: number;
    yRatio: number;
    kind: RemoteInputKind;
    actorName: string;
    updatedAt: number;
  } | null;
  webrtc: WebRtcSignalSnapshotRecord;
  recentInputs: RemoteInputEventRecord[];
  pendingInputs: RemoteInputCommandRecord[];
}

export type AssetStatus =
  | 'AVAILABLE'
  | 'ASSIGNED'
  | 'UNDER_MAINTENANCE'
  | 'RETIRED'
  | 'DISPOSED'
  | 'LOST';

export type AssetCondition = 'NEW' | 'GOOD' | 'FAIR' | 'POOR' | 'DAMAGED';
export type MaintenanceStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type AssetMaintenanceType = 'REPAIR' | 'MAINTENANCE' | 'UPGRADE' | 'INSPECTION';

export interface AssetCategoryRecord {
  id: string;
  name: string;
  description?: string | null;
  code?: string;
  active: boolean;
  assetCount: number;
}

export interface AssetRecord {
  hasActiveMaintenance?: boolean;
  id: string;
  sharedReportable: boolean;
  code: string;
  name: string;
  categoryId: string;
  category: { id: string; name: string; code: string };
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  condition: AssetCondition | null;
  location: string | null;
  purchaseDate: string | null;
  warrantyExpiration: string | null;
  status: AssetStatus;
  description: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  currentAssignment?: {
    id: string;
    assignedUserId: string;
    assignedUser: { id: string; fullName: string; email: string };
    assignedDate: string;
  } | null;
  assignmentCount?: number;
  maintenanceCount?: number;
  ticketCount?: number;
  recentIncidentCount?: number;
  warrantyAttention?: 'expiring' | 'expired' | null;
}

export interface AssetRecordReference {
  id: string;
  code: string;
  name: string;
  category?: { name: string };
}

export interface AssetTicketRecord {
  id: string;
  code: string;
  title: string;
  status: TicketStatus;
  createdAt: string;
}

export interface AssetListResult {
  items: AssetRecord[];
  total: number;
  page: number;
  limit: number;
}

export interface AssetTicketSearchRecord {
  id: string;
  code: string;
  name: string;
  category: { id: string; name: string; code: string };
  location: string | null;
  status: AssetStatus;
}

export interface AssetAssignmentRecord {
  id: string;
  assetId: string;
  assignedUser: { id: string; fullName: string; email: string };
  assignedBy: { id: string; fullName: string } | null;
  assignedDate: string;
  returnDate: string | null;
  status: 'ACTIVE' | 'RETURNED';
  notes: string | null;
  returnNotes: string | null;
  conditionAtAssignment: AssetCondition | null;
  conditionAtReturn: AssetCondition | null;
  returnedBy?: { id: string; fullName: string } | null;
  asset?: AssetRecordReference;
}

export interface AssetMaintenanceRecord {
  id: string;
  assetId: string;
  type: AssetMaintenanceType;
  title: string;
  description: string | null;
  diagnosis: string | null;
  resolution: string | null;
  notes: string | null;
  provider: string | null;
  cost: number | null;
  scheduledAt: string | null;
  startDate: string;
  completionDate: string | null;
  status: MaintenanceStatus;
  createdBy: { id: string; fullName: string } | null;
  asset?: AssetRecordReference;
}

export interface AssetHistoryRecord {
  id: string;
  assetId: string;
  type: string;
  description: string;
  details: unknown;
  notes: string | null;
  actor: { id: string; fullName: string } | null;
  createdAt: string;
  asset?: AssetRecordReference;
}

export interface AssetDashboardSummary {
  total: number;
  byStatus: Record<string, number>;
  activeAssignments: number;
  activeMaintenance: number;
  activeCategories: number;
  categoryCounts: Array<{ id: string; name: string; count: number }>;
  attention: {
    poorCondition: number;
    damagedCondition: number;
    lostAssets: number;
    overdueMaintenance: number;
  };
  warranty: {
    expired: number;
    expiringWithin30Days: number;
    items: Array<{
      id: string;
      assetTag: string;
      name: string;
      warrantyExpires: string;
      category: { id: string; name: string };
    }>;
  };
}

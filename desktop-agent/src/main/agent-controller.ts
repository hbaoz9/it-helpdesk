import type { Session } from 'electron';
import { AgentApiClient, AgentApiError, isTerminalSessionError } from './agent-api.js';
import { InventoryOperationError } from '../shared/inventory-errors.js';
import { RemoteInputExecutor } from './remote-input-executor.js';
import { InventoryPreviewSession } from './inventory-preview.js';
import type {
  AgentDevice,
  AgentRemoteSession,
  AgentSnapshot,
  AgentUser,
  DisplayTarget,
  LiveSessionState,
  WebRtcSignal,
  WebRtcSignalPayload,
} from '../shared/contracts.js';

const SESSION_REFRESH_MS = 1_800;
const DEVICE_REFRESH_MS = 30_000;
const LIVE_POLL_MS = 300;
const CONTROL_POLL_MS = 120;
const BACKEND_TIMEOUT_MS = 3_000;

export class AgentController {
  private readonly inventory = new InventoryPreviewSession();
  private api: AgentApiClient | null = null;
  private user: AgentUser | null = null;
  private devices: AgentDevice[] = [];
  private selectedDeviceId: string | null = null;
  private pendingSessions: AgentRemoteSession[] = [];
  private activeSession: AgentRemoteSession | null = null;
  private liveOperations = new AbortController();
  private screenSettingsOperation: AbortSignal | null = null;
  private sessionRefreshRevision = 0;
  private controlRevision = 0;
  private liveState: LiveSessionState | null = null;
  private localScreenSharing = false;
  private localRemoteControl = false;
  private capturePrepared = false;
  private capturePreparedAt = 0;
  private displayTarget: DisplayTarget | null = null;
  private error: string | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollInFlight = false;
  private lastSessionRefreshAt = 0;
  private lastDeviceRefreshAt = 0;
  private lastLiveSuccessAt = 0;
  private remoteControlGrantInFlight = false;
  private endingSession = false;

  constructor(
    private readonly cookieSession: Session,
    private readonly inputExecutor: RemoteInputExecutor,
    private readonly publish: (state: AgentSnapshot) => void,
    private readonly requestRendererStop: (reason: string) => void,
  ) {}

  getSnapshot(): AgentSnapshot {
    const {
      pendingInputs: _pendingInputs,
      ...visibleLiveState
    } = this.liveState ?? {
      sessionId: '',
      streaming: false,
      remoteControlEnabled: false,
      frameDataUrl: null,
      frameWidth: 1280,
      frameHeight: 720,
      frameUpdatedAt: null,
      webrtc: {
        offerGeneration: 0,
        sdpOffer: null,
        sdpAnswer: null,
        requesterIceCandidates: [],
        technicianIceCandidates: [],
        p2pConnected: false,
        renegotiateRequested: false,
      },
      pendingInputs: [],
    };

    return {
      apiBaseUrl: this.api?.baseUrl ?? '',
      user: this.user,
      devices: this.devices,
      selectedDeviceId: this.selectedDeviceId,
      pendingSessions: this.pendingSessions,
      activeSession: this.activeSession,
      live: this.liveState ? visibleLiveState : null,
      localScreenSharing: this.localScreenSharing,
      localRemoteControl: this.localRemoteControl,
      error: this.error,
    };
  }

  async login(input: {
    apiBaseUrl: string;
    email: string;
    password: string;
  }): Promise<AgentSnapshot> {
    await this.resetLocalState();
    const api = new AgentApiClient(input.apiBaseUrl, this.cookieSession);
    const user = await api.login(input.email, input.password);
    if (!user.roles.includes('REQUESTER')) {
      await api.logout();
      throw new Error(
        'SmartDesk Remote Agent chỉ nhận tài khoản Requester.',
      );
    }

    let devices: AgentDevice[];
    try {
      devices = await api.listDevices();
    } catch (error) {
      try {
        await api.logout();
      } catch (logoutError) {
        throw new AggregateError(
          [error, logoutError],
          'Không thể tải thiết bị và cũng không thể kết thúc phiên đăng nhập.',
        );
      }
      throw error;
    }

    this.api = api;
    this.user = user;
    this.devices = devices;
    this.selectDefaultVerifiedDevice();
    this.error = null;
    this.lastSessionRefreshAt = 0;
    this.lastDeviceRefreshAt = Date.now();
    this.publishState();
    this.schedulePoll(0);
    return this.getSnapshot();
  }

  async logout(): Promise<void> {
    this.inventory.discard();
    const api = this.api;
    let cleanupError: unknown;
    if (this.activeSession && (this.localScreenSharing || this.capturePrepared)) {
      try {
        await this.stopScreenShare();
      } catch (error) {
        try {
          await this.lockLocally('Đã khóa Agent trước khi đăng xuất.');
        } catch (lockError) {
          cleanupError = new AggregateError(
            [error, lockError],
            'Không thể xác nhận đã nhả hết phím khi đăng xuất.',
          );
        }
      }
    } else {
      try {
        await this.lockRemoteControl();
      } catch (error) {
        cleanupError = error;
      }
    }

    if (api && this.activeSession) {
      try {
        await api.cancelSession(
          this.activeSession.id,
          'Requester logged out of SmartDesk Remote Agent',
        );
      } catch (error) {
        if (!isTerminalSessionError(error)) {
          cleanupError = cleanupError
            ? new AggregateError(
              [cleanupError, error],
              'Không thể kết thúc phiên trước khi đăng xuất.',
            )
            : error;
        }
      }
    }

    this.clearPollTimer();
    this.api = null;
    this.user = null;
    this.devices = [];
    this.selectedDeviceId = null;
    this.pendingSessions = [];
    this.activeSession = null;
    this.liveState = null;
    this.localScreenSharing = false;
    this.capturePrepared = false;
    this.capturePreparedAt = 0;
    this.displayTarget = null;
    this.error = null;
    this.publishState();
    if (api) {
      try {
        await api.logout();
      } catch (error) {
        if (cleanupError) {
          throw new AggregateError(
            [cleanupError, error],
            'Không thể hoàn tất đăng xuất an toàn.',
          );
        }
        throw error;
      }
    }
    if (cleanupError) throw cleanupError;
  }

  async shutdown(): Promise<void> {
    if (this.api && this.activeSession && (this.localScreenSharing || this.capturePrepared)) {
      try {
        await this.stopScreenShare();
      } catch (error) {
        if (!isTerminalSessionError(error)) this.error = this.errorMessage(error);
      }
    } else {
      try {
        await this.lockRemoteControl();
      } catch (error) {
        this.error = this.errorMessage(error);
      }
    }

    const api = this.api;
    const session = this.activeSession;
    if (api && session) {
      try {
        await api.cancelSession(
          session.id,
          'Requester closed SmartDesk Remote Agent',
        );
      } catch (error) {
        this.error = this.errorMessage(error);
      }
    }
    this.clearPollTimer();
    this.api = null;
    this.activeSession = null;
    this.liveState = null;
    if (api) {
      try {
        await api.logout();
      } catch (error) {
        this.error = this.errorMessage(error);
      }
    }
  }

  async refresh(): Promise<AgentSnapshot> {
    await this.refreshDevicesAndSessions();
    this.publishState();
    return this.getSnapshot();
  }

  async selectDevice(deviceId: string): Promise<AgentSnapshot> {
    if (this.activeSession) {
      throw new Error('Không thể đổi thiết bị khi đang có phiên hỗ trợ.');
    }
    const device = this.devices.find((item) => item.id === deviceId);
    if (!device || !device.active || device.verificationStatus !== 'VERIFIED') {
      throw new Error('Chỉ chọn được thiết bị đang hoạt động và đã xác minh.');
    }
    if (this.selectedDeviceId !== device.id) this.inventory.discard();
    this.selectedDeviceId = device.id;
    this.pendingSessions = [];
    this.publishState();
    await this.refreshSessions();
    return this.getSnapshot();
  }

  prepareInventory(deviceId: string, includeHostname: boolean) {
    return this.inventory.prepare(this.requireInventoryApi(deviceId), deviceId, includeHostname);
  }

  submitInventory(deviceId: string, previewId: string, includeHostname: boolean) {
    return this.inventory.submit(this.requireInventoryApi(deviceId), deviceId, previewId, includeHostname);
  }

  discardInventory() {
    this.inventory.discard();
  }

  private requireInventoryApi(deviceId: string): AgentApiClient {
    if (!this.api || !this.user) throw new InventoryOperationError('SESSION_EXPIRED');
    try {
      this.assertSelectedVerifiedDevice(deviceId);
    } catch {
      const device = this.devices.find((item) => item.id === deviceId);
      const unverified = device && device.verificationStatus !== 'VERIFIED';
      throw new InventoryOperationError(unverified ? 'DEVICE_UNVERIFIED' : 'DEVICE_UNAVAILABLE');
    }
    return this.api;
  }

  async approveSession(sessionId: string): Promise<AgentSnapshot> {
    const session = this.pendingSessions.find(
      (item) => item.id === sessionId,
    );
    if (!session || session.deviceId !== this.selectedDeviceId) {
      throw new Error('Yêu cầu này không thuộc thiết bị đang chọn.');
    }
    await this.requireApi().approveSession(session.id);
    await this.refreshSessions();
    this.error = null;
    this.publishState();
    return this.getSnapshot();
  }

  async rejectSession(sessionId: string): Promise<AgentSnapshot> {
    const session = this.pendingSessions.find(
      (item) => item.id === sessionId,
    );
    if (!session || session.deviceId !== this.selectedDeviceId) {
      throw new Error('Yêu cầu này không thuộc thiết bị đang chọn.');
    }
    await this.requireApi().rejectSession(
      session.id,
      'Requester declined in SmartDesk Remote Agent',
    );
    await this.refreshSessions();
    this.error = null;
    this.publishState();
    return this.getSnapshot();
  }

  async prepareScreenShare(
    sourceId: string,
    displayTarget: DisplayTarget,
  ): Promise<void> {
    const session = this.requireActiveSession('IN_PROGRESS');
    this.assertSelectedVerifiedDevice(session.deviceId);
    if (!sourceId || displayTarget.width < 1 || displayTarget.height < 1) {
      throw new Error('Chọn một màn hình hợp lệ trước khi chia sẻ.');
    }
    if (this.screenSettingsOperation || this.localScreenSharing) {
      throw new Error('Đang cập nhật chia sẻ màn hình. Vui lòng chờ.');
    }

    this.invalidateLiveOperations();
    const operation = this.liveOperations.signal;
    this.screenSettingsOperation = operation;
    this.capturePrepared = true;
    this.capturePreparedAt = Date.now();
    this.displayTarget = displayTarget;
    try {
      const live = await this.requireApi().updateLiveSettings(session.id, {
        streaming: true,
      }, operation);
      operation.throwIfAborted();
      if (!live.streaming) throw new Error('Chia sẻ màn hình đã được dừng.');
      this.liveState = live;
      this.lastLiveSuccessAt = Date.now();
      this.error = null;
      this.publishState();
    } catch (error) {
      if (operation.aborted) throw error;
      this.capturePrepared = false;
      this.capturePreparedAt = 0;
      this.displayTarget = null;
      await this.handleTerminalSessionError(error, session.id);
      throw error;
    } finally {
      if (this.screenSettingsOperation === operation) this.screenSettingsOperation = null;
    }
  }

  canCaptureScreen(): boolean {
    return !this.endingSession && this.activeSession?.status === 'IN_PROGRESS' &&
      this.capturePrepared && Date.now() - this.capturePreparedAt <= 15_000 &&
      this.liveState?.streaming === true;
  }

  async confirmScreenShare(): Promise<AgentSnapshot> {
    if (!this.canCaptureScreen()) {
      throw new Error('Chia sẻ màn hình chưa được chuẩn bị.');
    }
    this.localScreenSharing = true;
    this.error = null;
    this.capturePrepared = false;
    this.capturePreparedAt = 0;
    this.publishState();
    return this.getSnapshot();
  }

  async stopScreenShare(): Promise<void> {
    const session = this.activeSession;
    this.invalidateLiveOperations();
    const operation = this.liveOperations.signal;
    this.screenSettingsOperation = operation;
    this.capturePrepared = false;
    this.capturePreparedAt = 0;
    this.displayTarget = null;
    this.localScreenSharing = false;
    this.requestRendererStop('Người yêu cầu đã dừng chia sẻ màn hình.');

    let releaseError: unknown;
    try {
      await this.lockRemoteControl();
    } catch (error) {
      releaseError = error;
    }
    this.publishState();

    try {
      if (session && this.api) {
        const live = await this.api.updateLiveSettings(session.id, {
          streaming: false,
        }, operation);
        if (operation.aborted) return;
        this.liveState = live;
        this.error = null;
      }
    } catch (error) {
      if (operation.aborted || (session && await this.handleTerminalSessionError(error, session.id))) return;
      this.error = this.errorMessage(error);
      this.publishState();
      throw error;
    } finally {
      if (this.screenSettingsOperation === operation) this.screenSettingsOperation = null;
    }

    this.publishState();
    if (releaseError) throw releaseError;
  }

  async setRemoteControl(enabled: boolean): Promise<AgentSnapshot> {
    const session = this.requireActiveSession('IN_PROGRESS');
    const operation = this.liveOperations.signal;
    const revision = ++this.controlRevision;
    if (!this.localScreenSharing || !this.liveState?.streaming) {
      throw new Error(
        'Chia sẻ màn hình trước khi bật quyền điều khiển chuột/bàn phím.',
      );
    }

    if (!enabled) {
      this.remoteControlGrantInFlight = false;
      let releaseError: unknown;
      try {
        await this.lockRemoteControl();
      } catch (error) {
        releaseError = error;
      }
      this.publishState();
      try {
        if (operation.aborted || revision !== this.controlRevision) return this.getSnapshot();
        const live = await this.requireApi().updateLiveSettings(session.id, {
          remoteControlEnabled: false,
        }, operation);
        if (operation.aborted || revision !== this.controlRevision) return this.getSnapshot();
        this.liveState = live;
      } catch (error) {
        if (operation.aborted || revision !== this.controlRevision ||
            await this.handleTerminalSessionError(error, session.id)) return this.getSnapshot();
        this.error = this.errorMessage(error);
        this.publishState();
        throw error;
      }
      this.error = releaseError ? this.errorMessage(releaseError) : null;
      this.publishState();
      if (releaseError) throw releaseError;
      return this.getSnapshot();
    }

    this.assertSelectedVerifiedDevice(session.deviceId);
    this.remoteControlGrantInFlight = true;
    try {
      const live = await this.requireApi().updateLiveSettings(session.id, {
        remoteControlEnabled: true,
      }, operation);
      if (operation.aborted || revision !== this.controlRevision) return this.getSnapshot();
      this.liveState = live;
      if (!live.streaming || !live.remoteControlEnabled) return this.getSnapshot();
      this.inputExecutor.enable();
      this.localRemoteControl = true;
      this.error = null;
      this.publishState();
      return this.getSnapshot();
    } catch (error) {
      if (operation.aborted || revision !== this.controlRevision ||
          await this.handleTerminalSessionError(error, session.id)) return this.getSnapshot();
      await this.lockRemoteControl();
      this.error = this.errorMessage(error);
      this.publishState();
      throw error;
    } finally {
      if (revision === this.controlRevision) this.remoteControlGrantInFlight = false;
    }
  }

  async cancelSession(): Promise<void> {
    const session = this.activeSession;
    if (!session || this.endingSession) return;
    const api = this.requireApi();
    this.endingSession = true;
    this.sessionRefreshRevision += 1;
    try {
      let stopError: unknown;
      try {
        if (this.localScreenSharing || this.capturePrepared || this.localRemoteControl) {
          await this.stopScreenShare();
        }
      } catch (error) {
        stopError = error;
      }
      if (this.activeSession?.id === session.id) {
        try {
          await api.cancelSession(session.id, 'Requester ended the session in SmartDesk Remote Agent');
        } catch (error) {
          if (!isTerminalSessionError(error)) throw error;
        }
        await this.finishSession(session.id, 'Phiên hỗ trợ đã kết thúc.');
      }
      if (stopError) throw stopError;
    } finally {
      this.endingSession = false;
    }
  }

  async exchangeSignal(
    sessionId: string,
    payload: WebRtcSignalPayload,
  ): Promise<WebRtcSignal> {
    const session = this.requireActiveSession('IN_PROGRESS');
    if (session.id !== sessionId || !this.localScreenSharing) {
      throw new Error('Không có quyền gửi tín hiệu cho phiên này.');
    }
    try {
      return await this.requireApi().exchangeSignal(sessionId, payload, this.liveOperations.signal);
    } catch (error) {
      await this.handleTerminalSessionError(error, sessionId);
      throw error;
    }
  }

  async pushFrame(
    sessionId: string,
    payload: { frameDataUrl: string; width: number; height: number },
  ): Promise<void> {
    const session = this.requireActiveSession('IN_PROGRESS');
    if (session.id !== sessionId || !this.localScreenSharing) {
      throw new Error('Không có quyền gửi hình ảnh cho phiên này.');
    }
    try {
      await this.requireApi().pushFrame(sessionId, payload, this.liveOperations.signal);
    } catch (error) {
      await this.handleTerminalSessionError(error, sessionId);
      throw error;
    }
  }

  private async poll(): Promise<void> {
    if (!this.api || this.pollInFlight) return;
    this.pollInFlight = true;
    const api = this.api;
    try {
      if (Date.now() - this.lastSessionRefreshAt >= SESSION_REFRESH_MS) {
        await this.refreshSessions();
      }
      if (Date.now() - this.lastDeviceRefreshAt >= DEVICE_REFRESH_MS) {
        if (this.api !== api) return;
        await this.refreshDevices();
      }
      if (this.api !== api) return;
      if (!this.endingSession && !this.screenSettingsOperation && this.activeSession?.status === 'IN_PROGRESS') {
        await this.refreshLiveState(this.activeSession);
      }
      this.publishState();
    } catch (error) {
      if (this.api !== api) return;
      this.error = this.errorMessage(error);
      const expired =
        error instanceof AgentApiError &&
        [401, 403, 404, 409].includes(error.status);
      const timedOut =
        (this.localScreenSharing || this.localRemoteControl) &&
        Date.now() - this.lastLiveSuccessAt >= BACKEND_TIMEOUT_MS;
      if (
        this.activeSession &&
        (expired || timedOut)
      ) {
        await this.stopAfterBackendLoss(
          'Backend không còn xác nhận được phiên hỗ trợ.',
        );
      }
      this.publishState();
    } finally {
      this.pollInFlight = false;
      if (this.api) {
        this.schedulePoll(
          this.localRemoteControl
            ? CONTROL_POLL_MS
            : this.localScreenSharing
              ? LIVE_POLL_MS
              : SESSION_REFRESH_MS,
        );
      }
    }
  }

  private async refreshDevicesAndSessions(): Promise<void> {
    await Promise.all([this.refreshDevices(), this.refreshSessions()]);
  }

  private async refreshDevices(): Promise<void> {
    const api = this.requireApi();
    const devices = await api.listDevices();
    if (this.api !== api) return;
    this.devices = devices;
    this.lastDeviceRefreshAt = Date.now();
    if (
      this.selectedDeviceId &&
      !this.devices.some(
        (device) =>
          device.id === this.selectedDeviceId &&
          device.active &&
          device.verificationStatus === 'VERIFIED',
      )
    ) {
      this.inventory.discard();
      this.selectedDeviceId = null;
    }
    if (!this.selectedDeviceId) this.selectDefaultVerifiedDevice();
  }

  private async refreshSessions(): Promise<void> {
    const api = this.requireApi();
    const revision = ++this.sessionRefreshRevision;
    const [requested, approved, inProgress] = await Promise.all([
      api.listSessions('REQUESTED'),
      api.listSessions('APPROVED'),
      api.listSessions('IN_PROGRESS'),
    ]);
    if (this.api !== api || revision !== this.sessionRefreshRevision || this.endingSession) return;
    const deviceId = this.selectedDeviceId;
    const nextPending = requested;
    const nextActive =
      deviceId === null
        ? null
        : inProgress.find((session) => session.deviceId === deviceId) ??
          approved.find((session) => session.deviceId === deviceId) ??
          null;
    const previous = this.activeSession;
    if (
      previous &&
      (!nextActive || previous.id !== nextActive.id)
    ) {
      await this.finishSession(previous.id, 'Phiên hỗ trợ đã kết thúc.');
      if (this.api !== api || this.sessionRefreshRevision !== revision + 1) return;
    }
    this.pendingSessions = nextPending;
    this.activeSession = nextActive;
    this.lastSessionRefreshAt = Date.now();
    if (!nextActive) this.liveState = null;
    this.publishState();
  }

  private async refreshLiveState(
    session: AgentRemoteSession,
  ): Promise<void> {
    const operation = this.liveOperations.signal;
    const controlRevision = this.controlRevision;
    const grantInFlight = this.remoteControlGrantInFlight;
    let live: LiveSessionState;
    try {
      live = await this.requireApi().getLiveState(session.id, this.localRemoteControl, operation);
    } catch (error) {
      if (operation.aborted || await this.handleTerminalSessionError(error, session.id)) return;
      throw error;
    }
    if (operation.aborted || this.activeSession?.id !== session.id ||
        controlRevision !== this.controlRevision || (grantInFlight && !this.remoteControlGrantInFlight)) return;
    this.lastLiveSuccessAt = Date.now();
    this.error = null;

    if (
      live.streaming &&
      !this.localScreenSharing &&
      (!this.capturePrepared ||
        Date.now() - this.capturePreparedAt > 15_000)
    ) {
      await this.stopAfterBackendLoss(
        'Không có chia sẻ màn hình Agent đang hoạt động.',
        session,
      );
      return;
    }

    if (!live.streaming && this.localScreenSharing) {
      await this.stopAfterBackendLoss(
        'Backend đã dừng chia sẻ màn hình.',
        session,
        false,
      );
      return;
    }

    if (!live.remoteControlEnabled && this.localRemoteControl) {
      await this.lockRemoteControl();
    } else if (
      live.remoteControlEnabled &&
      !this.localRemoteControl &&
      !this.remoteControlGrantInFlight
    ) {
      await this.requireApi().updateLiveSettings(session.id, {
        remoteControlEnabled: false,
      }, operation).catch(async (error: unknown) => {
        if (!operation.aborted && !await this.handleTerminalSessionError(error, session.id)) throw error;
      });
    }

    if (operation.aborted || controlRevision !== this.controlRevision) return;
    this.liveState = { ...live, pendingInputs: [] };
    if (
      live.remoteControlEnabled &&
      this.localRemoteControl &&
      this.localScreenSharing &&
      this.displayTarget
    ) {
      for (const command of live.pendingInputs) {
        if (
          !this.localRemoteControl ||
          !this.localScreenSharing ||
          !this.activeSession ||
          this.activeSession.id !== session.id
        ) {
          break;
        }
        try {
          await this.inputExecutor.execute(command, this.displayTarget);
        } catch (error) {
          if (operation.aborted || controlRevision !== this.controlRevision) return;
          this.error = this.errorMessage(error);
          await this.stopAfterBackendLoss(
            'Lệnh điều khiển không thể thực hiện an toàn.',
            session,
          );
          return;
        }
      }
    }
  }

  private async stopAfterBackendLoss(
    reason: string,
    session = this.activeSession,
    updateBackend = true,
  ): Promise<void> {
    try {
      await this.lockLocally(reason);
    } catch (error) {
      this.error = this.errorMessage(error);
    }
    this.publishState();
    if (updateBackend && session && this.api) {
      try {
        await this.api.updateLiveSettings(session.id, {
          remoteControlEnabled: false,
          streaming: false,
        });
      } catch (error) {
        if (!await this.handleTerminalSessionError(error, session.id)) this.error = this.errorMessage(error);
      }
    }
    if (this.activeSession?.id === session?.id) {
      this.liveState = null;
    }
  }

  private async handleTerminalSessionError(error: unknown, sessionId: string): Promise<boolean> {
    if (!isTerminalSessionError(error)) return false;
    await this.finishSession(sessionId, 'Phiên hỗ trợ đã kết thúc.');
    return true;
  }

  private async finishSession(sessionId: string, reason: string): Promise<void> {
    if (this.activeSession?.id !== sessionId) return;
    this.sessionRefreshRevision += 1;
    this.activeSession = null;
    this.liveState = null;
    this.error = null;
    const locked = this.lockLocally(reason);
    this.publishState();
    try {
      await locked;
    } catch (error) {
      this.error = this.errorMessage(error);
      this.publishState();
    }
  }

  private invalidateLiveOperations(): void {
    this.liveOperations.abort();
    this.liveOperations = new AbortController();
    this.screenSettingsOperation = null;
    this.controlRevision += 1;
    this.remoteControlGrantInFlight = false;
  }

  private async lockLocally(reason: string): Promise<void> {
    this.invalidateLiveOperations();
    this.localScreenSharing = false;
    this.capturePrepared = false;
    this.capturePreparedAt = 0;
    this.displayTarget = null;
    this.localRemoteControl = false;
    this.requestRendererStop(reason);
    await this.inputExecutor.lockAndRelease();
  }

  private async lockRemoteControl(): Promise<void> {
    this.localRemoteControl = false;
    await this.inputExecutor.lockAndRelease();
  }

  private requireActiveSession(
    requiredStatus?: 'IN_PROGRESS',
  ): AgentRemoteSession {
    const session = this.activeSession;
    if (
      !session ||
      (requiredStatus !== undefined && session.status !== requiredStatus)
    ) {
      throw new Error('Chưa có phiên hỗ trợ đang hoạt động.');
    }
    return session;
  }

  private assertSelectedVerifiedDevice(deviceId: string): void {
    const device = this.devices.find((item) => item.id === deviceId);
    if (
      deviceId !== this.selectedDeviceId ||
      !device ||
      !device.active ||
      device.verificationStatus !== 'VERIFIED'
    ) {
      throw new Error(
        'Phiên không khớp thiết bị đang chọn hoặc thiết bị chưa được xác minh.',
      );
    }
  }

  private selectDefaultVerifiedDevice(): void {
    this.selectedDeviceId =
      this.devices.find(
        (device) =>
          device.active && device.verificationStatus === 'VERIFIED',
      )?.id ?? null;
  }

  private requireApi(): AgentApiClient {
    if (!this.api || !this.user) {
      throw new Error('Đăng nhập SmartDesk trước khi tiếp tục.');
    }
    return this.api;
  }

  private async resetLocalState(): Promise<void> {
    this.sessionRefreshRevision += 1;
    this.inventory.discard();
    this.clearPollTimer();
    const hadActiveLive = Boolean(
      this.activeSession || this.localScreenSharing || this.localRemoteControl,
    );
    try {
      if (hadActiveLive) {
        await this.lockLocally('Phiên hỗ trợ trước đã kết thúc khi đổi tài khoản.');
      } else {
        this.localScreenSharing = false;
        this.capturePrepared = false;
        this.capturePreparedAt = 0;
        this.displayTarget = null;
        this.localRemoteControl = false;
        await this.inputExecutor.lockAndRelease();
      }
    } catch (error) {
      this.error = this.errorMessage(error);
    }
    this.api = null;
    this.user = null;
    this.devices = [];
    this.selectedDeviceId = null;
    this.pendingSessions = [];
    this.activeSession = null;
    this.liveState = null;
    this.error = null;
  }

  private schedulePoll(delayMs: number): void {
    this.clearPollTimer();
    this.pollTimer = setTimeout(() => {
      void this.poll();
    }, delayMs);
  }

  private clearPollTimer(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  private publishState(): void {
    this.publish(this.getSnapshot());
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error
      ? error.message
      : 'Đã xảy ra lỗi khi kết nối SmartDesk.';
  }
}

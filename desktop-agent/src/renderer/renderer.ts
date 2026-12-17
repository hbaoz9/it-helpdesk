import { AgentRtcClient } from './rtc-client.js';
import type {
  AgentRemoteSession,
  AgentSnapshot,
  DesktopCaptureSource,
} from '../shared/contracts.js';

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing UI element: ${id}`);
  return element as T;
}

const loginView = requireElement<HTMLElement>('login-view');
const agentView = requireElement<HTMLElement>('agent-view');
const loginForm = requireElement<HTMLFormElement>('login-form');
const loginButton = requireElement<HTMLButtonElement>('login-button');
const loginError = requireElement<HTMLDivElement>('login-error');
const apiUrlInput = requireElement<HTMLInputElement>('api-url');
const emailInput = requireElement<HTMLInputElement>('email');
const passwordInput = requireElement<HTMLInputElement>('password');
const accountName = requireElement<HTMLElement>('account-name');
const accountEmail = requireElement<HTMLElement>('account-email');
const deviceSelect = requireElement<HTMLSelectElement>('device-select');
const deviceStatus = requireElement<HTMLElement>('device-status');
const pendingList = requireElement<HTMLDivElement>('pending-list');
const pendingEmpty = requireElement<HTMLDivElement>('pending-empty');
const pendingCount = requireElement<HTMLElement>('pending-count');
const activePanel = requireElement<HTMLElement>('active-panel');
const activeTitle = requireElement<HTMLElement>('active-title');
const activeDetails = requireElement<HTMLElement>('active-details');
const sessionStatus = requireElement<HTMLElement>('session-status');
const displayPicker = requireElement<HTMLElement>('display-picker');
const displaySelect = requireElement<HTMLSelectElement>('display-select');
const startShareButton = requireElement<HTMLButtonElement>(
  'start-share-button',
);
const shareButton = requireElement<HTMLButtonElement>('share-button');
const shareLabel = requireElement<HTMLElement>('share-label');
const shareDescription = requireElement<HTMLElement>('share-description');
const controlButton = requireElement<HTMLButtonElement>('control-button');
const controlDescription = requireElement<HTMLElement>(
  'control-description',
);
const endSessionButton = requireElement<HTMLButtonElement>(
  'end-session-button',
);
const preview = requireElement<HTMLVideoElement>('local-preview');
const canvas = requireElement<HTMLCanvasElement>('fallback-canvas');
const mediaStatus = requireElement<HTMLElement>('media-status');
const errorMessage = requireElement<HTMLDivElement>('error-message');

let latestState: AgentSnapshot | null = null;
let displaySources: DesktopCaptureSource[] = [];
let currentStream: MediaStream | null = null;
let currentCaptureTimer: ReturnType<typeof setInterval> | null = null;
let activeRtcSessionId: string | null = null;
let captureStarting = false;
let shareAttemptId = 0;
let deviceOptionsSignature = '';
let pendingSignature = '';
let loginInProgress = false;
let fallbackErrorShown = false;

const rtc = new AgentRtcClient(window.smartDeskAgent, (connected) => {
  mediaStatus.textContent = connected
    ? 'WebRTC đang truyền màn hình trực tiếp.'
    : 'Đang kết nối WebRTC; ảnh dự phòng sẽ dùng nếu cần.';
});

function errorText(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Đã xảy ra lỗi khi kết nối SmartDesk.';
}

function showAgentError(message: string): void {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
}

function hideAgentError(): void {
  errorMessage.textContent = '';
  errorMessage.hidden = true;
}

function showLoginError(message: string): void {
  loginError.textContent = message;
  loginError.hidden = false;
}

function setBusy(button: HTMLButtonElement, busy: boolean): void {
  button.disabled = busy;
  button.dataset.busy = busy ? 'true' : 'false';
}

function statusText(status: AgentRemoteSession['status']): string {
  switch (status) {
    case 'REQUESTED':
      return 'Chờ bạn chấp thuận';
    case 'APPROVED':
      return 'Đã chấp thuận · chờ kỹ thuật viên';
    case 'IN_PROGRESS':
      return 'Đang hỗ trợ';
    case 'REJECTED':
      return 'Đã từ chối';
    case 'COMPLETED':
      return 'Đã hoàn tất';
    case 'CANCELLED':
      return 'Đã hủy hoặc hết hạn';
  }
}

function renderDeviceOptions(state: AgentSnapshot): void {
  const signature = JSON.stringify(
    state.devices.map((device) => [
      device.id,
      device.label,
      device.active,
      device.verificationStatus,
    ]),
  );
  if (signature !== deviceOptionsSignature) {
    deviceOptionsSignature = signature;
    deviceSelect.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Chọn thiết bị đã xác minh';
    deviceSelect.append(placeholder);

    for (const device of state.devices) {
      const option = document.createElement('option');
      option.value = device.id;
      option.textContent = `${device.label} · ${device.verificationStatus}${device.active ? '' : ' · Đã tắt'}`;
      option.disabled =
        !device.active || device.verificationStatus !== 'VERIFIED';
      deviceSelect.append(option);
    }
  }

  deviceSelect.value = state.selectedDeviceId ?? '';
  const selected = state.devices.find(
    (device) => device.id === state.selectedDeviceId,
  );
  deviceStatus.textContent =
    selected?.active && selected.verificationStatus === 'VERIFIED'
      ? 'Đã xác minh'
      : 'Chưa có thiết bị đủ điều kiện';
  deviceSelect.disabled = Boolean(state.activeSession);
}

function createRequestCard(session: AgentRemoteSession): HTMLElement {
  const card = document.createElement('article');
  card.className = 'request-card';
  const meta = document.createElement('div');
  meta.className = 'request-meta';
  const title = document.createElement('strong');
  title.textContent = `${session.ticketCode} · ${session.ticketTitle}`;
  const detail = document.createElement('span');
  detail.className = 'small muted';
  detail.textContent = `${session.technician.fullName} muốn hỗ trợ ${session.deviceLabel}`;
  meta.append(title, detail);
  if (session.requestNote) {
    const note = document.createElement('span');
    note.className = 'small muted';
    note.textContent = `Ghi chú: ${session.requestNote}`;
    meta.append(note);
  }

  const actions = document.createElement('div');
  actions.className = 'request-actions';
  const approve = document.createElement('button');
  approve.type = 'button';
  approve.className = 'button button-primary';
  approve.textContent = 'Chấp thuận';
  approve.addEventListener('click', () => {
    void runAction(() => window.smartDeskAgent.approveSession(session.id));
  });
  const reject = document.createElement('button');
  reject.type = 'button';
  reject.className = 'button button-secondary';
  reject.textContent = 'Từ chối';
  reject.addEventListener('click', () => {
    void runAction(() => window.smartDeskAgent.rejectSession(session.id));
  });
  actions.append(approve, reject);
  card.append(meta, actions);
  return card;
}

function renderPendingRequests(state: AgentSnapshot): void {
  pendingCount.textContent = String(state.pendingSessions.length);
  const signature = JSON.stringify(
    state.pendingSessions.map((session) => [
      session.id,
      session.status,
      session.requestNote,
      session.technician.fullName,
    ]),
  );
  if (signature !== pendingSignature) {
    pendingSignature = signature;
    pendingList.replaceChildren(
      ...state.pendingSessions.map(createRequestCard),
    );
  }
  pendingEmpty.hidden = state.pendingSessions.length > 0;
}

function renderActiveSession(state: AgentSnapshot): void {
  const active = state.activeSession;
  activePanel.hidden = !active;
  if (!active) {
    displayPicker.hidden = true;
    return;
  }

  activeTitle.textContent = `${active.ticketCode} · ${active.ticketTitle}`;
  activeDetails.textContent = `${active.technician.fullName} · ${active.deviceLabel}`;
  sessionStatus.textContent = statusText(active.status);
  const inProgress = active.status === 'IN_PROGRESS';
  const serverStreaming = state.live?.streaming === true;

  shareButton.disabled = !inProgress;
  shareButton.textContent =
    state.localScreenSharing || serverStreaming
      ? 'Dừng chia sẻ'
      : 'Chọn màn hình';
  shareButton.className =
    state.localScreenSharing || serverStreaming
    ? 'button button-danger'
    : 'button button-primary';
  shareLabel.textContent = state.localScreenSharing
    ? 'Đang chia sẻ màn hình'
    : serverStreaming
      ? 'Đang có trạng thái chia sẻ trên phiên'
      : 'Chưa chia sẻ màn hình';
  shareDescription.textContent = state.localScreenSharing
    ? 'Chỉ màn hình bạn đã chọn đang được truyền. Bấm Dừng chia sẻ để ngắt ngay.'
    : serverStreaming
      ? 'Một nguồn khác đang giữ trạng thái chia sẻ. Hãy dừng nguồn đó trước khi chọn Agent.'
      : active.status === 'IN_PROGRESS'
        ? 'Bấm Chọn màn hình rồi tự chọn màn hình muốn chia sẻ.'
        : 'Chỉ bắt đầu sau khi kỹ thuật viên bấm Bắt đầu phiên.';
  controlButton.disabled = !inProgress || !state.localScreenSharing;
  controlButton.textContent = state.localRemoteControl
    ? 'Tắt quyền điều khiển'
    : 'Đang tắt';
  controlButton.className = state.localRemoteControl
    ? 'button button-primary'
    : 'button button-danger';
  controlDescription.textContent = state.localRemoteControl
    ? 'Đang cho phép kỹ thuật viên điều khiển chuột/bàn phím. Bấm để thu hồi ngay.'
    : 'Tắt mặc định. Chỉ bật khi bạn chủ động cho phép.';
  displayPicker.hidden =
    !inProgress ||
    state.localScreenSharing ||
    displaySources.length === 0 ||
    captureStarting;
  if (state.live) void rtc.sync(state.live.webrtc).catch((error: unknown) => {
    showAgentError(errorText(error));
  });
}

import { createInventoryPanel } from './inventory-panel';

const renderInventory = createInventoryPanel();

function render(state: AgentSnapshot): void {
  latestState = state;
  renderInventory(state);
  loginView.hidden = Boolean(state.user);
  agentView.hidden = !state.user;
  if (!state.user) return;

  accountName.textContent = state.user.fullName;
  accountEmail.textContent = state.user.email;
  if (apiUrlInput.value !== state.apiBaseUrl) {
    apiUrlInput.value = state.apiBaseUrl;
  }

  renderDeviceOptions(state);
  renderPendingRequests(state);
  renderActiveSession(state);
  if (state.error) showAgentError(state.error);
  else hideAgentError();

  if (!state.localScreenSharing && currentStream && !captureStarting) {
    stopRendererCapture();
  }
  if (!state.activeSession && currentStream) stopRendererCapture();
}

async function runAction<T>(action: () => Promise<T>): Promise<T | undefined> {
  try {
    const result = await action();
    return result;
  } catch (error) {
    if (latestState?.user) showAgentError(errorText(error));
    else showLoginError(errorText(error));
    return undefined;
  }
}

function stopRendererCapture(): void {
  shareAttemptId += 1;
  captureStarting = false;
  if (currentCaptureTimer) {
    clearInterval(currentCaptureTimer);
    currentCaptureTimer = null;
  }
  rtc.stop();
  activeRtcSessionId = null;
  if (currentStream) {
    for (const track of currentStream.getTracks()) {
      track.onended = null;
      track.stop();
    }
    currentStream = null;
  }
  preview.srcObject = null;
  mediaStatus.textContent = 'Chưa chia sẻ màn hình.';
  fallbackErrorShown = false;
}

function sendFallbackFrame(sessionId: string): void {
  if (rtc.isConnected || activeRtcSessionId !== sessionId || !currentStream) {
    return;
  }
  const videoTrack = currentStream.getVideoTracks()[0];
  if (!videoTrack || preview.readyState < 2 || !preview.videoWidth) return;

  const scale = Math.min(1, 1280 / preview.videoWidth);
  const width = Math.max(64, Math.round(preview.videoWidth * scale));
  const height = Math.max(64, Math.round(preview.videoHeight * scale));
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.drawImage(preview, 0, 0, width, height);
  const frameDataUrl = canvas.toDataURL('image/jpeg', 0.62);
  void window.smartDeskAgent
    .pushFrame(sessionId, { frameDataUrl, width, height })
    .catch((error: unknown) => {
      if (!fallbackErrorShown) {
        fallbackErrorShown = true;
        showAgentError(errorText(error));
      }
    });
}

function startFallbackFrames(sessionId: string): void {
  if (currentCaptureTimer) clearInterval(currentCaptureTimer);
  currentCaptureTimer = setInterval(() => sendFallbackFrame(sessionId), 650);
  sendFallbackFrame(sessionId);
}

async function startScreenShare(): Promise<void> {
  const state = latestState;
  const active = state?.activeSession;
  const source = displaySources.find(
    (item) => item.id === displaySelect.value,
  );
  if (!active || active.status !== 'IN_PROGRESS' || !source) {
    throw new Error('Chọn một màn hình hợp lệ trong phiên đang hỗ trợ.');
  }
  const attemptId = ++shareAttemptId;
  captureStarting = true;
  try {
    await window.smartDeskAgent.prepareScreenShare(
      source.id,
      source.width,
      source.height,
    );
  } catch (error) {
    if (shareAttemptId === attemptId) captureStarting = false;
    throw error;
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30, max: 60 } },
      audio: false,
    });
  } catch (error) {
    if (shareAttemptId === attemptId) {
      captureStarting = false;
      await window.smartDeskAgent.stopScreenShare();
    }
    throw error;
  }

  if (shareAttemptId !== attemptId) {
    stream.getTracks().forEach((track) => track.stop());
    return;
  }
  currentStream = stream;
  activeRtcSessionId = active.id;
  preview.srcObject = stream;
  const track = stream.getVideoTracks()[0];
  if (!track) {
    captureStarting = false;
    stopRendererCapture();
    await window.smartDeskAgent.stopScreenShare();
    throw new Error('Không lấy được hình ảnh từ màn hình đã chọn.');
  }
  track.onended = () => {
    void stopScreenShare();
  };

  try {
    await window.smartDeskAgent.confirmScreenShare();
  } catch (error) {
    if (shareAttemptId === attemptId) {
      captureStarting = false;
      stopRendererCapture();
      await window.smartDeskAgent.stopScreenShare();
    }
    throw error;
  }
  if (shareAttemptId !== attemptId) return;
  captureStarting = false;
  try {
    await rtc.start(active.id, stream);
  } catch (error) {
    showAgentError(
      `Không tạo được WebRTC trực tiếp: ${errorText(error)}. Đang thử ảnh dự phòng.`,
    );
  }
  startFallbackFrames(active.id);
}

async function stopScreenShare(): Promise<void> {
  stopRendererCapture();
  await window.smartDeskAgent.stopScreenShare();
}

async function loadDisplaySources(): Promise<void> {
  displaySources = await window.smartDeskAgent.listDisplays();
  displaySelect.replaceChildren();
  for (const source of displaySources) {
    const option = document.createElement('option');
    option.value = source.id;
    option.textContent = `${source.name} · ${source.width} × ${source.height}`;
    displaySelect.append(option);
  }
  if (displaySources.length === 0) {
    throw new Error('Không tìm thấy màn hình để chia sẻ.');
  }
  displayPicker.hidden = false;
  startShareButton.disabled = false;
}

loginForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (loginInProgress) return;
  loginInProgress = true;
  setBusy(loginButton, true);
  loginError.hidden = true;
  void window.smartDeskAgent
    .login({
      apiBaseUrl: apiUrlInput.value,
      email: emailInput.value,
      password: passwordInput.value,
    })
    .then((state) => {
      passwordInput.value = '';
      loginError.hidden = true;
      render(state);
    })
    .catch((error: unknown) => showLoginError(errorText(error)))
    .finally(() => {
      loginInProgress = false;
      setBusy(loginButton, false);
    });
});

requireElement<HTMLButtonElement>('refresh-button').addEventListener(
  'click',
  () => {
    void runAction(() => window.smartDeskAgent.refresh());
  },
);

requireElement<HTMLButtonElement>('logout-button').addEventListener(
  'click',
  () => {
    void runAction(() => window.smartDeskAgent.logout());
  },
);

deviceSelect.addEventListener('change', () => {
  if (!deviceSelect.value) return;
  void runAction(() =>
    window.smartDeskAgent.selectDevice(deviceSelect.value),
  );
});

shareButton.addEventListener('click', () => {
  if (latestState?.localScreenSharing || latestState?.live?.streaming) {
    void runAction(() => stopScreenShare());
    return;
  }
  void runAction(() => loadDisplaySources());
});

startShareButton.addEventListener('click', () => {
  setBusy(startShareButton, true);
  void runAction(() => startScreenShare()).finally(() => {
    setBusy(startShareButton, false);
  });
});

controlButton.addEventListener('click', () => {
  const enabled = latestState?.localRemoteControl === true;
  if (
    !enabled &&
    !window.confirm(
      'Bạn đang cho phép kỹ thuật viên điều khiển chuột và bàn phím trên máy này. Bạn có thể tắt quyền ngay trong Agent. Tiếp tục?',
    )
  ) {
    return;
  }
  setBusy(controlButton, true);
  void runAction(() =>
    window.smartDeskAgent.setRemoteControl(!enabled),
  ).finally(() => {
    setBusy(controlButton, false);
  });
});

endSessionButton.addEventListener('click', () => {
  if (
    !window.confirm(
      'Kết thúc phiên hỗ trợ này? Chia sẻ và điều khiển sẽ bị dừng.',
    )
  ) {
    return;
  }
  setBusy(endSessionButton, true);
  void runAction(() => window.smartDeskAgent.cancelSession()).finally(() => {
    setBusy(endSessionButton, false);
  });
});

window.smartDeskAgent.onState(render);
window.smartDeskAgent.onEmergencyStop((reason) => {
  stopRendererCapture();
  showAgentError(reason);
});
window.addEventListener('agent:rtc-error', (event) => {
  const detail =
    event instanceof CustomEvent && typeof event.detail === 'string'
      ? event.detail
      : 'Lỗi trao đổi tín hiệu WebRTC.';
  showAgentError(detail);
});

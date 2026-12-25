import path from 'node:path';
import {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  screen,
  session,
  type DesktopCapturerSource,
  type IpcMainInvokeEvent,
} from 'electron';
import { AgentController } from './agent-controller.js';
import { inventoryIpcResult } from './inventory-ipc.js';
import { NutJsInputPort } from './nut-input.js';
import { RemoteInputExecutor } from './remote-input-executor.js';
import type {
  AgentSnapshot,
  DisplayTarget,
  WebRtcSignalPayload,
} from '../shared/contracts.js';

const APP_PARTITION = 'agent-private';
const API_BASE_URL =
  process.env.SMARTDESK_API_BASE_URL ?? 'http://localhost:3000/api/v1';

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let mainWindow: BrowserWindow | null = null;
  let controller: AgentController | null = null;
  let selectedCaptureSource: DesktopCapturerSource | null = null;
  let captureAuthorized = false;
  let captureRevision = 0;
  let quitting = false;

  function publish(state: AgentSnapshot): void {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('agent:state', state);
    }
  }

  function requestRendererStop(reason: string): void {
    captureRevision += 1;
    captureAuthorized = false;
    selectedCaptureSource = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('agent:emergency-stop', reason);
    }
  }

  function assertMainWindow(event: IpcMainInvokeEvent): void {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error('Rejected IPC request from an unknown renderer.');
    }
  }

  function requireRecord(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Invalid desktop-agent request.');
    }
    return value as Record<string, unknown>;
  }

  function requireString(value: unknown, field: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`${field} is required.`);
    }
    return value.trim();
  }

  function requireNumber(value: unknown, field: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`${field} must be a number.`);
    }
    return value;
  }

  function requireController(): AgentController {
    if (!controller) throw new Error('Remote Agent is not ready.');
    return controller;
  }

  function toDisplayTarget(source: DesktopCapturerSource): DisplayTarget {
    const display = screen
      .getAllDisplays()
      .find((item) => String(item.id) === source.display_id);
    if (!display) {
      throw new Error(
        'Không xác định được màn hình đã chọn. Hãy chọn lại màn hình.',
      );
    }
    return {
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height,
      scaleFactor: display.scaleFactor,
    };
  }

  function registerIpcHandlers(): void {
    function assertInventoryWindow(event: IpcMainInvokeEvent) {
      assertMainWindow(event);
      if (!event.senderFrame || event.senderFrame !== mainWindow?.webContents.mainFrame) {
        throw new Error('Unknown inventory frame.');
      }
    }
    ipcMain.handle('agent:inventory-prepare', (event, value: unknown) => {
      assertInventoryWindow(event);
      const input = requireRecord(value);
      if (typeof input.includeHostname !== 'boolean') throw new Error('Invalid hostname option.');
      const deviceId = requireString(input.deviceId, 'deviceId');
      const { includeHostname } = input;
      return inventoryIpcResult('prepare', () => requireController().prepareInventory(deviceId, includeHostname));
    });
    ipcMain.handle('agent:inventory-submit', (event, value: unknown) => {
      assertInventoryWindow(event);
      const input = requireRecord(value);
      if (typeof input.includeHostname !== 'boolean') throw new Error('Invalid hostname option.');
      const deviceId = requireString(input.deviceId, 'deviceId');
      const previewId = requireString(input.previewId, 'previewId');
      const { includeHostname } = input;
      return inventoryIpcResult('submit', () => requireController().submitInventory(deviceId, previewId, includeHostname));
    });
    ipcMain.handle('agent:inventory-discard', (event) => {
      assertInventoryWindow(event);
      requireController().discardInventory();
    });
    ipcMain.handle('agent:login', async (event, value: unknown) => {
      assertMainWindow(event);
      const input = requireRecord(value);
      const snapshot = await requireController().login({
        apiBaseUrl: requireString(input.apiBaseUrl, 'apiBaseUrl'),
        email: requireString(input.email, 'email'),
        password: requireString(input.password, 'password'),
      });
      return { ...snapshot, apiBaseUrl: snapshot.apiBaseUrl || API_BASE_URL };
    });

    ipcMain.handle('agent:logout', async (event) => {
      assertMainWindow(event);
      await requireController().logout();
    });

    ipcMain.handle('agent:refresh', async (event) => {
      assertMainWindow(event);
      return requireController().refresh();
    });

    ipcMain.handle('agent:select-device', async (event, deviceId: unknown) => {
      assertMainWindow(event);
      return requireController().selectDevice(
        requireString(deviceId, 'deviceId'),
      );
    });

    ipcMain.handle(
      'agent:approve-session',
      async (event, sessionId: unknown) => {
        assertMainWindow(event);
        return requireController().approveSession(
          requireString(sessionId, 'sessionId'),
        );
      },
    );

    ipcMain.handle(
      'agent:reject-session',
      async (event, sessionId: unknown) => {
        assertMainWindow(event);
        return requireController().rejectSession(
          requireString(sessionId, 'sessionId'),
        );
      },
    );

    ipcMain.handle('agent:list-displays', async (event) => {
      assertMainWindow(event);
      const active = requireController().getSnapshot().activeSession;
      if (!active || active.status !== 'IN_PROGRESS') {
        throw new Error('Chỉ chia sẻ màn hình trong phiên đang hỗ trợ.');
      }
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 0, height: 0 },
      });
      const displays = screen.getAllDisplays();
      return sources.map((source) => {
        const display = displays.find(
          (item) => String(item.id) === source.display_id,
        );
        return {
          id: source.id,
          name: source.name,
          displayId: source.display_id,
          width: display?.size.width ?? 0,
          height: display?.size.height ?? 0,
        };
      });
    });

    ipcMain.handle(
      'agent:prepare-screen-share',
      async (event, value: unknown) => {
        assertMainWindow(event);
        const input = requireRecord(value);
        const sourceId = requireString(input.sourceId, 'sourceId');
        const agent = requireController();
        const sessionId = agent.getSnapshot().activeSession?.id;
        const revision = ++captureRevision;
        const sources = await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: 0, height: 0 },
        });
        const source = sources.find((item) => item.id === sourceId);
        if (!source) throw new Error('Màn hình đã chọn không còn tồn tại.');

        const width = requireNumber(input.width, 'width');
        const height = requireNumber(input.height, 'height');
        const target = toDisplayTarget(source);
        if (!sessionId || agent.getSnapshot().activeSession?.id !== sessionId ||
            revision !== captureRevision) {
          throw new Error('Phiên hỗ trợ đã thay đổi. Hãy chọn lại màn hình.');
        }
        await agent.prepareScreenShare(source.id, target);
        if (revision !== captureRevision || !agent.canCaptureScreen()) {
          throw new Error('Phiên hỗ trợ không còn cho phép chia sẻ màn hình.');
        }
        selectedCaptureSource = source;
        captureAuthorized = true;
        return { width, height };
      },
    );

    ipcMain.handle('agent:confirm-screen-share', async (event) => {
      assertMainWindow(event);
      if (!selectedCaptureSource) {
        throw new Error('Không có màn hình nào được chọn để chia sẻ.');
      }
      return requireController().confirmScreenShare();
    });

    ipcMain.handle('agent:stop-screen-share', async (event) => {
      assertMainWindow(event);
      captureAuthorized = false;
      selectedCaptureSource = null;
      await requireController().stopScreenShare();
    });

    ipcMain.handle(
      'agent:set-remote-control',
      async (event, enabled: unknown) => {
        assertMainWindow(event);
        if (typeof enabled !== 'boolean') {
          throw new Error('enabled must be a boolean.');
        }
        return requireController().setRemoteControl(enabled);
      },
    );

    ipcMain.handle('agent:cancel-session', async (event) => {
      assertMainWindow(event);
      captureAuthorized = false;
      selectedCaptureSource = null;
      await requireController().cancelSession();
    });

    ipcMain.handle(
      'agent:exchange-signal',
      async (event, value: unknown) => {
        assertMainWindow(event);
        const input = requireRecord(value);
        const sessionId = requireString(input.sessionId, 'sessionId');
        const payload = requireRecord(input.payload) as WebRtcSignalPayload;
        return requireController().exchangeSignal(sessionId, payload);
      },
    );

    ipcMain.handle('agent:push-frame', async (event, value: unknown) => {
      assertMainWindow(event);
      const input = requireRecord(value);
      await requireController().pushFrame(
        requireString(input.sessionId, 'sessionId'),
        {
          frameDataUrl: requireString(input.frameDataUrl, 'frameDataUrl'),
          width: requireNumber(input.width, 'width'),
          height: requireNumber(input.height, 'height'),
        },
      );
    });
  }

  function createWindow(): void {
    mainWindow = new BrowserWindow({
      width: 1024,
      height: 760,
      minWidth: 860,
      minHeight: 600,
      autoHideMenuBar: true,
      title: 'SmartDesk Remote Agent',
      backgroundColor: '#f3f6fb',
      webPreferences: {
        preload: path.join(app.getAppPath(), 'dist', 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        partition: APP_PARTITION,
      },
    });

    mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
      if (!targetUrl.startsWith('file://')) event.preventDefault();
    });
    void mainWindow.loadFile(
      path.join(app.getAppPath(), 'dist', 'renderer', 'index.html'),
    );
    mainWindow.setMenuBarVisibility(false);
    mainWindow.on('close', (event) => {
      if (quitting || !controller) return;
      const snap = controller.getSnapshot();
      const hasActive = Boolean(
        snap.activeSession || snap.localScreenSharing || snap.localRemoteControl,
      );
      if (!hasActive) return;
      event.preventDefault();
      mainWindow?.webContents.send('agent:close-requested');
    });
    mainWindow.on('closed', () => {
      controller?.discardInventory();
      mainWindow = null;
    });
  }

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('before-quit', (event) => {
    if (quitting) return;
    if (!controller) {
      quitting = true;
      return;
    }
    event.preventDefault();
    quitting = true;
    void controller
      .shutdown()
      .finally(() => app.quit());
  });

  void app.whenReady().then(() => {
    const agentSession = session.fromPartition(APP_PARTITION);
    agentSession.setDisplayMediaRequestHandler(
      (_request, callback) => {
        if (!captureAuthorized || !selectedCaptureSource || !controller?.canCaptureScreen()) {
          callback(null);
          return;
        }
        captureAuthorized = false;
        callback({ video: selectedCaptureSource });
      },
      { useSystemPicker: false },
    );

    ipcMain.handle('agent:confirm-close', async () => {
      quitting = true;
      if (controller) {
        try {
          const snap = controller.getSnapshot();
          if (snap.activeSession) {
            await controller.cancelSession();
          }
        } catch {
          // Continue to shutdown and logout
        }
        try {
          await controller.shutdown();
        } catch {
          // Proceed to quit after cleanup attempt
        }
      }
      app.quit();
    });
    registerIpcHandlers();
    controller = new AgentController(
      agentSession,
      new RemoteInputExecutor(new NutJsInputPort()),
      publish,
      requestRendererStop,
    );

    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

import { contextBridge, ipcRenderer } from 'electron';
import type {
  AgentBridge,
  AgentSnapshot,
  WebRtcSignalPayload,
} from './shared/contracts.js';

const bridge: AgentBridge = {
  login: (input) => ipcRenderer.invoke('agent:login', input),
  logout: () => ipcRenderer.invoke('agent:logout'),
  refresh: () => ipcRenderer.invoke('agent:refresh'),
  selectDevice: (deviceId) =>
    ipcRenderer.invoke('agent:select-device', deviceId),
  prepareInventory: (deviceId, includeHostname) =>
    ipcRenderer.invoke('agent:inventory-prepare', { deviceId, includeHostname }),
  submitInventory: (deviceId, previewId, includeHostname) =>
    ipcRenderer.invoke('agent:inventory-submit', { deviceId, previewId, includeHostname }),
  discardInventory: () => ipcRenderer.invoke('agent:inventory-discard'),
  approveSession: (sessionId) =>
    ipcRenderer.invoke('agent:approve-session', sessionId),
  rejectSession: (sessionId) =>
    ipcRenderer.invoke('agent:reject-session', sessionId),
  listDisplays: () => ipcRenderer.invoke('agent:list-displays'),
  prepareScreenShare: (sourceId, width, height) =>
    ipcRenderer.invoke('agent:prepare-screen-share', {
      sourceId,
      width,
      height,
    }),
  confirmScreenShare: () =>
    ipcRenderer.invoke('agent:confirm-screen-share'),
  stopScreenShare: () => ipcRenderer.invoke('agent:stop-screen-share'),
  setRemoteControl: (enabled) =>
    ipcRenderer.invoke('agent:set-remote-control', enabled),
  cancelSession: () => ipcRenderer.invoke('agent:cancel-session'),
  exchangeSignal: (sessionId, payload: WebRtcSignalPayload) =>
    ipcRenderer.invoke('agent:exchange-signal', { sessionId, payload }),
  pushFrame: (sessionId, payload) =>
    ipcRenderer.invoke('agent:push-frame', { sessionId, ...payload }),
  onState: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, state: AgentSnapshot) =>
      listener(state);
    ipcRenderer.on('agent:state', handler);
    return () => ipcRenderer.removeListener('agent:state', handler);
  },
  confirmClose: () => ipcRenderer.invoke('agent:confirm-close'),
  onCloseRequested: (listener) => {
    const handler = () => listener();
    ipcRenderer.on('agent:close-requested', handler);
    return () =>
      ipcRenderer.removeListener('agent:close-requested', handler);
  },
  onEmergencyStop: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, reason: string) =>
      listener(reason);
    ipcRenderer.on('agent:emergency-stop', handler);
    return () =>
      ipcRenderer.removeListener('agent:emergency-stop', handler);
  },
};

contextBridge.exposeInMainWorld('smartDeskAgent', bridge);

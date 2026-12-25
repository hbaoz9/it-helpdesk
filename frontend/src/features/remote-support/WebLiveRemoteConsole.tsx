import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent,
  WheelEvent,
} from 'react';
import {
  AimOutlined,
  CompressOutlined,
  DesktopOutlined,
  ExpandOutlined,
  StopOutlined,
  WifiOutlined,
} from '@ant-design/icons';
import { Alert, Button, Input, Popconfirm, Space, Tag, Typography, message } from 'antd';
import {
  exchangeWebRtcSignal,
  getLiveSessionState,
  pushLiveFrame,
  sendRemoteInput,
  updateLiveControlSettings,
} from '../../shared/api/remoteSupport';
import { ApiError } from '../../shared/api/client';
import { videoStats } from './remoteVideoStats';
import { RemoteInputQueue } from './remoteInputQueue';
import type {
  LiveSessionStateRecord,
  RemoteInputKey,
  RemoteInputKind,
} from '../../shared/api/types';
import {
  getRemotePointerPosition,
  remoteKeyFromCode,
} from './remoteConsoleInput';

interface WebLiveRemoteConsoleProps {
  sessionId: string;
  mode: 'requester' | 'technician' | 'supervisor';
  deviceLabel: string;
  onEnd?: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface DataChannelPointerMessage {
  type: 'POINTER';
  kind: RemoteInputKind;
  xRatio: number;
  yRatio: number;
  actorName: string;
}

const metric = (value: number | undefined, unit: string) =>
  value === undefined ? '—' : `${value.toFixed(1)} ${unit}`;

export default function WebLiveRemoteConsole({
  sessionId,
  mode,
  deviceLabel,
  onEnd,
}: WebLiveRemoteConsoleProps) {
  const [live, setLive] = useState<LiveSessionStateRecord | null>(null);
  const [sharingLocalScreen, setSharingLocalScreen] = useState(false);
  const [p2pVideoReady, setP2pVideoReady] = useState(false);
  const [dataChannelReady, setDataChannelReady] = useState(false);
  const [fastPointer, setFastPointer] = useState<{
    xRatio: number;
    yRatio: number;
    kind: RemoteInputKind;
    actorName: string;
  } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [stats, setStats] = useState<NonNullable<ReturnType<typeof videoStats>>['received'] | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [textToType, setTextToType] = useState('');
  const consoleRef = useRef<HTMLDivElement | null>(null);

  // Media & WebRTC refs
  const localCaptureVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteP2pVideoRef = useRef<HTMLVideoElement | null>(null);
  const fallbackImageRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const peerRequestsRef = useRef<AbortController | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const handledOfferGenRef = useRef<number>(0);
  const answerAppliedGenRef = useRef<number>(0);
  const addedRemoteIceCountRef = useRef<number>(0);
  const p2pConnectedRef = useRef<boolean>(false);
  const lastHoverSentRef = useRef<number>(0);
  const captureRevisionRef = useRef(0);
  const captureRequestsRef = useRef<AbortController | null>(null);
  const fallbackUploadRef = useRef<object | null>(null);
  const pollFailuresRef = useRef(0);
  const lastRenegotiateAtRef = useRef<number>(0);
  const heldRemoteKeysRef = useRef(new Set<RemoteInputKey>());
  const inputQueueRef = useRef<RemoteInputQueue | null>(null);

  const [messageApi, contextHolder] = message.useMessage();

  useEffect(() => {
    if (!showDiagnostics || !p2pVideoReady || mode !== 'technician') return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let previous: NonNullable<ReturnType<typeof videoStats>>['counters'] | undefined;
    let lastPeer: RTCPeerConnection | null = null;
    const sample = async () => {
      const pc = pcRef.current;
      try {
        if (pc) {
          const sample = videoStats(await pc.getStats(), lastPeer === pc ? previous : undefined);
          if (!stopped && pcRef.current === pc) {
            lastPeer = pc;
            previous = sample?.counters;
            setStats(sample?.received ?? null);
          }
        }
      } catch {
        if (!stopped) setStats(null);
      } finally {
        if (!stopped) timer = setTimeout(() => void sample(), 1_000);
      }
    };
    void sample();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [showDiagnostics, p2pVideoReady, mode, sessionId]);

  useEffect(() => {
    if (mode !== 'technician' || !live?.remoteControlEnabled) return;
    const queue = new RemoteInputQueue(
      (payload, signal) => sendRemoteInput(sessionId, payload, signal),
      (payload) => {
        if (payload.kind === 'TYPE_TEXT') setTextToType((current) => current || payload.text || '');
        setConnectionError('Không gửi được lệnh điều khiển. Hãy kiểm tra kết nối.');
      },
    );
    inputQueueRef.current = queue;
    const keys = heldRemoteKeysRef.current;
    return () => {
      queue.close();
      inputQueueRef.current = null;
      keys.clear();
    };
  }, [live?.remoteControlEnabled, mode, sessionId]);

  useEffect(() => {
    const syncFullscreen = () =>
      setExpanded(document.fullscreenElement === consoleRef.current);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () =>
      document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  const closePeerConnection = useCallback(() => {
    peerRequestsRef.current?.abort();
    peerRequestsRef.current = null;
    if (dcRef.current) {
      try {
        dcRef.current.close();
      } catch {
        /* ignore */
      }
      dcRef.current = null;
    }
    const pc = pcRef.current;
    pcRef.current = null;
    if (pc) {
      pc.onicecandidate = null;
      pc.oniceconnectionstatechange = null;
      pc.onconnectionstatechange = null;
      pc.ontrack = null;
      pc.ondatachannel = null;
      pc.close();
    }
    if (remoteP2pVideoRef.current) {
      remoteP2pVideoRef.current.srcObject = null;
    }
    p2pConnectedRef.current = false;
    setStats(null);
    setFastPointer(null);
    setP2pVideoReady(false);
    setDataChannelReady(false);
  }, []);

  const stopLocalMedia = useCallback(() => {
    captureRevisionRef.current += 1;
    captureRequestsRef.current?.abort();
    captureRequestsRef.current = null;
    fallbackUploadRef.current = null;
    if (captureTimerRef.current) clearInterval(captureTimerRef.current);
    captureTimerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    streamRef.current = null;
    if (localCaptureVideoRef.current) localCaptureVideoRef.current.srcObject = null;
    closePeerConnection();
    setSharingLocalScreen(false);
  }, [closePeerConnection]);

  const bindDataChannel = useCallback((dc: RTCDataChannel) => {
    dcRef.current = dc;
    dc.onopen = () => {
      if (dcRef.current === dc) {
        setDataChannelReady(true);
      }
    };
    dc.onclose = () => {
      if (dcRef.current === dc) {
        setDataChannelReady(false);
      }
    };
    dc.onmessage = (ev) => {
      if (dcRef.current !== dc) return;
      try {
        const msg = JSON.parse(String(ev.data)) as DataChannelPointerMessage;
        if (
          msg.type === 'POINTER' &&
          msg.kind === 'LASER' &&
          typeof msg.xRatio === 'number' &&
          typeof msg.yRatio === 'number'
        ) {
          setFastPointer({
            xRatio: msg.xRatio,
            yRatio: msg.yRatio,
            kind: msg.kind,
            actorName: msg.actorName,
          });
        }
      } catch {
        /* ignore malformed packet */
      }
    };
  }, []);

  const publishRequesterWebRtcOffer = useCallback(
    async (stream: MediaStream) => {
      closePeerConnection();
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;
      const requests = new AbortController();
      peerRequestsRef.current = requests;
      addedRemoteIceCountRef.current = 0;

      // Buffer ICE candidates generated before sdpOffer is stored on backend,
      // because posting sdpOffer resets requesterIceCandidates on the server.
      let offerPublished = false;
      let offerGeneration = 0;
      const queuedLocalIce: Array<{
        candidate: string;
        sdpMid: string | null;
        sdpMLineIndex: number | null;
      }> = [];

      const sendLocalIce = (ice: {
        candidate: string;
        sdpMid: string | null;
        sdpMLineIndex: number | null;
      }) => {
        if (pcRef.current !== pc) return;
        void exchangeWebRtcSignal(sessionId, {
          iceCandidate: ice,
          offerGeneration,
        }, requests.signal).catch(() => {
          /* ignore */
        });
      };

      // Data channel carries the laser pointer only. OS input is unsupported.
      const dc = pc.createDataChannel('smartdesk-laser', {
        ordered: false,
        maxRetransmits: 0,
      });
      bindDataChannel(dc);

      stream.getTracks().forEach((track) => {
        if (track.kind === 'video') track.contentHint = 'motion';
        pc.addTrack(track, stream);
      });

      pc.onicecandidate = (event) => {
        if (
          pcRef.current !== pc ||
          !event.candidate ||
          !event.candidate.candidate
        ) {
          return;
        }
        const ice = {
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid,
          sdpMLineIndex: event.candidate.sdpMLineIndex,
        };
        if (!offerPublished) {
          queuedLocalIce.push(ice);
        } else {
          sendLocalIce(ice);
        }
      };

      const syncRequesterP2pState = () => {
        if (pcRef.current !== pc) return;
        const connected =
          pc.connectionState === 'connected' ||
          pc.iceConnectionState === 'connected' ||
          pc.iceConnectionState === 'completed';
        const failedOrClosed =
          pc.connectionState === 'failed' ||
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'closed' ||
          pc.iceConnectionState === 'failed' ||
          pc.iceConnectionState === 'disconnected' ||
          pc.iceConnectionState === 'closed';

        if (connected && !p2pConnectedRef.current) {
          p2pConnectedRef.current = true;
          setP2pVideoReady(true);
          void exchangeWebRtcSignal(sessionId, { p2pConnected: true, offerGeneration }, requests.signal).catch(
            () => {
              /* ignore */
            },
          );
        } else if (failedOrClosed && p2pConnectedRef.current) {
          p2pConnectedRef.current = false;
          setP2pVideoReady(false);
          void exchangeWebRtcSignal(sessionId, { p2pConnected: false, offerGeneration }, requests.signal).catch(
            () => {
              /* ignore */
            },
          );
        }
      };

      pc.onconnectionstatechange = syncRequesterP2pState;
      pc.oniceconnectionstatechange = syncRequesterP2pState;

      const offer = await pc.createOffer();
      if (pcRef.current !== pc) return;
      await pc.setLocalDescription(offer);

      if (offer.sdp && pcRef.current === pc) {
        const signalSnap = await exchangeWebRtcSignal(sessionId, {
          sdpOffer: { type: 'offer', sdp: offer.sdp },
        }, requests.signal);
        if (pcRef.current !== pc) return;
        handledOfferGenRef.current = signalSnap.offerGeneration;
        offerGeneration = signalSnap.offerGeneration;
        answerAppliedGenRef.current = 0;
        offerPublished = true;

        // Flush all ICE candidates gathered during setLocalDescription now that sdpOffer is stored
        for (const ice of queuedLocalIce.splice(0, queuedLocalIce.length)) {
          sendLocalIce(ice);
        }
      }
    },
    [sessionId, closePeerConnection, bindDataChannel],
  );

  const acceptOfferAsTechnician = useCallback(
    async (data: LiveSessionStateRecord) => {
      const { webrtc } = data;
      if (!webrtc.sdpOffer) return;

      closePeerConnection();
      handledOfferGenRef.current = webrtc.offerGeneration;
      addedRemoteIceCountRef.current = 0;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;
      const requests = new AbortController();
      peerRequestsRef.current = requests;

      let answerPublished = false;
      const queuedLocalIce: Array<{
        candidate: string;
        sdpMid: string | null;
        sdpMLineIndex: number | null;
      }> = [];

      const sendLocalIce = (ice: {
        candidate: string;
        sdpMid: string | null;
        sdpMLineIndex: number | null;
      }) => {
        if (pcRef.current !== pc) return;
        void exchangeWebRtcSignal(sessionId, {
          iceCandidate: ice,
          offerGeneration: webrtc.offerGeneration,
        }, requests.signal).catch(() => {
          /* ignore */
        });
      };

      pc.ondatachannel = (event) => {
        if (pcRef.current !== pc) return;
        bindDataChannel(event.channel);
      };

      pc.ontrack = (event) => {
        if (pcRef.current !== pc) return;
        const remoteStream = event.streams[0] ?? new MediaStream([event.track]);
        if (remoteP2pVideoRef.current) {
          remoteP2pVideoRef.current.srcObject = remoteStream;
          void remoteP2pVideoRef.current.play().catch(() => {
            /* autoplay muted works in all modern browsers */
          });
        }
      };

      pc.onicecandidate = (event) => {
        if (
          pcRef.current !== pc ||
          !event.candidate ||
          !event.candidate.candidate
        ) {
          return;
        }
        const ice = {
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid,
          sdpMLineIndex: event.candidate.sdpMLineIndex,
        };
        if (!answerPublished) {
          queuedLocalIce.push(ice);
        } else {
          sendLocalIce(ice);
        }
      };

      const syncTechnicianP2pState = () => {
        if (pcRef.current !== pc) return;
        const connected =
          pc.connectionState === 'connected' ||
          pc.iceConnectionState === 'connected' ||
          pc.iceConnectionState === 'completed';
        const failed =
          pc.connectionState === 'failed' || pc.iceConnectionState === 'failed';
        const disconnected =
          pc.connectionState === 'disconnected' ||
          pc.iceConnectionState === 'disconnected' ||
          pc.connectionState === 'closed' ||
          pc.iceConnectionState === 'closed';

        if (connected && !p2pConnectedRef.current) {
          p2pConnectedRef.current = true;
          const videoEl = remoteP2pVideoRef.current;
          if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
            setP2pVideoReady(true);
          }
          void exchangeWebRtcSignal(sessionId, {
            p2pConnected: true, offerGeneration: webrtc.offerGeneration,
          }, requests.signal).catch(
            () => {
              /* ignore */
            },
          );
        } else if (failed) {
          closePeerConnection();
          handledOfferGenRef.current = 0;
        } else if (disconnected) {
          p2pConnectedRef.current = false;
          setP2pVideoReady(false);
        }
      };

      pc.onconnectionstatechange = syncTechnicianP2pState;
      pc.oniceconnectionstatechange = syncTechnicianP2pState;

      try {
        await pc.setRemoteDescription(
          new RTCSessionDescription(webrtc.sdpOffer),
        );
        if (pcRef.current !== pc) return;
        const answer = await pc.createAnswer();
        if (pcRef.current !== pc) return;
        await pc.setLocalDescription(answer);

        if (answer.sdp && pcRef.current === pc) {
          await exchangeWebRtcSignal(sessionId, {
            sdpAnswer: { type: 'answer', sdp: answer.sdp },
            offerGeneration: webrtc.offerGeneration,
          }, requests.signal);
          if (pcRef.current !== pc) return;
          answerPublished = true;

          for (const ice of queuedLocalIce.splice(0, queuedLocalIce.length)) {
            sendLocalIce(ice);
          }
        }
      } catch {
        // Allow retry on the next poll if handshake failed mid-way
        if (pcRef.current === pc) {
          closePeerConnection();
          handledOfferGenRef.current = 0;
          setConnectionError('Không thể kết nối màn hình. Hãy thử lại.');
        }
      }
    },
    [sessionId, closePeerConnection, bindDataChannel],
  );

  // Poll live state & orchestrate WebRTC signaling handshake
  useEffect(() => {
    const requests = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const syncLiveAndSignaling = async () => {
      try {
        const data = await getLiveSessionState(sessionId, false, {
          signal: AbortSignal.any([requests.signal, AbortSignal.timeout(5_000)]),
          includeFrame: mode === 'technician' && !(
            p2pConnectedRef.current && (remoteP2pVideoRef.current?.readyState ?? 0) >= 2
          ),
        });
        if (requests.signal.aborted) return;
        pollFailuresRef.current = 0;
        if (data.frameDataUrl || p2pConnectedRef.current)
          setConnectionError(null);
        setLive(data);

        const { webrtc } = data;

        // 1. REQUESTER: Apply Technician's SDP Answer & ICE Candidates, or renegotiate if Technician refreshed
        if (mode === 'requester' && streamRef.current) {
          if (webrtc.renegotiateRequested) {
            await publishRequesterWebRtcOffer(streamRef.current);
            return;
          }

          const pc = pcRef.current;
          if (
            pc &&
            webrtc.sdpAnswer &&
            handledOfferGenRef.current === webrtc.offerGeneration &&
            answerAppliedGenRef.current !== webrtc.offerGeneration &&
            pc.signalingState === 'have-local-offer'
          ) {
            await pc.setRemoteDescription(
              new RTCSessionDescription(webrtc.sdpAnswer),
            );
            if (requests.signal.aborted || pcRef.current !== pc) return;
            answerAppliedGenRef.current = webrtc.offerGeneration;
          }

          if (pc && pc.remoteDescription) {
            const techCands = webrtc.technicianIceCandidates;
            while (!requests.signal.aborted && pcRef.current === pc &&
                addedRemoteIceCountRef.current < techCands.length) {
              const cand = techCands[addedRemoteIceCountRef.current];
              addedRemoteIceCountRef.current++;
              if (cand && cand.candidate) {
                await pc
                  .addIceCandidate(new RTCIceCandidate(cand))
                  .catch(() => {
                    /* ignore */
                  });
              }
            }
          }
        }

        // 2. TECHNICIAN: Receive Requester's SDP Offer & send SDP Answer + apply ICE Candidates
        if (mode === 'technician') {
          if (!data.streaming || !webrtc.sdpOffer) {
            if (pcRef.current || handledOfferGenRef.current !== 0) {
              closePeerConnection();
              handledOfferGenRef.current = 0;
            }
            return;
          }

          if (
            handledOfferGenRef.current !== webrtc.offerGeneration &&
            !webrtc.sdpAnswer
          ) {
            await acceptOfferAsTechnician(data);
            if (requests.signal.aborted) return;
          } else if (
            !pcRef.current &&
            webrtc.sdpAnswer &&
            handledOfferGenRef.current !== webrtc.offerGeneration
          ) {
            // Technician refreshed page after an earlier answer was already consumed -> ask Requester for fresh offer
            if (Date.now() - lastRenegotiateAtRef.current >= 4_000) {
              lastRenegotiateAtRef.current = Date.now();
              await exchangeWebRtcSignal(sessionId, {
                p2pConnected: false,
                requestRenegotiate: true,
                offerGeneration: webrtc.offerGeneration,
              }, requests.signal);
              if (requests.signal.aborted) return;
              handledOfferGenRef.current = webrtc.offerGeneration;
            }
          }

          const pc = pcRef.current;
          if (pc && pc.remoteDescription) {
            const reqCands = webrtc.requesterIceCandidates;
            while (!requests.signal.aborted && pcRef.current === pc &&
                addedRemoteIceCountRef.current < reqCands.length) {
              const cand = reqCands[addedRemoteIceCountRef.current];
              addedRemoteIceCountRef.current++;
              if (cand && cand.candidate) {
                await pc
                  .addIceCandidate(new RTCIceCandidate(cand))
                  .catch(() => {
                    /* ignore */
                  });
              }
            }
          }
        }
      } catch (cause) {
        if (requests.signal.aborted) return;
        if (
          cause instanceof ApiError &&
          [401, 403, 404, 409].includes(cause.status)
        ) {
          requests.abort();
          inputQueueRef.current?.close();
          stopLocalMedia();
          setLive(null);
          setConnectionError(cause.code === 'REMOTE_SESSION_ENDED'
            ? 'Phiên hỗ trợ đã kết thúc.'
            : 'Phiên hỗ trợ không còn khả dụng hoặc bạn không còn quyền truy cập.');
        } else {
          pollFailuresRef.current += 1;
          if (pollFailuresRef.current >= 3)
            setConnectionError('Không thể kết nối. Kiểm tra mạng và thử lại.');
        }
      } finally {
        if (!requests.signal.aborted) timer = setTimeout(() => void syncLiveAndSignaling(), 450);
      }
    };

    void syncLiveAndSignaling();
    return () => {
      requests.abort();
      clearTimeout(timer);
    };
  }, [
    sessionId,
    mode,
    closePeerConnection,
    publishRequesterWebRtcOffer,
    acceptOfferAsTechnician,
    retryTick,
    stopLocalMedia,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return stopLocalMedia;
  }, [sessionId, mode, stopLocalMedia]);

  async function stopScreenShare() {
    stopLocalMedia();
    const revision = captureRevisionRef.current;
    try {
      const updated = await updateLiveControlSettings(sessionId, {
        streaming: false,
      });
      if (revision !== captureRevisionRef.current) return;
      setLive(updated);
      messageApi.info('Đã dừng phát màn hình trực tiếp trên Web.');
    } catch (error) {
      if (revision !== captureRevisionRef.current) return;
      if (error instanceof ApiError && error.code === 'REMOTE_SESSION_ENDED') {
        setLive(null);
      } else {
        setConnectionError('Đã dừng chia sẻ trên máy này, nhưng chưa xác nhận được với SmartDesk.');
      }
    }
  }

  function captureAndPushFallbackFrame() {
    if (p2pConnectedRef.current || fallbackUploadRef.current) {
      // Skip JPEG encoding while the peer connection is active.
      return;
    }
    const v = localCaptureVideoRef.current;
    const c = canvasRef.current;
    if (!v || !c || v.readyState < 2 || v.videoWidth === 0) {
      return;
    }

    const maxWidth = 1280;
    const scale = Math.min(1, maxWidth / v.videoWidth, 720 / v.videoHeight);
    const targetW = Math.round(v.videoWidth * scale);
    const targetH = Math.round(v.videoHeight * scale);

    c.width = targetW;
    c.height = targetH;
    const ctx2d = c.getContext('2d');
    if (!ctx2d) return;

    ctx2d.drawImage(v, 0, 0, targetW, targetH);
    const frameDataUrl = c.toDataURL('image/jpeg', 0.62);
    const upload = {};
    fallbackUploadRef.current = upload;

    void pushLiveFrame(sessionId, {
      frameDataUrl,
      width: targetW,
      height: targetH,
    }, captureRequestsRef.current?.signal).catch(() => {
      /* ignore */
    }).finally(() => {
      if (fallbackUploadRef.current === upload) fallbackUploadRef.current = null;
    });
  }

  async function startScreenShare() {
    if (captureRequestsRef.current) return;
    const revision = ++captureRevisionRef.current;
    let captureGranted = false;
    if (
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getDisplayMedia !== 'function'
    ) {
      const hint = !window.isSecureContext
        ? ' Trình duyệt cần HTTPS hoặc localhost để chia sẻ màn hình.'
        : '';
      messageApi.error(
        `Trình duyệt của bạn không hỗ trợ WebRTC getDisplayMedia.${hint}`,
      );
      setConnectionError('Trình duyệt chưa cho phép chia sẻ màn hình.');
      return;
    }

    const requests = new AbortController();
    captureRequestsRef.current = requests;
    try {
      setConnectionError(null);
      // Browser selects the available capture quality.
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 30, max: 30 },
          width: { ideal: 1280, max: 1280 },
          height: { ideal: 720, max: 720 },
        },
        audio: false,
      });
      if (revision !== captureRevisionRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      captureGranted = true;
      streamRef.current = stream;
      setSharingLocalScreen(true);

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          void stopScreenShare();
        };
      }

      const videoEl = localCaptureVideoRef.current;
      if (videoEl) {
        videoEl.srcObject = stream;
        await videoEl.play();
      }
      if (revision !== captureRevisionRef.current) return;

      await updateLiveControlSettings(sessionId, { streaming: true }, requests.signal);
      if (revision !== captureRevisionRef.current) return;

      // Push an initial fallback JPEG frame immediately while WebRTC P2P handshakes
      captureAndPushFallbackFrame();

      // Start the WebRTC peer connection.
      await publishRequesterWebRtcOffer(stream);
      if (revision !== captureRevisionRef.current) return;

      messageApi.success(
        'Đã bắt đầu chia sẻ màn hình. Có thể dừng bất kỳ lúc nào.',
      );

      // Lightweight fallback snapshot (only runs while P2P UDP is not connected)
      if (captureTimerRef.current) {
        clearInterval(captureTimerRef.current);
      }
      captureTimerRef.current = setInterval(() => {
        captureAndPushFallbackFrame();
      }, 650);
    } catch (cause) {
      if (revision !== captureRevisionRef.current) return;
      stopLocalMedia();
      const stoppedRevision = captureRevisionRef.current;
      let rollbackFailed = false;
      // Setup can fail after streaming=true. Revoke it and clear stale SDP/frames.
      if (captureGranted) {
        try {
          await updateLiveControlSettings(sessionId, { streaming: false });
        } catch {
          rollbackFailed = true;
        }
      }
      if (stoppedRevision !== captureRevisionRef.current) return;
      setConnectionError(
        rollbackFailed
          ? 'Không thể đồng bộ trạng thái chia sẻ. Vui lòng làm mới phiên trước khi thử lại.'
          : 'Không thể kết nối màn hình. Bạn có thể thử lại.',
      );
      messageApi.warning(
        cause instanceof Error
          ? `Không thể bắt đầu chia sẻ màn hình: ${cause.message}`
          : 'Bạn đã hủy hộp thoại chọn màn hình.',
      );
    }
  }

  function sendLaser(xRatio: number, yRatio: number) {
    const packet: DataChannelPointerMessage = {
      type: 'POINTER',
      kind: 'LASER',
      xRatio,
      yRatio,
      actorName: 'Kỹ thuật viên',
    };
    if (dcRef.current?.readyState === 'open') {
      try {
        dcRef.current.send(JSON.stringify(packet));
        setFastPointer(packet);
        return;
      } catch {
        /* use API fallback */
      }
    }
    void sendRemoteInput(sessionId, { kind: 'LASER', xRatio, yRatio }).catch(
      () => {},
    );
  }

  function pointerPosition(event: {
    clientX: number;
    clientY: number;
  }) {
    const video = remoteP2pVideoRef.current;
    const image = fallbackImageRef.current;
    const media =
      p2pVideoReady && video?.videoWidth
        ? video
        : image?.naturalWidth
          ? image
          : null;
    if (!media) return null;

    const rect = media.getBoundingClientRect();
    const mediaWidth =
      media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
    const mediaHeight =
      media instanceof HTMLVideoElement
        ? media.videoHeight
        : media.naturalHeight;
    if (!rect.width || !rect.height || !mediaWidth || !mediaHeight) return null;

    return getRemotePointerPosition(
      rect,
      { width: mediaWidth, height: mediaHeight },
      { x: event.clientX, y: event.clientY },
    );
  }

  function handlePointer(event: MouseEvent<HTMLDivElement>, immediate = false) {
    if (mode !== 'technician' || !live?.streaming) return;
    const now = Date.now();
    const throttleMs = live.remoteControlEnabled
      ? 40
      : dataChannelReady
        ? 40
        : 200;
    if (
      !immediate &&
      now - lastHoverSentRef.current < throttleMs
    )
      return;
    const position = pointerPosition(event);
    if (!position) return;
    lastHoverSentRef.current = now;
    if (live.remoteControlEnabled) {
      inputQueueRef.current?.sendInput({ kind: 'MOVE', ...position });
      return;
    }
    sendLaser(position.xRatio, position.yRatio);
  }

  function handleRemoteClick(event: MouseEvent<HTMLDivElement>) {
    if (mode !== 'technician' || !live?.streaming) return;
    if (!live.remoteControlEnabled) {
      handlePointer(event, true);
      return;
    }
    const position = pointerPosition(event);
    if (!position) return;
    const buttonByCode = ['LEFT', 'MIDDLE', 'RIGHT'] as const;
    const button = buttonByCode[event.button];
    if (!button) return;
    event.preventDefault();
    inputQueueRef.current?.sendInput({
      kind: 'CLICK',
      ...position,
      button,
    });
  }

  function handleRemoteScroll(event: WheelEvent<HTMLDivElement>) {
    if (mode !== 'technician' || !live?.remoteControlEnabled) return;
    const scrollX = Math.max(-100, Math.min(100, Math.round(event.deltaX / 40)));
    const scrollY = Math.max(-100, Math.min(100, Math.round(event.deltaY / 40)));
    if (scrollX === 0 && scrollY === 0) return;
    const position = pointerPosition(event);
    if (!position) return;
    event.preventDefault();
    inputQueueRef.current?.sendInput({
      kind: 'SCROLL',
      ...position,
      scrollX,
      scrollY,
    });
  }

  function handleRemoteKey(
    event: ReactKeyboardEvent<HTMLDivElement>,
    kind: 'KEY_DOWN' | 'KEY_UP',
  ) {
    if (mode !== 'technician' || !live?.remoteControlEnabled) return;
    const key = remoteKeyFromCode(event.code);
    if (!key || (kind === 'KEY_DOWN' && event.repeat)) return;
    event.preventDefault();
    if (kind === 'KEY_DOWN') heldRemoteKeysRef.current.add(key);
    else heldRemoteKeysRef.current.delete(key);
    inputQueueRef.current?.sendInput({ kind, key });
  }

  function releaseHeldRemoteKeys() {
    const keys = [...heldRemoteKeysRef.current];
    heldRemoteKeysRef.current.clear();
    for (const key of keys) {
      inputQueueRef.current?.sendInput({ kind: 'KEY_UP', key });
    }
  }

  function sendTextToRemoteMachine() {
    const text = textToType;
    if (!text || !live?.remoteControlEnabled) return;
    inputQueueRef.current?.sendInput({ kind: 'TYPE_TEXT', text });
    setTextToType('');
  }

  async function toggleFullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await consoleRef.current?.requestFullscreen();
    }
  }

  const hasImage =
    sharingLocalScreen || p2pVideoReady || Boolean(live?.frameDataUrl);

  return (
    <div
      ref={consoleRef}
      style={{
        marginTop: 16,
        padding: 16,
        background: '#0f172a',
        borderRadius: 16,
        color: '#f8fafc',
      }}
    >
      {contextHolder}
      <canvas ref={canvasRef} style={{ display: 'none' }} />
      <Space
        wrap
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          marginBottom: 12,
        }}
      >
        <Space wrap>
          <DesktopOutlined />
          <Typography.Text style={{ color: '#f8fafc', fontWeight: 600 }}>
            {deviceLabel}
          </Typography.Text>
          <Tag color={hasImage ? 'green' : connectionError ? 'red' : 'blue'}>
            {hasImage
              ? 'Đang xem màn hình'
              : connectionError
                ? 'Không thể kết nối'
                : live?.streaming
                  ? 'Đang kết nối'
                  : 'Chờ chia sẻ màn hình'}
          </Tag>
        </Space>
        <Space wrap>
          {mode === 'requester' &&
            (sharingLocalScreen ? (
              <Button
                danger
                icon={<StopOutlined />}
                onClick={() => void stopScreenShare()}
              >
                Dừng chia sẻ
              </Button>
            ) : (
              <Button
                type="primary"
                icon={<DesktopOutlined />}
                onClick={() => void startScreenShare()}
              >
                Chia sẻ màn hình
              </Button>
            ))}
          {mode === 'technician' && hasImage && (
            <Tag
              icon={<AimOutlined />}
              color={live?.remoteControlEnabled ? 'green' : 'blue'}
            >
              {live?.remoteControlEnabled
                ? 'Đã được Requester cho phép điều khiển'
                : 'Chỉ xem · di chuyển chuột để chỉ dẫn'}
            </Tag>
          )}
          <Button
            icon={expanded ? <CompressOutlined /> : <ExpandOutlined />}
            onClick={() => void toggleFullscreen()}
          >
            {expanded ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
          </Button>
          <Button
            type="text"
            style={{ color: '#e2e8f0' }}
            onClick={() => setShowDiagnostics((value) => !value)}
            aria-expanded={showDiagnostics}
          >
            Chẩn đoán kết nối
          </Button>
          {onEnd && (
            <Popconfirm
              title="Kết thúc phiên hỗ trợ từ xa?"
              description="Luồng xem và điều khiển từ xa sẽ dừng ngay lập tức."
              okText="Kết thúc"
              cancelText="Hủy"
              okButtonProps={{ danger: true }}
              onConfirm={onEnd}
            >
              <Button danger>Kết thúc phiên</Button>
            </Popconfirm>
          )}
        </Space>
      </Space>
      {connectionError && !hasImage && (
        <Alert
          style={{ marginBottom: 12 }}
          type="warning"
          showIcon
          message={connectionError}
          action={
            <Button
              size="small"
              onClick={() => {
                setConnectionError(null);
                pollFailuresRef.current = 0;
                if (mode === 'requester' && !sharingLocalScreen)
                  void startScreenShare();
                else setRetryTick((value) => value + 1);
              }}
            >
              Thử lại
            </Button>
          }
        />
      )}
      <div
        tabIndex={mode === 'technician' && live?.remoteControlEnabled ? 0 : -1}
        onMouseMove={(event) => handlePointer(event)}
        onMouseDown={(event) => {
          if (mode === 'technician' && live?.remoteControlEnabled) {
            event.currentTarget.focus();
          }
          handleRemoteClick(event);
        }}
        onContextMenu={(event) => {
          if (live?.remoteControlEnabled) event.preventDefault();
        }}
        onWheel={handleRemoteScroll}
        onKeyDown={(event) => handleRemoteKey(event, 'KEY_DOWN')}
        onKeyUp={(event) => handleRemoteKey(event, 'KEY_UP')}
        onBlur={releaseHeldRemoteKeys}
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: 360,
          maxHeight: expanded ? '85vh' : '65vh',
          overflow: 'hidden',
          borderRadius: 10,
          background: '#020617',
          cursor: mode === 'technician' && hasImage ? 'crosshair' : 'default',
        }}
      >
        <video
          ref={localCaptureVideoRef}
          muted
          playsInline
          style={{
            display:
              mode === 'requester' && sharingLocalScreen ? 'block' : 'none',
            width: '100%',
            maxHeight: expanded ? '85vh' : '65vh',
            objectFit: 'contain',
          }}
        />
        <video
          ref={remoteP2pVideoRef}
          autoPlay
          muted
          playsInline
          onLoadedData={(event) => {
            if (pcRef.current && event.currentTarget.srcObject && event.currentTarget.videoWidth > 0) {
              p2pConnectedRef.current = true;
              setP2pVideoReady(true);
            }
          }}
          onPlaying={(event) => {
            if (pcRef.current && event.currentTarget.srcObject && event.currentTarget.videoWidth > 0) {
              p2pConnectedRef.current = true;
              setP2pVideoReady(true);
            }
          }}
          style={
            mode !== 'requester' && p2pVideoReady
              ? {
                  width: '100%',
                  maxHeight: expanded ? '85vh' : '65vh',
                  objectFit: 'contain',
                }
              : {
                  position: 'absolute',
                  width: 1,
                  height: 1,
                  opacity: 0,
                  pointerEvents: 'none',
                }
          }
        />
        {!sharingLocalScreen && !p2pVideoReady && live?.frameDataUrl && (
          <img
            ref={fallbackImageRef}
            src={live.frameDataUrl}
            alt="Màn hình người yêu cầu"
            style={{
              width: '100%',
              maxHeight: expanded ? '85vh' : '65vh',
              objectFit: 'contain',
            }}
          />
        )}
        {!hasImage && (
          <div style={{ textAlign: 'center', color: '#cbd5e1', padding: 32 }}>
            <WifiOutlined style={{ fontSize: 32, marginBottom: 12 }} />
            <div>
              {live?.streaming
                ? 'Đang kết nối màn hình…'
                : mode === 'requester'
                  ? 'Chọn Chia sẻ màn hình và xác nhận trong trình duyệt.'
                  : 'Đang chờ người yêu cầu chia sẻ màn hình.'}
            </div>
          </div>
        )}
        {hasImage && (fastPointer ?? live?.laserPointer) && (
          <div
            style={{
              position: 'absolute',
              left: `${((fastPointer ?? live!.laserPointer)!.xRatio * 100).toFixed(2)}%`,
              top: `${((fastPointer ?? live!.laserPointer)!.yRatio * 100).toFixed(2)}%`,
              transform: 'translate(-50%, -50%)',
              pointerEvents: 'none',
              width: 18,
              height: 18,
              borderRadius: '50%',
              background: '#ef4444',
              border: '2px solid white',
              boxShadow: '0 0 12px #ef4444',
            }}
          />
        )}
      </div>
      {mode === 'technician' && hasImage && (
        <Space.Compact style={{ width: '100%', marginTop: 12 }}>
          <Input
            maxLength={256}
            value={textToType}
            onChange={(event) => setTextToType(event.target.value)}
            onPressEnter={() => void sendTextToRemoteMachine()}
            placeholder={
              live?.remoteControlEnabled
                ? 'Nhập nội dung để gõ trên máy người yêu cầu'
                : 'Requester cần bật quyền điều khiển trong Remote Agent'
            }
            disabled={!live?.remoteControlEnabled}
          />
          <Button
            type="primary"
            disabled={!live?.remoteControlEnabled || !textToType}
            onClick={() => void sendTextToRemoteMachine()}
          >
            Gửi nội dung
          </Button>
        </Space.Compact>
      )}
      <Typography.Text
        style={{ display: 'block', color: '#94a3b8', marginTop: 12 }}
      >
        {mode === 'requester'
          ? 'Bạn có thể dừng chia sẻ màn hình bất kỳ lúc nào. Chấp thuận phiên không tự động cấp quyền chia sẻ hoặc điều khiển máy.'
          : 'Điều khiển chuột/bàn phím chỉ hoạt động khi Requester đã bật quyền trong SmartDesk Remote Agent. Tắt quyền tại Agent sẽ khóa lệnh ngay.'}
      </Typography.Text>
      {showDiagnostics && (
        <Alert
          style={{ marginTop: 12 }}
          type="info"
          message={`Kênh hình: ${p2pVideoReady ? 'WebRTC' : live?.frameDataUrl ? 'Ảnh dự phòng' : 'Chưa có'} · Kênh chỉ dẫn: ${dataChannelReady ? 'Đã kết nối' : 'API dự phòng'}`}
          description={p2pVideoReady && mode === 'technician' && (
            stats
              ? `${stats.width && stats.height ? `${stats.width}×${stats.height}` : '—'} · ${metric(stats.fps, 'FPS')} · ${metric(stats.kbps, 'kb/s')} · Mất gói: ${metric(stats.loss, '%')} · RTT: ${metric(stats.rttMs, 'ms')} · Giải mã: ${metric(stats.decodeMs, 'ms/hình')} · Bộ đệm: ${metric(stats.bufferMs, 'ms/hình')}`
              : 'Đang lấy số liệu WebRTC…'
          )}
        />
      )}
    </div>
  );
}

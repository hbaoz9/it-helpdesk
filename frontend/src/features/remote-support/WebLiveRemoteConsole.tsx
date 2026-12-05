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
  const dcRef = useRef<RTCDataChannel | null>(null);
  const handledOfferGenRef = useRef<number>(0);
  const answerAppliedGenRef = useRef<number>(0);
  const addedRemoteIceCountRef = useRef<number>(0);
  const p2pConnectedRef = useRef<boolean>(false);
  const lastHoverSentRef = useRef<number>(0);
  const syncInFlightRef = useRef<boolean>(false);
  const pollFailuresRef = useRef(0);
  const lastRenegotiateAtRef = useRef<number>(0);
  const heldRemoteKeysRef = useRef(new Set<RemoteInputKey>());

  const [messageApi, contextHolder] = message.useMessage();

  useEffect(() => {
    if (mode === 'technician' && !live?.remoteControlEnabled) {
      heldRemoteKeysRef.current.clear();
    }
  }, [live?.remoteControlEnabled, mode]);

  useEffect(() => {
    const syncFullscreen = () =>
      setExpanded(document.fullscreenElement === consoleRef.current);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () =>
      document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  const closePeerConnection = useCallback(() => {
    if (dcRef.current) {
      try {
        dcRef.current.close();
      } catch {
        /* ignore */
      }
      dcRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        /* ignore */
      }
      pcRef.current = null;
    }
    if (remoteP2pVideoRef.current) {
      remoteP2pVideoRef.current.srcObject = null;
    }
    p2pConnectedRef.current = false;
    setP2pVideoReady(false);
    setDataChannelReady(false);
  }, []);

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
      addedRemoteIceCountRef.current = 0;

      // Buffer ICE candidates generated before sdpOffer is stored on backend,
      // because posting sdpOffer resets requesterIceCandidates on the server.
      let offerPublished = false;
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
        }).catch(() => {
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
          void exchangeWebRtcSignal(sessionId, { p2pConnected: true }).catch(
            () => {
              /* ignore */
            },
          );
        } else if (failedOrClosed && p2pConnectedRef.current) {
          p2pConnectedRef.current = false;
          setP2pVideoReady(false);
          void exchangeWebRtcSignal(sessionId, { p2pConnected: false }).catch(
            () => {
              /* ignore */
            },
          );
        }
      };

      pc.onconnectionstatechange = syncRequesterP2pState;
      pc.oniceconnectionstatechange = syncRequesterP2pState;

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      if (offer.sdp && pcRef.current === pc) {
        const signalSnap = await exchangeWebRtcSignal(sessionId, {
          sdpOffer: { type: 'offer', sdp: offer.sdp },
        });
        if (pcRef.current !== pc) return;
        handledOfferGenRef.current = signalSnap.offerGeneration;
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
        }).catch(() => {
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

        if (connected) {
          p2pConnectedRef.current = true;
          const videoEl = remoteP2pVideoRef.current;
          if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
            setP2pVideoReady(true);
          }
          void exchangeWebRtcSignal(sessionId, { p2pConnected: true }).catch(
            () => {
              /* ignore */
            },
          );
        } else if (failed) {
          closePeerConnection();
          const now = Date.now();
          if (now - lastRenegotiateAtRef.current >= 4_000) {
            lastRenegotiateAtRef.current = now;
            void exchangeWebRtcSignal(sessionId, {
              p2pConnected: false,
              requestRenegotiate: true,
            }).catch(() => {
              /* ignore */
            });
          }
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
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        if (answer.sdp && pcRef.current === pc) {
          await exchangeWebRtcSignal(sessionId, {
            sdpAnswer: { type: 'answer', sdp: answer.sdp },
          });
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
    let active = true;

    const syncLiveAndSignaling = async () => {
      if (syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      try {
        const data = await getLiveSessionState(sessionId, false);
        if (!active) return;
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
            answerAppliedGenRef.current !== webrtc.offerGeneration &&
            pc.signalingState === 'have-local-offer'
          ) {
            answerAppliedGenRef.current = webrtc.offerGeneration;
            await pc.setRemoteDescription(
              new RTCSessionDescription(webrtc.sdpAnswer),
            );
          }

          if (pc && pc.remoteDescription) {
            const techCands = webrtc.technicianIceCandidates;
            while (addedRemoteIceCountRef.current < techCands.length) {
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
          } else if (
            !pcRef.current &&
            webrtc.sdpAnswer &&
            handledOfferGenRef.current !== webrtc.offerGeneration
          ) {
            // Technician refreshed page after an earlier answer was already consumed -> ask Requester for fresh offer
            handledOfferGenRef.current = webrtc.offerGeneration;
            lastRenegotiateAtRef.current = Date.now();
            await exchangeWebRtcSignal(sessionId, {
              requestRenegotiate: true,
            });
          }

          const pc = pcRef.current;
          if (pc && pc.remoteDescription) {
            const reqCands = webrtc.requesterIceCandidates;
            while (addedRemoteIceCountRef.current < reqCands.length) {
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
        if (
          cause instanceof ApiError &&
          (cause.status === 403 || cause.status === 404 || cause.status === 409)
        ) {
          streamRef.current?.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
          closePeerConnection();
          setSharingLocalScreen(false);
          setLive(null);
          setConnectionError('Phiên hỗ trợ không còn khả dụng.');
        } else {
          pollFailuresRef.current += 1;
          if (pollFailuresRef.current >= 3)
            setConnectionError('Không thể kết nối. Kiểm tra mạng và thử lại.');
        }
      } finally {
        syncInFlightRef.current = false;
      }
    };

    void syncLiveAndSignaling();
    const timer = setInterval(() => {
      void syncLiveAndSignaling();
    }, 450);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [
    sessionId,
    mode,
    closePeerConnection,
    publishRequesterWebRtcOffer,
    acceptOfferAsTechnician,
    retryTick,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (captureTimerRef.current) {
        clearInterval(captureTimerRef.current);
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
      closePeerConnection();
    };
  }, [closePeerConnection]);

  async function stopScreenShare() {
    if (captureTimerRef.current) {
      clearInterval(captureTimerRef.current);
      captureTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    closePeerConnection();
    setSharingLocalScreen(false);
    try {
      const updated = await updateLiveControlSettings(sessionId, {
        streaming: false,
      });
      setLive(updated);
      messageApi.info('Đã dừng phát màn hình trực tiếp trên Web.');
    } catch {
      /* ignore */
    }
  }

  function captureAndPushFallbackFrame() {
    if (p2pConnectedRef.current) {
      // Skip JPEG encoding while the peer connection is active.
      return;
    }
    const v = localCaptureVideoRef.current;
    const c = canvasRef.current;
    if (!v || !c || v.readyState < 2 || v.videoWidth === 0) {
      return;
    }

    const maxWidth = 1280;
    const scale = Math.min(1, maxWidth / v.videoWidth);
    const targetW = Math.round(v.videoWidth * scale);
    const targetH = Math.round(v.videoHeight * scale);

    c.width = targetW;
    c.height = targetH;
    const ctx2d = c.getContext('2d');
    if (!ctx2d) return;

    ctx2d.drawImage(v, 0, 0, targetW, targetH);
    const frameDataUrl = c.toDataURL('image/jpeg', 0.62);

    void pushLiveFrame(sessionId, {
      frameDataUrl,
      width: targetW,
      height: targetH,
    }).catch(() => {
      /* ignore */
    });
  }

  async function startScreenShare() {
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

    try {
      setConnectionError(null);
      // Browser selects the available capture quality.
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 60, max: 60 },
          width: { ideal: 1920, max: 2560 },
          height: { ideal: 1080, max: 1440 },
        },
        audio: false,
      });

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

      await updateLiveControlSettings(sessionId, { streaming: true });

      // Push an initial fallback JPEG frame immediately while WebRTC P2P handshakes
      captureAndPushFallbackFrame();

      // Start the WebRTC peer connection.
      await publishRequesterWebRtcOffer(stream);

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
      if (captureTimerRef.current) {
        clearInterval(captureTimerRef.current);
        captureTimerRef.current = null;
      }
      streamRef.current?.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      streamRef.current = null;
      if (localCaptureVideoRef.current) {
        localCaptureVideoRef.current.srcObject = null;
      }
      closePeerConnection();
      setSharingLocalScreen(false);
      let rollbackFailed = false;
      // Setup can fail after streaming=true. Revoke it and clear stale SDP/frames.
      if (captureGranted) {
        try {
          await updateLiveControlSettings(sessionId, { streaming: false });
        } catch {
          rollbackFailed = true;
        }
      }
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
      void sendRemoteInput(sessionId, { kind: 'MOVE', ...position }).catch(
        () => setConnectionError('Không gửi được lệnh di chuyển chuột.'),
      );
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
    void sendRemoteInput(sessionId, {
      kind: 'CLICK',
      ...position,
      button,
    }).catch(() => setConnectionError('Không gửi được lệnh bấm chuột.'));
  }

  function handleRemoteScroll(event: WheelEvent<HTMLDivElement>) {
    if (mode !== 'technician' || !live?.remoteControlEnabled) return;
    const scrollX = Math.max(-100, Math.min(100, Math.round(event.deltaX / 40)));
    const scrollY = Math.max(-100, Math.min(100, Math.round(event.deltaY / 40)));
    if (scrollX === 0 && scrollY === 0) return;
    const position = pointerPosition(event);
    if (!position) return;
    event.preventDefault();
    void sendRemoteInput(sessionId, {
      kind: 'SCROLL',
      ...position,
      scrollX,
      scrollY,
    }).catch(() => setConnectionError('Không gửi được lệnh cuộn.'));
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
    void sendRemoteInput(sessionId, { kind, key }).catch(() =>
      setConnectionError('Không gửi được lệnh bàn phím.'),
    );
  }

  function releaseHeldRemoteKeys() {
    const keys = [...heldRemoteKeysRef.current];
    heldRemoteKeysRef.current.clear();
    for (const key of keys) {
      void sendRemoteInput(sessionId, { kind: 'KEY_UP', key }).catch(() =>
        setConnectionError('Không gửi được lệnh nhả phím.'),
      );
    }
  }

  async function sendTextToRemoteMachine() {
    const text = textToType;
    if (!text || !live?.remoteControlEnabled) return;
    try {
      await sendRemoteInput(sessionId, { kind: 'TYPE_TEXT', text });
      setTextToType('');
    } catch {
      messageApi.error('Không gửi được nội dung tới máy người yêu cầu.');
    }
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
          >
            Tùy chọn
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
            if (event.currentTarget.videoWidth > 0) {
              p2pConnectedRef.current = true;
              setP2pVideoReady(true);
            }
          }}
          onPlaying={(event) => {
            if (event.currentTarget.videoWidth > 0) {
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
        />
      )}
    </div>
  );
}

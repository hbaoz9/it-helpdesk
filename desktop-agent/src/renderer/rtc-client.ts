import type {
  AgentBridge,
  WebRtcIceCandidate,
  WebRtcSignal,
} from '../shared/contracts';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function getAgentBridge(): AgentBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as { smartDeskAgent?: unknown }).smartDeskAgent as
    | Partial<AgentBridge>
    | undefined;
  if (!candidate || typeof candidate.login !== 'function') {
    return null;
  }
  return candidate as AgentBridge;
}

export class AgentRtcClient {
  private peer: RTCPeerConnection | null = null;
  private sessionId: string | null = null;
  private offerGeneration = 0;
  private answerAppliedGeneration = 0;
  private addedRemoteIceCount = 0;
  private localOfferPublished = false;
  private queuedLocalIce: WebRtcIceCandidate[] = [];
  private connected = false;
  private syncingPeer: RTCPeerConnection | null = null;
  private lastRenegotiateAt = 0;

  constructor(
    private readonly bridge: AgentBridge,
    private readonly onConnectionChange: (connected: boolean) => void,
  ) {}

  get isConnected(): boolean {
    return this.connected;
  }

  async start(sessionId: string, stream: MediaStream): Promise<void> {
    this.stop();
    this.sessionId = sessionId;
    const peer = new RTCPeerConnection(RTC_CONFIG);
    this.peer = peer;
    this.addedRemoteIceCount = 0;
    this.localOfferPublished = false;
    this.queuedLocalIce = [];

    for (const track of stream.getTracks()) {
      if (track.kind === 'video') track.contentHint = 'motion';
      peer.addTrack(track, stream);
    }

    peer.onicecandidate = (event) => {
      if (!event.candidate || this.peer !== peer || !this.sessionId) return;
      const serialized = event.candidate.toJSON();
      if (typeof serialized.candidate !== 'string') return;
      const candidate: WebRtcIceCandidate = {
        candidate: serialized.candidate,
        sdpMid: serialized.sdpMid,
        sdpMLineIndex: serialized.sdpMLineIndex,
      };
      if (!this.localOfferPublished) {
        this.queuedLocalIce.push(candidate);
        return;
      }
      void this.bridge
        .exchangeSignal(this.sessionId, { iceCandidate: candidate, offerGeneration: this.offerGeneration })
        .catch((error: unknown) => this.reportError(peer, error));
    };

    peer.onconnectionstatechange = () => {
      if (this.peer !== peer) return;
      const connected = peer.connectionState === 'connected';
      if (connected === this.connected) return;
      this.connected = connected;
      this.onConnectionChange(connected);
      if (this.sessionId && this.localOfferPublished) {
        void this.bridge
          .exchangeSignal(this.sessionId, { p2pConnected: connected, offerGeneration: this.offerGeneration })
          .catch((error: unknown) => this.reportError(peer, error));
      }
    };

    peer.ontrack = (event) => {
      if (this.peer !== peer) return;
      const remoteVideo = document.querySelector<HTMLVideoElement>(
        '#remote-preview',
      );
      if (remoteVideo && event.streams[0]) {
        remoteVideo.srcObject = event.streams[0];
      }
    };

    await this.publishOffer(peer);
  }

  async sync(signal: WebRtcSignal): Promise<void> {
    const peer = this.peer;
    if (!peer || this.syncingPeer === peer || !this.localOfferPublished) return;
    // Ignore a poll snapshot taken before the current offer reached the server.
    if (signal.offerGeneration !== this.offerGeneration) return;
    this.syncingPeer = peer;
    try {
      if (
        signal.renegotiateRequested &&
        Date.now() - this.lastRenegotiateAt > 1_000
      ) {
        this.lastRenegotiateAt = Date.now();
        await this.publishOffer(peer);
        return;
      }

      if (
        signal.sdpAnswer &&
        signal.offerGeneration !== this.answerAppliedGeneration &&
        peer.signalingState === 'have-local-offer'
      ) {
        await peer.setRemoteDescription(
          new RTCSessionDescription(signal.sdpAnswer),
        );
        if (this.peer !== peer) return;
        this.answerAppliedGeneration = signal.offerGeneration;
      }

      if (peer.remoteDescription) {
        while (
          this.peer === peer &&
          this.addedRemoteIceCount < signal.technicianIceCandidates.length
        ) {
          const candidate =
            signal.technicianIceCandidates[this.addedRemoteIceCount];
          this.addedRemoteIceCount += 1;
          if (candidate?.candidate) {
            await peer.addIceCandidate(new RTCIceCandidate(candidate));
          }
        }
      }
    } catch (error) {
      this.reportError(peer, error);
    } finally {
      if (this.syncingPeer === peer) this.syncingPeer = null;
    }
  }

  stop(): void {
    const peer = this.peer;
    this.peer = null;
    this.sessionId = null;
    this.offerGeneration = 0;
    this.lastRenegotiateAt = 0;
    this.queuedLocalIce = [];
    this.localOfferPublished = false;
    this.addedRemoteIceCount = 0;
    this.answerAppliedGeneration = 0;
    this.connected = false;
    this.onConnectionChange(false);
    if (peer) {
      peer.onicecandidate = null;
      peer.onconnectionstatechange = null;
      peer.ontrack = null;
      peer.close();
    }
    const remoteVideo = document.querySelector<HTMLVideoElement>(
      '#remote-preview',
    );
    if (remoteVideo) remoteVideo.srcObject = null;
  }

  private async publishOffer(peer: RTCPeerConnection): Promise<void> {
    const sessionId = this.sessionId;
    if (!sessionId || this.peer !== peer) return;
    this.localOfferPublished = false;
    this.addedRemoteIceCount = 0;
    const offer = await peer.createOffer();
    if (this.peer !== peer || this.sessionId !== sessionId) return;
    await peer.setLocalDescription(offer);
    if (this.peer !== peer || this.sessionId !== sessionId) return;
    if (!offer.sdp) throw new Error('Không tạo được WebRTC Offer.');

    const signal = await this.bridge.exchangeSignal(sessionId, {
      sdpOffer: { type: 'offer', sdp: offer.sdp },
    });
    if (this.peer !== peer || this.sessionId !== sessionId) return;
    this.offerGeneration = signal.offerGeneration;
    this.localOfferPublished = true;

    const queued = this.queuedLocalIce;
    this.queuedLocalIce = [];
    for (const iceCandidate of queued) {
      if (this.peer !== peer || this.sessionId !== sessionId) return;
      await this.bridge.exchangeSignal(sessionId, {
        iceCandidate,
        offerGeneration: this.offerGeneration,
      });
    }
  }

  private reportError(peer: RTCPeerConnection, error: unknown): void {
    if (this.peer !== peer) return;
    window.dispatchEvent(
      new CustomEvent('agent:rtc-error', {
        detail:
          error instanceof Error ? error.message : 'Lỗi trao đổi tín hiệu WebRTC.',
      }),
    );
  }
}

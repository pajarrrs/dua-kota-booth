import { MqttWssClient } from './mqttWssClient';
import type { CityProfile, NaturalFilterId, PaperToneId, StripLayoutId } from '../domain/types';

export type LiveConnectionState = 'disconnected' | 'connecting' | 'waiting' | 'connected' | 'error';

export interface RoomConfigSync {
  layoutId: StripLayoutId;
  paperToneId: PaperToneId;
  filterId: NaturalFilterId;
  seamlessCenter: boolean;
}

export interface RoomCallbacks {
  onConnectionChange: (state: LiveConnectionState, info?: string) => void;
  onRemoteStream: (stream: MediaStream | null) => void;
  onPartnerPreview: (dataUrl: string | null) => void;
  onPartnerProfile: (city: CityProfile) => void;
  onConfigSync: (config: RoomConfigSync) => void;
  onSyncedCountdown: (targetTimestamp: number, frameIndex: number | 'all') => void;
  onPartnerCapturedFrame: (frameIndex: number, dataUrl: string) => void;
  onPartnerRetake: (frameIndex: number) => void;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const WSS_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

function sanitizeRoomCode(rawCode: string): string {
  return rawCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 20);
}

function makeShortId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 10);
  }
  return Math.random().toString(36).slice(2, 12);
}

function shouldTryLocalWebSocket(): boolean {
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export class LiveRoomClient {
  private ws: WebSocket | null = null;
  private mqtt: MqttWssClient | null = null;
  private pc: RTCPeerConnection | null = null;
  private transport: 'none' | 'ws' | 'mqtt' = 'none';
  private roomTopic = '';
  private roomCode = '';
  private clientId = makeShortId();
  private partnerClientId: string | null = null;
  private lastPartnerSeenAt = 0;
  private heartbeatTimer: number | null = null;
  private previewTimer: number | null = null;
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewVideo: HTMLVideoElement | null = null;
  private hasRemoteStream = false;
  private localStream: MediaStream | null = null;
  private localCity: CityProfile = { label: 'Jakarta', timeZone: 'Asia/Jakarta' };
  private disconnectedByUser = false;
  private callbacks: RoomCallbacks;

  constructor(callbacks: RoomCallbacks) {
    this.callbacks = callbacks;
  }

  connect(roomCode: string, localCity: CityProfile, localStream: MediaStream | null) {
    this.disconnect();
    this.disconnectedByUser = false;

    const cleanCode = sanitizeRoomCode(roomCode);
    if (!cleanCode) {
      this.callbacks.onConnectionChange('error', 'Masukkan kode ruang terlebih dahulu.');
      return;
    }

    this.roomCode = cleanCode;
    this.roomTopic = `duakota/v2/room/${cleanCode}`;
    this.clientId = makeShortId();
    this.partnerClientId = null;
    this.lastPartnerSeenAt = 0;
    this.localStream = localStream;
    this.localCity = localCity;
    this.callbacks.onConnectionChange('connecting', 'Menghubungkan ke ruang...');

    if (shouldTryLocalWebSocket()) {
      this.connectViaLocalWebSocket(cleanCode);
    } else {
      this.connectViaMqttWss(cleanCode);
    }
  }

  private connectViaLocalWebSocket(cleanCode: string) {
    this.transport = 'ws';
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    let joined = false;
    const fallbackTimer = window.setTimeout(() => {
      if (!joined && !this.disconnectedByUser) {
        ws.close();
        this.ws = null;
        this.connectViaMqttWss(cleanCode);
      }
    }, 1500);

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'join-room',
          roomCode: cleanCode,
          profile: { city: this.localCity },
        })
      );
    };

    ws.onerror = () => {
      window.clearTimeout(fallbackTimer);
      if (!joined && !this.disconnectedByUser) {
        this.ws = null;
        this.connectViaMqttWss(cleanCode);
      }
    };

    ws.onclose = () => {
      window.clearTimeout(fallbackTimer);
      if (this.transport === 'ws' && joined && !this.disconnectedByUser) {
        this.closePeerConnection();
        this.callbacks.onConnectionChange('disconnected');
      }
    };

    ws.onmessage = async (event) => {
      let msg: Record<string, any>;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'room-joined') {
        joined = true;
        window.clearTimeout(fallbackTimer);
      }

      await this.handleWsMessage(msg);
    };
  }

  private connectViaMqttWss(cleanCode: string) {
    if (this.disconnectedByUser) return;
    this.transport = 'mqtt';

    const client = new MqttWssClient({
      urls: WSS_BROKERS,
      clientId: `duakota-${this.clientId}`,
      topic: this.roomTopic,
      connectTimeoutMs: 5000,
      onReady: () => {
        if (this.disconnectedByUser) return;
        this.callbacks.onConnectionChange(
          'waiting',
          `Menunggu pasangan masuk kode ${cleanCode}`
        );
        this.publishMqtt({
          type: 'hello',
          from: this.clientId,
          profile: { city: this.localCity },
        });
        this.startMqttLoops();
      },
      onMessage: (_topic, rawPayload) => {
        if (this.disconnectedByUser) return;
        let msg: Record<string, any>;
        try {
          msg = JSON.parse(rawPayload);
        } catch {
          return;
        }
        if (!msg || msg.from === this.clientId) return;
        if (msg.target && msg.target !== this.clientId) return;
        void this.handleMqttMessage(msg);
      },
      onError: (reason) => {
        if (this.disconnectedByUser) return;
        this.stopMqttLoops();
        this.closePeerConnection();
        this.callbacks.onConnectionChange('error', reason);
      },
    });

    this.mqtt = client;
    client.connect();
  }

  private startMqttLoops() {
    this.stopMqttLoops();

    this.heartbeatTimer = window.setInterval(() => {
      if (this.disconnectedByUser || this.transport !== 'mqtt') return;
      this.publishMqtt({
        type: 'ping',
        from: this.clientId,
        profile: { city: this.localCity },
      });

      // Detect stale partner if no ping/message received for 14 seconds
      if (
        this.partnerClientId &&
        this.lastPartnerSeenAt > 0 &&
        Date.now() - this.lastPartnerSeenAt > 14000
      ) {
        this.handlePartnerLeft();
      }
    }, 3500);

    // Send lightweight camera preview over WSS whenever connected and WebRTC stream is not yet live
    this.previewTimer = window.setInterval(() => {
      if (
        this.disconnectedByUser ||
        this.transport !== 'mqtt' ||
        !this.partnerClientId ||
        !this.localStream ||
        this.hasRemoteStream
      ) {
        return;
      }
      const previewUrl = this.grabTinyPreviewFrame(this.localStream);
      if (previewUrl) {
        this.publishMqtt({
          type: 'sync-preview',
          from: this.clientId,
          target: this.partnerClientId,
          dataUrl: previewUrl,
        });
      }
    }, 650);
  }

  private stopMqttLoops() {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.previewTimer !== null) {
      window.clearInterval(this.previewTimer);
      this.previewTimer = null;
    }
    if (this.previewVideo) {
      this.previewVideo.srcObject = null;
      this.previewVideo = null;
    }
  }

  private grabTinyPreviewFrame(stream: MediaStream): string | null {
    const track = stream.getVideoTracks()[0];
    if (!track || track.readyState !== 'live') return null;

    if (!this.previewVideo) {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      void video.play().catch(() => {});
      this.previewVideo = video;
      return null;
    }

    if (this.previewVideo.srcObject !== stream) {
      this.previewVideo.srcObject = stream;
      void this.previewVideo.play().catch(() => {});
      return null;
    }

    if (this.previewVideo.readyState < 2 || this.previewVideo.videoWidth === 0) {
      return null;
    }

    if (!this.previewCanvas) {
      this.previewCanvas = document.createElement('canvas');
    }
    const targetW = 240;
    const ratio = this.previewVideo.videoHeight / Math.max(1, this.previewVideo.videoWidth);
    const targetH = Math.max(120, Math.round(targetW * ratio));
    this.previewCanvas.width = targetW;
    this.previewCanvas.height = targetH;

    const ctx = this.previewCanvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(this.previewVideo, 0, 0, targetW, targetH);
    return this.previewCanvas.toDataURL('image/jpeg', 0.62);
  }

  private async handleMqttMessage(msg: Record<string, any>) {
    const senderId = typeof msg.from === 'string' ? msg.from : null;

    if (this.partnerClientId && senderId && senderId !== this.partnerClientId) {
      if (msg.type === 'hello') {
        this.publishMqtt({
          type: 'room-full',
          from: this.clientId,
          target: senderId,
          error: 'Ruang sudah terisi dua orang.',
        });
      }
      return;
    }

    if (senderId && senderId === this.partnerClientId) {
      this.lastPartnerSeenAt = Date.now();
    }

    switch (msg.type) {
      case 'room-full': {
        this.disconnect();
        this.callbacks.onConnectionChange(
          'error',
          String(msg.error || 'Ruang sudah terisi dua orang.')
        );
        break;
      }

      case 'hello': {
        if (!senderId) return;
        const isNewPartner = this.partnerClientId !== senderId;
        this.partnerClientId = senderId;
        this.lastPartnerSeenAt = Date.now();

        if (msg.profile?.city) {
          this.callbacks.onPartnerProfile(msg.profile.city);
        }

        this.publishMqtt({
          type: 'welcome',
          from: this.clientId,
          target: senderId,
          profile: { city: this.localCity },
        });

        this.callbacks.onConnectionChange('connected');

        if (isNewPartner) {
          const shouldOffer = this.clientId < senderId;
          await this.setupPeerConnection(shouldOffer);
        }
        break;
      }

      case 'welcome': {
        if (!senderId) return;
        const isNewPartner = this.partnerClientId !== senderId;
        this.partnerClientId = senderId;
        this.lastPartnerSeenAt = Date.now();

        if (msg.profile?.city) {
          this.callbacks.onPartnerProfile(msg.profile.city);
        }

        this.callbacks.onConnectionChange('connected');

        if (isNewPartner) {
          const shouldOffer = this.clientId < senderId;
          await this.setupPeerConnection(shouldOffer);
        }
        break;
      }

      case 'ping': {
        if (senderId && !this.partnerClientId) {
          this.partnerClientId = senderId;
          this.lastPartnerSeenAt = Date.now();
          if (msg.profile?.city) {
            this.callbacks.onPartnerProfile(msg.profile.city);
          }
          this.publishMqtt({
            type: 'welcome',
            from: this.clientId,
            target: senderId,
            profile: { city: this.localCity },
          });
          this.callbacks.onConnectionChange('connected');
          await this.setupPeerConnection(this.clientId < senderId);
        }
        break;
      }

      case 'bye': {
        this.handlePartnerLeft();
        break;
      }

      case 'sync-preview': {
        if (typeof msg.dataUrl === 'string' && !this.hasRemoteStream) {
          this.callbacks.onPartnerPreview(msg.dataUrl);
        }
        break;
      }

      default:
        await this.handleSharedSignalMessage(msg);
        break;
    }
  }

  private handlePartnerLeft() {
    this.partnerClientId = null;
    this.lastPartnerSeenAt = 0;
    this.hasRemoteStream = false;
    this.closePeerConnection();
    this.callbacks.onRemoteStream(null);
    this.callbacks.onPartnerPreview(null);
    this.callbacks.onConnectionChange(
      'waiting',
      `Pasangan keluar. Menunggu masuk kode ${this.roomCode}`
    );
  }

  private async handleWsMessage(msg: Record<string, any>) {
    switch (msg.type) {
      case 'room-error':
        this.callbacks.onConnectionChange('error', String(msg.error || 'Gagal masuk ruang.'));
        break;

      case 'room-joined': {
        const existing = Array.isArray(msg.existingPeers) ? msg.existingPeers : [];
        if (existing.length > 0) {
          const partner = existing[0];
          this.partnerClientId = partner.peerId;
          if (partner.profile?.city) {
            this.callbacks.onPartnerProfile(partner.profile.city);
          }
          this.callbacks.onConnectionChange('connected');
          await this.setupPeerConnection(true);
        } else {
          this.callbacks.onConnectionChange(
            'waiting',
            `Menunggu pasangan masuk kode ${this.roomCode}`
          );
        }
        break;
      }

      case 'peer-joined': {
        this.partnerClientId = msg.peerId || 'ws-peer';
        if (msg.profile?.city) {
          this.callbacks.onPartnerProfile(msg.profile.city);
        }
        this.callbacks.onConnectionChange('connected');
        await this.setupPeerConnection(false);
        break;
      }

      case 'peer-left': {
        this.handlePartnerLeft();
        break;
      }

      default:
        await this.handleSharedSignalMessage(msg);
        break;
    }
  }

  private async handleSharedSignalMessage(msg: Record<string, any>) {
    switch (msg.type) {
      case 'peer-profile':
      case 'sync-profile': {
        if (msg.profile?.city) {
          this.callbacks.onPartnerProfile(msg.profile.city);
        }
        break;
      }

      case 'rtc-offer': {
        if (msg.sdp) {
          await this.handleOffer(msg.sdp);
        }
        break;
      }

      case 'rtc-answer': {
        if (this.pc && msg.sdp) {
          await this.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp)).catch(() => {});
        }
        break;
      }

      case 'rtc-ice': {
        if (this.pc && msg.candidate) {
          await this.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
        }
        break;
      }

      case 'sync-config': {
        if (msg.config) {
          this.callbacks.onConfigSync(msg.config);
        }
        break;
      }

      case 'sync-countdown': {
        if (typeof msg.targetTimestamp === 'number') {
          this.callbacks.onSyncedCountdown(msg.targetTimestamp, msg.frameIndex ?? 'all');
        }
        break;
      }

      case 'sync-frame': {
        if (typeof msg.frameIndex === 'number' && typeof msg.dataUrl === 'string') {
          this.callbacks.onPartnerCapturedFrame(msg.frameIndex, msg.dataUrl);
        }
        break;
      }

      case 'sync-retake': {
        if (typeof msg.frameIndex === 'number') {
          this.callbacks.onPartnerRetake(msg.frameIndex);
        }
        break;
      }

      default:
        break;
    }
  }

  async attachLocalStream(stream: MediaStream | null) {
    this.localStream = stream;
    if (!stream || !this.pc) return;

    const senders = this.pc.getSenders();
    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) return;

    const videoSender = senders.find((s) => s.track?.kind === 'video');
    if (videoSender) {
      await videoSender.replaceTrack(videoTrack);
    } else {
      this.pc.addTrack(videoTrack, stream);
      if (this.pc.signalingState === 'stable') {
        const offer = await this.pc.createOffer();
        await this.pc.setLocalDescription(offer);
        this.send({ type: 'rtc-offer', sdp: offer });
      }
    }
  }

  sendProfile(city: CityProfile) {
    this.localCity = city;
    this.send({ type: 'sync-profile', profile: { city } });
  }

  sendConfig(config: RoomConfigSync) {
    this.send({ type: 'sync-config', config });
  }

  sendCountdown(targetTimestamp: number, frameIndex: number | 'all') {
    this.send({ type: 'sync-countdown', targetTimestamp, frameIndex });
  }

  sendCapturedFrame(frameIndex: number, dataUrl: string) {
    this.send({ type: 'sync-frame', frameIndex, dataUrl });
  }

  sendRetake(frameIndex: number) {
    this.send({ type: 'sync-retake', frameIndex });
  }

  disconnect() {
    this.disconnectedByUser = true;
    this.stopMqttLoops();

    if (this.transport === 'mqtt' && this.mqtt) {
      this.publishMqtt({ type: 'bye', from: this.clientId });
      this.mqtt.close();
      this.mqtt = null;
    }

    this.closePeerConnection();
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'leave-room' }));
      }
      this.ws.close();
      this.ws = null;
    }

    this.transport = 'none';
    this.partnerClientId = null;
    this.hasRemoteStream = false;
    this.callbacks.onRemoteStream(null);
    this.callbacks.onPartnerPreview(null);
    this.callbacks.onConnectionChange('disconnected');
  }

  private publishMqtt(payload: Record<string, unknown>) {
    if (!this.mqtt || !this.roomTopic) return;
    this.mqtt.publish(this.roomTopic, JSON.stringify(payload));
  }

  private send(payload: Record<string, unknown>) {
    if (this.transport === 'mqtt') {
      this.publishMqtt({
        ...payload,
        from: this.clientId,
        ...(this.partnerClientId ? { target: this.partnerClientId } : {}),
      });
      return;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private async setupPeerConnection(shouldCreateOffer: boolean) {
    this.closePeerConnection();
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.ontrack = (event) => {
      const [remoteStream] = event.streams;
      if (remoteStream) {
        this.hasRemoteStream = true;
        this.callbacks.onPartnerPreview(null);
        this.callbacks.onRemoteStream(remoteStream);
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.send({ type: 'rtc-ice', candidate: event.candidate.toJSON() });
      }
    };

    if (shouldCreateOffer) {
      const offer = await pc.createOffer({ offerToReceiveVideo: true });
      await pc.setLocalDescription(offer);
      this.send({ type: 'rtc-offer', sdp: offer });
    }
  }

  private async handleOffer(sdp: RTCSessionDescriptionInit) {
    if (!this.pc) {
      await this.setupPeerConnection(false);
    }
    if (!this.pc) return;
    await this.pc.setRemoteDescription(new RTCSessionDescription(sdp));
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    this.send({ type: 'rtc-answer', sdp: answer });
  }

  private closePeerConnection() {
    this.hasRemoteStream = false;
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
  }
}

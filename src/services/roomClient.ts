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
  onPartnerProfile: (city: CityProfile) => void;
  onConfigSync: (config: RoomConfigSync) => void;
  onSyncedCountdown: (targetTimestamp: number, frameIndex: number | 'all') => void;
  onPartnerCapturedFrame: (frameIndex: number, dataUrl: string) => void;
  onPartnerRetake: (frameIndex: number) => void;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export class LiveRoomClient {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private peerId: string | null = null;
  private isInitiator = false;
  private callbacks: RoomCallbacks;

  constructor(callbacks: RoomCallbacks) {
    this.callbacks = callbacks;
  }

  connect(roomCode: string, localCity: CityProfile, localStream: MediaStream | null) {
    this.disconnect();
    this.localStream = localStream;
    this.callbacks.onConnectionChange('connecting');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'join-room',
          roomCode,
          profile: { city: localCity },
        })
      );
    };

    ws.onerror = () => {
      this.callbacks.onConnectionChange(
        'error',
        'Server ruang live tidak terjangkau. Gunakan mode Solo atau Kirim Giliran.'
      );
    };

    ws.onclose = () => {
      this.closePeerConnection();
      this.callbacks.onConnectionChange('disconnected');
    };

    ws.onmessage = async (event) => {
      let msg: Record<string, any>;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      switch (msg.type) {
        case 'room-error':
          this.callbacks.onConnectionChange('error', String(msg.error || 'Gagal masuk ruang.'));
          break;

        case 'room-joined': {
          this.peerId = msg.peerId;
          const existing = Array.isArray(msg.existingPeers) ? msg.existingPeers : [];
          if (existing.length > 0) {
            const partner = existing[0];
            if (partner.profile?.city) {
              this.callbacks.onPartnerProfile(partner.profile.city);
            }
            this.isInitiator = true;
            this.callbacks.onConnectionChange('connected');
            await this.setupPeerConnection(true);
          } else {
            this.isInitiator = false;
            this.callbacks.onConnectionChange('waiting');
          }
          break;
        }

        case 'peer-joined': {
          if (msg.profile?.city) {
            this.callbacks.onPartnerProfile(msg.profile.city);
          }
          this.callbacks.onConnectionChange('connected');
          await this.setupPeerConnection(false);
          break;
        }

        case 'peer-left': {
          this.closePeerConnection();
          this.callbacks.onRemoteStream(null);
          this.callbacks.onConnectionChange('waiting');
          break;
        }

        case 'peer-profile': {
          if (msg.profile?.city) {
            this.callbacks.onPartnerProfile(msg.profile.city);
          }
          break;
        }

        case 'rtc-offer': {
          await this.handleOffer(msg.sdp);
          break;
        }

        case 'rtc-answer': {
          if (this.pc && msg.sdp) {
            await this.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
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
    };
  }

  async attachLocalStream(stream: MediaStream | null) {
    this.localStream = stream;
    if (!this.pc || !stream) return;

    const senders = this.pc.getSenders();
    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) return;

    const videoSender = senders.find((s) => s.track?.kind === 'video');
    if (videoSender) {
      await videoSender.replaceTrack(videoTrack);
    } else {
      this.pc.addTrack(videoTrack, stream);
      if (this.isInitiator || this.pc.signalingState === 'stable') {
        const offer = await this.pc.createOffer();
        await this.pc.setLocalDescription(offer);
        this.send({ type: 'rtc-offer', sdp: offer });
      }
    }
  }

  sendProfile(city: CityProfile) {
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
    this.closePeerConnection();
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'leave-room' }));
      }
      this.ws.close();
      this.ws = null;
    }
    this.peerId = null;
    this.callbacks.onRemoteStream(null);
  }

  getPeerId() {
    return this.peerId;
  }

  private send(payload: Record<string, unknown>) {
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
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
  }
}

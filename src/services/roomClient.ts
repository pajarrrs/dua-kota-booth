import Peer, { type DataConnection, type MediaConnection } from 'peerjs';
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

function sanitizeRoomCode(rawCode: string): string {
  return rawCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 20);
}

function shouldTryLocalWebSocket(): boolean {
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export class LiveRoomClient {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private peer: Peer | null = null;
  private dataConn: DataConnection | null = null;
  private mediaCall: MediaConnection | null = null;
  private remotePeerId: string | null = null;
  private transport: 'none' | 'ws' | 'peerjs' = 'none';
  private localStream: MediaStream | null = null;
  private localCity: CityProfile = { label: 'Jakarta', timeZone: 'Asia/Jakarta' };
  private peerId: string | null = null;
  private isInitiator = false;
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

    this.localStream = localStream;
    this.localCity = localCity;
    this.callbacks.onConnectionChange('connecting', 'Menghubungkan ke ruang...');

    if (shouldTryLocalWebSocket()) {
      this.connectViaWebSocket(cleanCode);
    } else {
      this.connectViaPeerJs(cleanCode);
    }
  }

  private connectViaWebSocket(cleanCode: string) {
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
        this.connectViaPeerJs(cleanCode);
      }
    }, 1800);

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
        this.connectViaPeerJs(cleanCode);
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

      await this.handleIncomingMessage(msg);
    };
  }

  private connectViaPeerJs(cleanCode: string) {
    if (this.disconnectedByUser) return;
    this.transport = 'peerjs';

    const hostPeerId = `duakota-v1-${cleanCode.toLowerCase()}-host`;
    const hostPeer = new Peer(hostPeerId, {
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = hostPeer;

    hostPeer.on('open', (id) => {
      if (this.disconnectedByUser) return;
      this.peerId = id;
      this.callbacks.onConnectionChange(
        'waiting',
        `Menunggu pasangan masuk kode ${cleanCode}`
      );
    });

    hostPeer.on('connection', (conn) => {
      if (this.dataConn && this.dataConn.open) {
        conn.on('open', () => {
          conn.send({ type: 'room-error', error: 'Ruang sudah terisi dua orang.' });
          window.setTimeout(() => conn.close(), 100);
        });
        return;
      }

      this.remotePeerId = conn.peer;
      this.bindPeerDataConnection(conn, hostPeer, false);
    });

    hostPeer.on('call', (call) => {
      this.bindIncomingPeerCall(call);
    });

    hostPeer.on('error', (err) => {
      if (this.disconnectedByUser) return;

      if (err.type === 'unavailable-id') {
        // Host already exists in this room -> connect as guest
        hostPeer.destroy();
        this.connectAsPeerJsGuest(hostPeerId);
        return;
      }

      this.callbacks.onConnectionChange(
        'error',
        'Gagal terhubung ke jaringan ruang live. Periksa koneksi internet.'
      );
    });
  }

  private connectAsPeerJsGuest(hostPeerId: string) {
    if (this.disconnectedByUser) return;

    const guestPeer = new Peer({
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = guestPeer;
    this.remotePeerId = hostPeerId;

    guestPeer.on('open', (id) => {
      if (this.disconnectedByUser) return;
      this.peerId = id;
      const conn = guestPeer.connect(hostPeerId, { reliable: true });
      this.bindPeerDataConnection(conn, guestPeer, true);
    });

    guestPeer.on('call', (call) => {
      this.bindIncomingPeerCall(call);
    });

    guestPeer.on('error', (err) => {
      if (this.disconnectedByUser) return;
      if (err.type === 'peer-unavailable') {
        this.callbacks.onConnectionChange(
          'error',
          'Ruang tidak ditemukan atau host baru saja keluar. Coba masuk ulang.'
        );
        return;
      }
      this.callbacks.onConnectionChange(
        'error',
        'Koneksi ruang live terganggu. Coba gabung kembali.'
      );
    });
  }

  private bindPeerDataConnection(conn: DataConnection, peerInstance: Peer, isGuest: boolean) {
    this.dataConn = conn;

    conn.on('open', () => {
      if (this.disconnectedByUser) return;
      this.callbacks.onConnectionChange('connected');
      conn.send({ type: 'sync-profile', profile: { city: this.localCity } });

      if (isGuest && this.localStream && this.remotePeerId) {
        const call = peerInstance.call(this.remotePeerId, this.localStream);
        this.bindOutgoingPeerCall(call);
      }
    });

    conn.on('data', (rawData) => {
      if (!rawData || typeof rawData !== 'object') return;
      void this.handleIncomingMessage(rawData as Record<string, any>);
    });

    conn.on('close', () => {
      if (this.disconnectedByUser) return;
      this.dataConn = null;
      this.mediaCall?.close();
      this.mediaCall = null;
      this.callbacks.onRemoteStream(null);
      if (isGuest) {
        this.callbacks.onConnectionChange('disconnected', 'Pasangan meninggalkan ruang.');
      } else {
        this.callbacks.onConnectionChange('waiting', 'Pasangan keluar. Menunggu masuk kembali.');
      }
    });
  }

  private bindIncomingPeerCall(call: MediaConnection) {
    this.mediaCall?.close();
    this.mediaCall = call;
    call.answer(this.localStream ?? undefined);
    call.on('stream', (remote) => {
      this.callbacks.onRemoteStream(remote);
    });
    call.on('close', () => {
      this.callbacks.onRemoteStream(null);
    });
  }

  private bindOutgoingPeerCall(call: MediaConnection) {
    this.mediaCall?.close();
    this.mediaCall = call;
    call.on('stream', (remote) => {
      this.callbacks.onRemoteStream(remote);
    });
    call.on('close', () => {
      this.callbacks.onRemoteStream(null);
    });
  }

  private async handleIncomingMessage(msg: Record<string, any>) {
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

      case 'peer-profile':
      case 'sync-profile': {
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
  }

  async attachLocalStream(stream: MediaStream | null) {
    this.localStream = stream;
    if (!stream) return;

    if (this.transport === 'peerjs' && this.peer && this.remotePeerId && this.dataConn?.open) {
      const call = this.peer.call(this.remotePeerId, stream);
      this.bindOutgoingPeerCall(call);
      return;
    }

    if (!this.pc) return;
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
    this.closePeerConnection();

    if (this.mediaCall) {
      this.mediaCall.close();
      this.mediaCall = null;
    }
    if (this.dataConn) {
      this.dataConn.close();
      this.dataConn = null;
    }
    if (this.peer) {
      this.peer.destroy();
      this.peer = null;
    }
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'leave-room' }));
      }
      this.ws.close();
      this.ws = null;
    }

    this.transport = 'none';
    this.remotePeerId = null;
    this.peerId = null;
    this.callbacks.onRemoteStream(null);
    this.callbacks.onConnectionChange('disconnected');
  }

  getPeerId() {
    return this.peerId;
  }

  private send(payload: Record<string, unknown>) {
    if (this.transport === 'peerjs') {
      if (this.dataConn && this.dataConn.open) {
        this.dataConn.send(payload);
      }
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

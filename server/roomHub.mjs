import { randomBytes } from 'node:crypto';

const MAX_ROOM_SIZE = 2;

export function normalizeRoomCode(rawCode) {
  if (typeof rawCode !== 'string') return '';
  return rawCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 20);
}

export function createRoomHub() {
  /** @type {Map<string, Map<string, { id: string, socket: any, profile: Record<string, unknown> }>>} */
  const rooms = new Map();

  function getRoomPeers(roomCode) {
    return rooms.get(roomCode);
  }

  function joinRoom(socket, rawCode, profile = {}) {
    const roomCode = normalizeRoomCode(rawCode);
    if (!roomCode) {
      return { ok: false, error: 'Kode ruang tidak valid.' };
    }

    leaveCurrentRoom(socket);

    let peers = rooms.get(roomCode);
    if (!peers) {
      peers = new Map();
      rooms.set(roomCode, peers);
    }

    if (peers.size >= MAX_ROOM_SIZE) {
      return { ok: false, error: 'Ruang sudah terisi dua orang.' };
    }

    const peerId = randomBytes(4).toString('hex');
    socket._roomCode = roomCode;
    socket._peerId = peerId;

    const existingPeers = Array.from(peers.values()).map((entry) => ({
      peerId: entry.id,
      profile: entry.profile,
    }));

    peers.set(peerId, { id: peerId, socket, profile });

    return {
      ok: true,
      roomCode,
      peerId,
      existingPeers,
    };
  }

  function leaveCurrentRoom(socket) {
    const roomCode = socket._roomCode;
    const peerId = socket._peerId;
    if (!roomCode || !peerId) return null;

    const peers = rooms.get(roomCode);
    if (!peers) return null;

    peers.delete(peerId);
    delete socket._roomCode;
    delete socket._peerId;

    if (peers.size === 0) {
      rooms.delete(roomCode);
    }

    return { roomCode, peerId, remainingPeers: Array.from(peers.values()) };
  }

  function broadcastToRoom(senderSocket, payload, includeSelf = false) {
    const roomCode = senderSocket._roomCode;
    if (!roomCode) return 0;

    const peers = rooms.get(roomCode);
    if (!peers) return 0;

    const serialized = JSON.stringify(payload);
    let sent = 0;

    for (const entry of peers.values()) {
      if (!includeSelf && entry.id === senderSocket._peerId) continue;
      if (entry.socket.readyState === 1) {
        entry.socket.send(serialized);
        sent += 1;
      }
    }

    return sent;
  }

  function updatePeerProfile(socket, profile) {
    const roomCode = socket._roomCode;
    const peerId = socket._peerId;
    if (!roomCode || !peerId) return;
    const peers = rooms.get(roomCode);
    const peer = peers?.get(peerId);
    if (peer) {
      peer.profile = { ...peer.profile, ...profile };
    }
  }

  return {
    joinRoom,
    leaveCurrentRoom,
    broadcastToRoom,
    updatePeerProfile,
    getRoomPeers,
  };
}

export function normalizeRoomCode(rawCode: string): string;

export function createRoomHub(): {
  joinRoom(
    socket: { readyState: number; send: (data: string) => void },
    rawCode: string,
    profile?: Record<string, unknown>
  ): {
    ok: boolean;
    error?: string;
    roomCode?: string;
    peerId?: string;
    existingPeers?: Array<{ peerId: string; profile: Record<string, unknown> }>;
  };
  leaveCurrentRoom(socket: unknown): {
    roomCode: string;
    peerId: string;
    remainingPeers: Array<{ id: string }>;
  } | null;
};

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { createBoothServer } from '../server/index.mjs';

let server: ReturnType<typeof createBoothServer>;
let baseUrl = '';
let wsUrl = '';

beforeAll(async () => {
  server = createBoothServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('Dua Kota HTTP & WebSocket server', () => {
  it('responds ok on health endpoint and persists async turn sessions', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean };
    expect(health.ok).toBe(true);

    const createRes = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        layoutId: 'strip-4',
        paperToneId: 'kertas-hangat',
        filterId: 'cahaya-pagi',
        seamlessCenter: false,
        note: 'Malam minggu dari jauh',
        senderCity: { label: 'Jakarta', timeZone: 'Asia/Jakarta' },
        frames: ['data:image/jpeg;base64,/9j/4AAQ', null, null, null],
      }),
    });

    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string };
    expect(created.id).toBeTruthy();

    const getRes = await fetch(`${baseUrl}/api/sessions/${created.id}`);
    expect(getRes.status).toBe(200);
    const loaded = (await getRes.json()) as { note: string; senderCity: { label: string } };
    expect(loaded.note).toBe('Malam minggu dari jauh');
    expect(loaded.senderCity.label).toBe('Jakarta');
  });

  it('connects two peers in a live room and relays synced countdown and frames', async () => {
    const ws1 = new WebSocket(`${wsUrl}`);
    const ws2 = new WebSocket(`${wsUrl}`);

    await Promise.all([
      new Promise<void>((resolve) => ws1.once('open', resolve)),
      new Promise<void>((resolve) => ws2.once('open', resolve)),
    ]);

    const peer1Messages: any[] = [];
    const peer2Messages: any[] = [];

    ws1.on('message', (data) => peer1Messages.push(JSON.parse(data.toString())));
    ws2.on('message', (data) => peer2Messages.push(JSON.parse(data.toString())));

    ws1.send(
      JSON.stringify({
        type: 'join-room',
        roomCode: 'SENJA-99',
        profile: { city: { label: 'Jakarta', timeZone: 'Asia/Jakarta' } },
      })
    );

    await new Promise((r) => setTimeout(r, 40));

    ws2.send(
      JSON.stringify({
        type: 'join-room',
        roomCode: 'SENJA-99',
        profile: { city: { label: 'Tokyo', timeZone: 'Asia/Tokyo' } },
      })
    );

    await new Promise((r) => setTimeout(r, 50));

    expect(peer1Messages.some((m) => m.type === 'peer-joined')).toBe(true);
    expect(peer2Messages.some((m) => m.type === 'room-joined' && m.existingPeers.length === 1)).toBe(
      true
    );

    ws1.send(
      JSON.stringify({
        type: 'sync-countdown',
        targetTimestamp: Date.now() + 3000,
        frameIndex: 0,
      })
    );

    await new Promise((r) => setTimeout(r, 40));
    expect(peer2Messages.some((m) => m.type === 'sync-countdown' && m.frameIndex === 0)).toBe(true);

    ws1.close();
    ws2.close();
  });
});

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createRoomHub } from './roomHub.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(PROJECT_ROOT, 'dist');
const SESSIONS_DIR = path.join(PROJECT_ROOT, '.sessions');
const PORT = Number(process.env.PORT || 3001);
const MAX_JSON_BYTES = 18 * 1024 * 1024; // 18 MB max for multi-frame PNG/JPEG async strip

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
};

const sessionStore = new Map();

function ensureSessionsDir() {
  if (!fs.existsSync(SESSIONS_DIR)) {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  }
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_JSON_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf-8'));
    });

    req.on('error', reject);
  });
}

function serveStaticFile(reqPath, res) {
  if (!fs.existsSync(DIST_DIR)) {
    return false;
  }

  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
  let targetPath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    targetPath = path.join(DIST_DIR, 'index.html');
  }

  if (!fs.existsSync(targetPath)) {
    return false;
  }

  const ext = path.extname(targetPath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(targetPath).pipe(res);
  return true;
}

export function createBoothServer() {
  const hub = createRoomHub();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (url.pathname === '/api/health' && req.method === 'GET') {
      sendJson(res, 200, { ok: true, timestamp: new Date().toISOString() });
      return;
    }

    if (url.pathname === '/api/sessions' && req.method === 'POST') {
      try {
        const raw = await readRequestBody(req);
        const payload = JSON.parse(raw);

        if (!payload || !Array.isArray(payload.frames) || payload.frames.length === 0) {
          sendJson(res, 400, { error: 'Data strip tidak lengkap.' });
          return;
        }

        const id = randomBytes(4).toString('hex');
        const record = {
          id,
          createdAt: new Date().toISOString(),
          ...payload,
        };

        sessionStore.set(id, record);
        ensureSessionsDir();
        fs.writeFileSync(path.join(SESSIONS_DIR, `${id}.json`), JSON.stringify(record));

        sendJson(res, 201, { id });
      } catch (err) {
        if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
          sendJson(res, 413, { error: 'Ukuran foto terlalu besar.' });
          return;
        }
        sendJson(res, 400, { error: 'Format sesi tidak valid.' });
      }
      return;
    }

    if (url.pathname.startsWith('/api/sessions/') && req.method === 'GET') {
      const id = url.pathname.replace('/api/sessions/', '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!id) {
        sendJson(res, 400, { error: 'ID sesi tidak valid.' });
        return;
      }

      let record = sessionStore.get(id);
      if (!record) {
        const filePath = path.join(SESSIONS_DIR, `${id}.json`);
        if (fs.existsSync(filePath)) {
          record = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
          sessionStore.set(id, record);
        }
      }

      if (!record) {
        sendJson(res, 404, { error: 'Sesi giliran tidak ditemukan atau sudah kedaluwarsa.' });
        return;
      }

      sendJson(res, 200, record);
      return;
    }

    if (serveStaticFile(url.pathname, res)) {
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (socket) => {
    socket.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString('utf-8'));
      } catch {
        return;
      }

      switch (msg.type) {
        case 'join-room': {
          const result = hub.joinRoom(socket, msg.roomCode, msg.profile || {});
          if (!result.ok) {
            socket.send(JSON.stringify({ type: 'room-error', error: result.error }));
            return;
          }

          socket.send(
            JSON.stringify({
              type: 'room-joined',
              roomCode: result.roomCode,
              peerId: result.peerId,
              existingPeers: result.existingPeers,
            })
          );

          hub.broadcastToRoom(socket, {
            type: 'peer-joined',
            peerId: result.peerId,
            profile: msg.profile || {},
          });
          break;
        }

        case 'leave-room': {
          const left = hub.leaveCurrentRoom(socket);
          if (left) {
            for (const entry of left.remainingPeers) {
              if (entry.socket.readyState === 1) {
                entry.socket.send(
                  JSON.stringify({ type: 'peer-left', peerId: left.peerId })
                );
              }
            }
          }
          break;
        }

        case 'sync-profile': {
          hub.updatePeerProfile(socket, msg.profile || {});
          hub.broadcastToRoom(socket, {
            type: 'peer-profile',
            peerId: socket._peerId,
            profile: msg.profile || {},
          });
          break;
        }

        case 'rtc-offer':
        case 'rtc-answer':
        case 'rtc-ice':
        case 'sync-config':
        case 'sync-countdown':
        case 'sync-frame':
        case 'sync-retake': {
          hub.broadcastToRoom(socket, {
            ...msg,
            fromPeerId: socket._peerId,
          });
          break;
        }

        default:
          break;
      }
    });

    socket.on('close', () => {
      const left = hub.leaveCurrentRoom(socket);
      if (left) {
        for (const entry of left.remainingPeers) {
          if (entry.socket.readyState === 1) {
            entry.socket.send(
              JSON.stringify({ type: 'peer-left', peerId: left.peerId })
            );
          }
        }
      }
    });
  });

  return server;
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const server = createBoothServer();
  server.listen(PORT, () => {
    console.log(`Dua Kota server berjalan di http://localhost:${PORT}`);
  });
}

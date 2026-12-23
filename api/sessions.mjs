import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const SESSIONS_DIR = '/tmp/dua-kota-sessions';

function ensureDir() {
  if (!fs.existsSync(SESSIONS_DIR)) {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    let payload = req.body;
    if (!payload || typeof payload === 'string') {
      const raw =
        typeof payload === 'string'
          ? payload
          : await new Promise((resolve, reject) => {
              const chunks = [];
              req.on('data', (c) => chunks.push(c));
              req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
              req.on('error', reject);
            });
      payload = JSON.parse(raw);
    }

    if (!payload || !Array.isArray(payload.frames) || payload.frames.length === 0) {
      res.status(400).json({ error: 'Data strip tidak lengkap.' });
      return;
    }

    const id = randomBytes(4).toString('hex');
    const record = {
      id,
      createdAt: new Date().toISOString(),
      ...payload,
    };

    ensureDir();
    fs.writeFileSync(path.join(SESSIONS_DIR, `${id}.json`), JSON.stringify(record));
    res.status(201).json({ id });
  } catch {
    res.status(400).json({ error: 'Format sesi tidak valid.' });
  }
}

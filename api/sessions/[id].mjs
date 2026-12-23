import fs from 'node:fs';
import path from 'node:path';

const SESSIONS_DIR = '/tmp/dua-kota-sessions';

export default function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  const id = String(rawId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!id) {
    res.status(400).json({ error: 'ID sesi tidak valid.' });
    return;
  }

  const filePath = path.join(SESSIONS_DIR, `${id}.json`);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Sesi giliran tidak ditemukan atau sudah kedaluwarsa.' });
    return;
  }

  try {
    const record = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    res.status(200).json(record);
  } catch {
    res.status(500).json({ error: 'Gagal membaca sesi giliran.' });
  }
}

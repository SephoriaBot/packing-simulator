// Vercel serverless function: real leak reports logged from the floor, stored in Turso.
// Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Vercel project settings.
import { createClient } from '@libsql/client/web'

const db = createClient({
  url: process.env.TURSO_DATABASE_URL!,
  authToken: process.env.TURSO_AUTH_TOKEN,
})

const SOURCES = ['SMART_PACK', 'PACK_SINGLES']
const OUTCOMES = ['packed_fine', 'replacement_found', 'kicked_out']
const int = (v: unknown) => (Number.isInteger(v) ? (v as number) : null)

export default async function handler(req: any, res: any) {
  try {
    await db.execute(`CREATE TABLE IF NOT EXISTS leak_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL,
      outcome TEXT NOT NULL,
      lost_min REAL NOT NULL,
      lost_label TEXT,
      wall INTEGER,
      packer INTEGER,
      local_day TEXT NOT NULL,
      local_hour INTEGER NOT NULL,
      at TEXT DEFAULT CURRENT_TIMESTAMP
    )`)

    if (req.method === 'POST') {
      const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
      const lost = Number(b.lostMin)
      const ok = b && SOURCES.includes(b.source) && OUTCOMES.includes(b.outcome) && lost >= 0 && lost <= 60
        && typeof b.localDay === 'string' && Number.isInteger(b.localHour)
      if (!ok) return res.status(400).json({ error: 'Bad report' })
      const r = await db.execute({
        sql: 'INSERT INTO leak_reports (source, outcome, lost_min, lost_label, wall, packer, local_day, local_hour) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        args: [b.source, b.outcome, lost, String(b.lostLabel ?? '').slice(0, 40), int(b.wall), int(b.packer), b.localDay.slice(0, 10), b.localHour],
      })
      return res.status(200).json({ ok: true, id: Number(r.lastInsertRowid) })
    }

    if (req.method === 'DELETE') {
      const id = Number(req.query?.id)
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Bad id' })
      await db.execute({ sql: 'DELETE FROM leak_reports WHERE id = ?', args: [id] })
      return res.status(200).json({ ok: true })
    }

    const r = await db.execute(
      'SELECT id, source, outcome, lost_min, lost_label, wall, packer, local_day, local_hour FROM leak_reports ORDER BY id DESC LIMIT 1000',
    )
    return res.status(200).json(r.rows)
  } catch (e) {
    return res.status(500).json({ error: String(e) })
  }
}

// Vercel serverless function: the leak log, stored in Turso.
// Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Vercel project settings.
import { createClient } from '@libsql/client/web'

const db = createClient({
  url: process.env.TURSO_DATABASE_URL!,
  authToken: process.env.TURSO_AUTH_TOKEN,
})

export default async function handler(req: any, res: any) {
  try {
    await db.execute(`CREATE TABLE IF NOT EXISTS leaks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      order_id TEXT NOT NULL,
      wall INTEGER NOT NULL,
      chute INTEGER NOT NULL,
      detail TEXT,
      at TEXT DEFAULT CURRENT_TIMESTAMP
    )`)

    if (req.method === 'POST') {
      const l = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
      await db.execute({
        sql: 'INSERT INTO leaks (kind, order_id, wall, chute, detail) VALUES (?, ?, ?, ?, ?)',
        args: [l.kind, l.orderId, l.wall, l.chute, l.detail ?? ''],
      })
      return res.status(200).json({ ok: true })
    }

    const r = await db.execute('SELECT * FROM leaks ORDER BY id DESC LIMIT 50')
    return res.status(200).json(r.rows)
  } catch (e) {
    return res.status(500).json({ error: String(e) })
  }
}

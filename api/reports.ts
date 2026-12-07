
import { createClient } from '@libsql/client/web'

const db = createClient({
  url: process.env.TURSO_DATABASE_URL!,
  authToken: process.env.TURSO_AUTH_TOKEN!,
})

async function ensureSchema() {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS leak_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL,
      outcome TEXT NOT NULL,
      lost_min REAL NOT NULL,
      lost_label TEXT NOT NULL,
      wall INTEGER,
      packer INTEGER,
      local_day TEXT NOT NULL,
      local_hour INTEGER NOT NULL,
      at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `)
}

const validNumber = (value: unknown) =>
  Number.isFinite(Number(value))

export default async function handler(req: any, res: any) {
  try {
    await ensureSchema()

    if (req.method === 'POST') {
      const body =
        typeof req.body === 'string'
          ? JSON.parse(req.body)
          : req.body

      if (
        !body ||
        typeof body.source !== 'string' ||
        !body.source.trim() ||
        body.source.trim().toUpperCase() === 'AFE' ||
        typeof body.outcome !== 'string' ||
        !['packed_fine', 'replacement_found', 'kicked_out'].includes(
          body.outcome,
        ) ||
        !validNumber(body.lost_min) ||
        Number(body.lost_min) < 0 ||
        typeof body.lost_label !== 'string' ||
        typeof body.local_day !== 'string' ||
        !validNumber(body.local_hour) ||
        Number(body.local_hour) < 0 ||
        Number(body.local_hour) > 23
      ) {
        return res.status(400).json({
          error: 'Invalid leak report.',
        })
      }

      await db.execute({
        sql: `
          INSERT INTO leak_reports (
            source,
            outcome,
            lost_min,
            lost_label,
            wall,
            packer,
            local_day,
            local_hour
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `,
        args: [
          body.source.trim(),
          body.outcome,
          Number(body.lost_min),
          body.lost_label,
          body.wall == null ? null : Number(body.wall),
          body.packer == null ? null : Number(body.packer),
          body.local_day,
          Number(body.local_hour),
        ],
      })

      return res.status(201).json({ ok: true })
    }

    if (req.method === 'GET') {
      const result = await db.execute(
        'SELECT * FROM leak_reports ORDER BY id DESC LIMIT 1000',
      )

      return res.status(200).json(result.rows)
    }

    if (req.method === 'DELETE') {
      const body =
        typeof req.body === 'string'
          ? JSON.parse(req.body)
          : req.body

      const id = Number(body?.id)

      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({
          error: 'A valid report ID is required.',
        })
      }

      await db.execute({
        sql: 'DELETE FROM leak_reports WHERE id = ?',
        args: [id],
      })

      return res.status(200).json({ ok: true })
    }

    return res.status(405).json({ error: 'Method not allowed' })
  } catch (error) {
    console.error('Leak report API error:', error)
    return res.status(500).json({ error: String(error) })
  }
}

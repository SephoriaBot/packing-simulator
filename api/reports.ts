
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

const getBody = (req: any) =>
  typeof req.body === 'string' ? JSON.parse(req.body) : req.body

const field = (body: any, snake: string, camel: string) =>
  body?.[snake] ?? body?.[camel]

export default async function handler(req: any, res: any) {
  try {
    await ensureSchema()

    if (req.method === 'POST') {
      const body = getBody(req)

      const source = String(body?.source ?? '').trim()
      const outcome = String(body?.outcome ?? '')
      const lostMin = Number(field(body, 'lost_min', 'lostMin'))
      const lostLabel = String(field(body, 'lost_label', 'lostLabel') ?? '')
      const localDay = String(field(body, 'local_day', 'localDay') ?? '')
      const localHour = Number(field(body, 'local_hour', 'localHour'))
      const wall = body?.wall == null ? null : Number(body.wall)
      const packer = body?.packer == null ? null : Number(body.packer)

      if (
        !source ||
        source.toUpperCase() === 'AFE' ||
        !['packed_fine', 'replacement_found', 'kicked_out'].includes(outcome) ||
        !Number.isFinite(lostMin) ||
        lostMin < 0 ||
        !lostLabel ||
        !/^\d{4}-\d{2}-\d{2}$/.test(localDay) ||
        !Number.isInteger(localHour) ||
        localHour < 0 ||
        localHour > 23 ||
        (wall !== null && (!Number.isInteger(wall) || wall < 1)) ||
        (packer !== null && (!Number.isInteger(packer) || packer < 1))
      ) {
        return res.status(400).json({ error: 'Invalid leak report.' })
      }

      const result = await db.execute({
        sql: `
          INSERT INTO leak_reports (
            source, outcome, lost_min, lost_label,
            wall, packer, local_day, local_hour
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `,
        args: [
          source,
          outcome,
          lostMin,
          lostLabel,
          wall,
          packer,
          localDay,
          localHour,
        ],
      })

      return res.status(201).json({
        ok: true,
        id: Number(result.lastInsertRowid),
      })
    }

    if (req.method === 'GET') {
      const result = await db.execute(
        'SELECT * FROM leak_reports ORDER BY id DESC LIMIT 1000',
      )

      return res.status(200).json(result.rows)
    }

    if (req.method === 'DELETE') {
      const body = getBody(req)
      const id = Number(req.query?.id ?? body?.id)

      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'A valid report ID is required.' })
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

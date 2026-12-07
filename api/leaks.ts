
import { createClient } from '@libsql/client/web'

const db = createClient({
  url: process.env.TURSO_DATABASE_URL!,
  authToken: process.env.TURSO_AUTH_TOKEN!,
})

const NEW_COLUMNS: Record<string, string> = {
  source_dept: "TEXT NOT NULL DEFAULT 'UNKNOWN'",
  recovery_min: 'REAL NOT NULL DEFAULT 0',
  labor_cost: 'REAL NOT NULL DEFAULT 0',
  upgrade_cost: 'REAL NOT NULL DEFAULT 0',
  cpt_missed: 'INTEGER NOT NULL DEFAULT 0',
  status: "TEXT NOT NULL DEFAULT 'recorded'",
}

async function ensureSchema() {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS leaks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      order_id TEXT NOT NULL,
      wall INTEGER NOT NULL,
      chute INTEGER NOT NULL,
      detail TEXT,
      at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `)

  const result = await db.execute('PRAGMA table_info(leaks)')
  const existing = new Set(
    result.rows.map((row: any) => String(row.name)),
  )

  for (const [column, definition] of Object.entries(NEW_COLUMNS)) {
    if (!existing.has(column)) {
      await db.execute(
        `ALTER TABLE leaks ADD COLUMN ${column} ${definition}`,
      )
    }
  }
}

const numberOrZero = (value: unknown) => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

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
        typeof body.orderId !== 'string' ||
        !body.orderId.trim() ||
        typeof body.kind !== 'string' ||
        !body.kind.trim()
      ) {
        return res.status(400).json({
          error: 'A leak kind and shipment ID are required.',
        })
      }

      const wall = numberOrZero(body.wall)
      const chute = numberOrZero(body.chute)

      await db.execute({
        sql: `
          INSERT INTO leaks (
            kind,
            order_id,
            wall,
            chute,
            detail,
            source_dept,
            recovery_min,
            labor_cost,
            upgrade_cost,
            cpt_missed,
            status
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        args: [
          body.kind,
          body.orderId.trim(),
          wall,
          chute,
          body.detail ?? '',
          body.sourceDept ?? 'UNKNOWN',
          Math.max(0, numberOrZero(body.recoveryMin)),
          Math.max(0, numberOrZero(body.laborCost)),
          Math.max(0, numberOrZero(body.upgradeCost)),
          body.cptMissed ? 1 : 0,
          body.status ?? 'recorded',
        ],
      })

      return res.status(201).json({ ok: true })
    }

    if (req.method === 'GET') {
      const result = await db.execute(
        'SELECT * FROM leaks ORDER BY id DESC LIMIT 1000',
      )

      return res.status(200).json(result.rows)
    }

    return res.status(405).json({ error: 'Method not allowed' })
  } catch (error) {
    console.error('Leak API error:', error)
    return res.status(500).json({ error: String(error) })
  }
}

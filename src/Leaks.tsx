
import { useEffect, useMemo, useState } from 'react'
import { DEPT_NAME, WALLS, PACKERS } from './sim'

type Row = {
  id: number
  source: string
  outcome: string
  lost_min: number
  lost_label: string
  wall: number | null
  packer: number | null
  local_day: string
  local_hour: number
}

const KNOWN_SOURCES = ['SMART_PACK', 'PACK_SINGLES'] as const

const OUTCOMES: [string, string][] = [
  ['packed_fine', 'Packed fine'],
  ['replacement_found', 'Wrong package, found a replacement'],
  ['kicked_out', 'Kicked out'],
]

export const LOST: [string, number][] = [
  ['Under 1 min', 0.5],
  ['1 to 3 min', 2],
  ['3 to 5 min', 4],
  ['Over 5 min', 7],
]

const OUTCOME_NAME = Object.fromEntries(OUTCOMES)
const srcName = (s: string) =>
  DEPT_NAME[s as keyof typeof DEPT_NAME] ?? s.replace(/_/g, ' ')

const pad = (n: number) => String(n).padStart(2, '0')

export const dayStr = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`

const keep = (k: string, v?: string) => {
  try {
    if (v !== undefined) localStorage.setItem(k, v)
    return localStorage.getItem(k)
  } catch {
    return null
  }
}

const loadRows = (): Promise<Row[]> =>
  fetch('/api/reports')
    .then((r) => r.json())
    .then((d) => (Array.isArray(d) ? d : []))
    .catch(() => [])

export const SLAM_MIN = 5

const choice = (on: boolean) => `act choice ${on ? '' : 'alt'}`

export function LogLeak() {
  const [source, setSource] = useState('')
  const [customSource, setCustomSource] = useState('')
  const [outcome, setOutcome] = useState('')
  const [lost, setLost] = useState<number | null>(null)
  const [wall, setWall] = useState(keep('leakWall') ?? '')
  const [packer, setPacker] = useState(keep('leakPacker') ?? '')
  const [msg, setMsg] = useState('')
  const [lastId, setLastId] = useState<number | null>(null)
  const [today, setToday] = useState<number | null>(null)

  const selectedSource = source === 'OTHER'
    ? customSource.trim()
    : source

  const refresh = () =>
    loadRows().then((rows) =>
      setToday(rows.filter((r) => r.local_day === dayStr(new Date())).length),
    )

  useEffect(() => {
    refresh()
  }, [])

  const save = async () => {
    if (!selectedSource || selectedSource.toUpperCase() === 'AFE' || !outcome || lost === null) {
      setMsg('Choose a non-AFE department, an outcome, and a time estimate.')
      return
    }

    const now = new Date()
    keep('leakWall', wall)
    keep('leakPacker', packer)

    try {
      const r = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: selectedSource,
          outcome,
          lostMin: LOST[lost][1],
          lostLabel: LOST[lost][0],
          wall: wall ? Number(wall) : null,
          packer: packer ? Number(packer) : null,
          localDay: dayStr(now),
          localHour: now.getHours(),
        }),
      })

      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Could not save')

      setLastId(d.id)
      setMsg('Saved.')
      setSource('')
      setCustomSource('')
      setOutcome('')
      setLost(null)
      refresh()
    } catch {
      setMsg('Could not save. Check your connection and try again.')
    }
  }

  const undo = async () => {
    if (lastId === null) return

    try {
      const r = await fetch(`/api/reports?id=${lastId}`, { method: 'DELETE' })
      if (!r.ok) throw new Error()
      setLastId(null)
      setMsg('Undone.')
      refresh()
    } catch {
      setMsg('Could not undo. Try again.')
    }
  }

  const ready = !!selectedSource &&
    selectedSource.toUpperCase() !== 'AFE' &&
    !!outcome &&
    lost !== null

  return (
    <section className="sim">
      <p>
        Log an order from another department that landed at AFE.
        Do not enter order numbers or employee names.
      </p>

      {today !== null && (
        <p><small>Logged today: {today}</small></p>
      )}

      <h2>1. Where did it come from?</h2>

      {KNOWN_SOURCES.map((s) => (
        <button
          key={s}
          className={choice(source === s)}
          onClick={() => {
            setSource(s)
            setMsg('')
          }}
        >
          {srcName(s)}
        </button>
      ))}

      <button
        className={choice(source === 'OTHER')}
        onClick={() => {
          setSource('OTHER')
          setMsg('')
        }}
      >
        Another department
      </button>

      {source === 'OTHER' && (
        <label>
          Department name
          <input
            type="text"
            value={customSource}
            placeholder="Enter department"
            onChange={(e) => setCustomSource(e.target.value)}
          />
        </label>
      )}

      <h2>2. What happened?</h2>

      {OUTCOMES.map(([k, text]) => (
        <button
          key={k}
          className={choice(outcome === k)}
          onClick={() => {
            setOutcome(k)
            setMsg('')
          }}
        >
          {text}
        </button>
      ))}

      <h2>3. How much time did it cost?</h2>

      {LOST.map(([text], i) => (
        <button
          key={text}
          className={choice(lost === i)}
          onClick={() => {
            setLost(i)
            setMsg('')
          }}
        >
          {text}
        </button>
      ))}

      <details>
        <summary><strong>Wall and packer (optional)</strong></summary>

        <label>
          Wall{' '}
          <select value={wall} onChange={(e) => setWall(e.target.value)}>
            <option value="">Not sure</option>
            {Array.from({ length: WALLS }, (_, i) => (
              <option key={i} value={i + 1}>{i + 1}</option>
            ))}
          </select>
        </label>

        <label>
          Packer{' '}
          <select value={packer} onChange={(e) => setPacker(e.target.value)}>
            <option value="">Not sure</option>
            {Array.from({ length: PACKERS }, (_, i) => (
              <option key={i} value={i + 1}>{i + 1}</option>
            ))}
          </select>
        </label>
      </details>

      <button className="act choice" onClick={save} disabled={!ready}>
        Save this leak
      </button>

      {msg && (
        <p className={msg.startsWith('Could not') ? 'warn' : 'ok'}>
          {msg}
        </p>
      )}

      {lastId !== null && (
        <button className="act alt" onClick={undo}>
          Undo the last one
        </button>
      )}
    </section>
  )
}

export function LeakReport() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [range, setRange] = useState<'today' | '7' | '30' | 'all'>('30')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    loadRows().then(setRows)
  }, [])

  const stats = useMemo(() => {
    const now = new Date()

    const back = (n: number) => {
      const d = new Date(now)
      d.setDate(d.getDate() - n)
      return dayStr(d)
    }

    const cutoff =
      range === 'today' ? dayStr(now) :
      range === '7' ? back(6) :
      range === '30' ? back(29) : ''

    const list = (rows ?? []).filter((r) => r.local_day >= cutoff)

    const count = (f: (r: Row) => boolean) =>
      list.filter(f).length

    const top = (keyOf: (r: Row) => string | null) => {
      const m: Record<string, number> = {}
      list.forEach((r) => {
        const k = keyOf(r)
        if (k) m[k] = (m[k] ?? 0) + 1
      })
      return Object.entries(m)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
    }

    const minutes = list.reduce((a, r) => a + (Number(r.lost_min) || 0), 0)

    return {
      n: list.length,
      hours: minutes / 60,
      kicked: count((r) => r.outcome === 'kicked_out'),
      replaced: count((r) => r.outcome === 'replacement_found'),
      packedFine: count((r) => r.outcome === 'packed_fine'),
      byDept: top((r) => r.source ? srcName(r.source) : null),
      byHour: top((r) => hourName(Number(r.local_hour) || 0)),
      byWall: top((r) => r.wall ? `Wall ${r.wall}` : null),
    }
  }, [rows, range])

  const rangeName = {
    today: 'Today',
    '7': 'Last 7 days',
    '30': 'Last 30 days',
    all: 'All time',
  }[range]

  const pct = (a: number) =>
    stats.n ? Math.round((a / stats.n) * 100) : 0

  const summary = stats.n === 0
    ? 'No leaks logged in this range.'
    : `${rangeName}: ${stats.n} leaks from other departments, about ${stats.hours.toFixed(1)} hours lost based on the time estimates. ` +
      `${stats.kicked} were kicked out, ${stats.replaced} needed a replacement package, and ${stats.packedFine} were packed without a recorded issue. ` +
      `Estimated SLAM rework for kicked-out orders is ${(stats.kicked * SLAM_MIN / 60).toFixed(1)} hours, using ${SLAM_MIN} minutes per order.`

  const copy = () => {
    navigator.clipboard?.writeText(summary)
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      })
      .catch(() => {})
  }

  return (
    <section className="sim">
      <div className="switches">
        {([
          ['today', 'Today'],
          ['7', '7 days'],
          ['30', '30 days'],
          ['all', 'All'],
        ] as const).map(([k, text]) => (
          <button
            key={k}
            className={`act ${range === k ? '' : 'alt'}`}
            onClick={() => setRange(k)}
          >
            {text}
          </button>
        ))}
      </div>

      {rows === null ? (
        <p>Loading.</p>
      ) : (
        <>
          <div className="status">
            <strong>{rangeName}.</strong> {summary}
          </div>

          <button className="act alt" onClick={copy}>
            {copied ? 'Copied' : 'Copy this summary'}
          </button>

          <div className="cards">
            <div className="card">
              <small>Leaks logged</small>
              <strong>{stats.n}</strong>
            </div>
            <div className="card">
              <small>Hours lost</small>
              <strong>{stats.hours.toFixed(1)}</strong>
              <small>Estimated from manual entries</small>
            </div>
            <div className="card">
              <small>Kicked out</small>
              <strong>{stats.kicked}</strong>
            </div>
            <div className="card">
              <small>SLAM rework hours</small>
              <strong>{(stats.kicked * SLAM_MIN / 60).toFixed(1)}</strong>
              <small>Estimated</small>
            </div>
            <div className="card">
              <small>Replacement packages</small>
              <strong>{stats.replaced}</strong>
            </div>
            <div className="card">
              <small>Packed fine</small>
              <strong>{stats.packedFine}</strong>
            </div>
          </div>

          {stats.byDept.length > 0 && (
            <>
              <h2>Leaks by originating department</h2>
              <table>
                <tbody>
                  {stats.byDept.map(([k, n]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td>{n}</td>
                      <td>{pct(n)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {stats.byHour.length > 0 && (
            <>
              <h2>Busiest hours</h2>
              <table>
                <tbody>
                  {stats.byHour.map(([k, n]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td>{n}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {stats.byWall.length > 0 && (
            <>
              <h2>Walls hit most</h2>
              <table>
                <tbody>
                  {stats.byWall.map(([k, n]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td>{n}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          <p>
            <small>
              Outcomes: {Object.values(OUTCOME_NAME).join(', ')}.
              Hours lost use the selected time range midpoint and are estimates.
              This manual report is separate from the automatic simulation leak log.
            </small>
          </p>
        </>
      )}
    </section>
  )
}

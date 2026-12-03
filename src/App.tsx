import { useEffect, useMemo, useState } from 'react'
import {
  build,
  BOXES,
  DUNNAGE,
  selectPackage,
  calculateExpectedWeight,
  getWeightRange,
  type Scenario,
  type Order,
  type Item,
} from './sim'

type Leak = { id: number; kind: string; order_id: string; wall: number; chute: number; detail: string }
type Note = { kind: string; text: string }

const SETTINGS = { afeWalls: 14, smartPackWalls: 1, chutesPerWall: 4 }
const sum = (xs: Item[]) => xs.reduce((a, i) => a + i.w, 0)
const isLeak = (o: Order) => (o.expectedDept ?? o.dept) !== 'AFE'
const label = (k: string) => k.replace(/_/g, ' ')

export default function App() {
  const [rate, setRate] = useState(0.25)
  const [sc, setSc] = useState<Scenario>(() => build(0.25, SETTINGS))
  const [wallId, setWallId] = useState(1)
  const [order, setOrder] = useState<Order | null>(null)
  const [queue, setQueue] = useState<Item[]>([])
  const [good, setGood] = useState<Item[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [pkgId, setPkgId] = useState('')
  const [result, setResult] = useState('')
  const [leaks, setLeaks] = useState<Leak[]>([])

  const loadLeaks = () =>
    fetch('/api/leaks').then((r) => r.json()).then((d) => setLeaks(Array.isArray(d) ? d : [])).catch(() => {})
  useEffect(() => { loadLeaks() }, [])

  const afeWalls = sc.walls.filter((w) => w.dept === 'AFE')
  const wallOrders = sc.orders.filter((o) => o.wall === wallId)

  const newBatch = () => { setSc(build(rate, SETTINGS)); setOrder(null); setResult('') }

  const open = (o: Order) => {
    const here = sc.locations.find((l) => l.wall === o.wall && l.chute === o.chute)
    setOrder(o)
    setQueue([...(here?.items ?? [])])
    setGood([])
    setResult('')
    if (isLeak(o)) {
      setNotes([{ kind: 'wrong_department', text: 'Smart Pack order at an AFE wall. Pack it here in AFE material and pick the package you use.' }])
      setPkgId(selectPackage('AFE', o.items)?.id ?? '')
    } else {
      setNotes([])
      setPkgId(o.pkg)
    }
  }

  // Simulate scan: scans the next physical item sitting in this chute.
  const scan = () => {
    if (!order || !queue.length) return
    const [it, ...rest] = queue
    setQueue(rest)
    const add = (kind: string, text: string) => setNotes((n) => [...n, { kind, text }])
    if (it.duplicateOf) return add('duplicate_scan', `${it.id} was scanned twice. Set the duplicate aside.`)
    if (it.orderId !== order.id) {
      const home = sc.orders.find((o) => o.id === it.orderId)
      return add('mixed_order', `${it.id} belongs to ${home ? `Wall ${home.wall}, Chute ${home.chute}` : 'another order'}.`)
    }
    if (!order.items.some((i) => i.id === it.id)) return add('extra_item', `${it.id} is not on this order.`)
    setGood((g) => [...g, it])
  }

  const missing = order ? order.items.filter((i) => !good.some((g) => g.id === i.id)) : []
  const where = (i: Item) => {
    const l = sc.locations.find((x) => x.items.some((y) => y.id === i.id))
    return l ? `in Wall ${l.wall}, Chute ${l.chute}` : 'not in any chute'
  }

  const finish = async () => {
    if (!order) return
    const box = BOXES.find((b) => b.id === pkgId)
    const actual = sum(good) + (box?.weight ?? 0) + DUNNAGE
    const exp = calculateExpectedWeight(order.items, order.pkg)
    const range = getWeightRange(exp, order.items.length)
    const oldPasses = actual >= range.min && actual <= range.max
    const found: Note[] = [
      ...notes,
      ...missing.map((i) => ({ kind: 'missing_item', text: `${i.sku ?? i.id} is ${where(i)}.` })),
    ]
    setResult(
      `Current system: expected ${exp} g (allowed ${range.min} to ${range.max}), actual ${actual} g. ` +
        `${oldPasses ? 'Passes.' : 'Kicked out.'} With the fix: expected ${actual} g. Passes` +
        `${missing.length ? ' (packed short, logged)' : ''}.`,
    )
    await Promise.all(
      found.map((f) =>
        fetch('/api/leaks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: f.kind, orderId: order.id, wall: order.wall, chute: order.chute, detail: f.text }),
        }).catch(() => {}),
      ),
    )
    loadLeaks()
  }

  const summary = useMemo(() => {
    const m: Record<string, { batch: number; saved: number }> = {}
    const bump = (k: string, f: 'batch' | 'saved') => {
      m[k] ??= { batch: 0, saved: 0 }
      m[k][f]++
    }
    sc.orders.forEach((o) => o.failures.forEach((f) => bump(f, 'batch')))
    leaks.forEach((l) => bump(l.kind, 'saved'))
    return Object.entries(m).sort((a, b) => b[1].batch - a[1].batch)
  }, [sc, leaks])

  const ready = !!order && queue.length === 0 && pkgId !== ''
  const aeBoxes = BOXES.filter((b) => b.departments.includes('AFE'))

  return (
    <main>
      <h1>AFE pack station</h1>
      <div className="bar">
        <label>
          Wall{' '}
          <select value={wallId} onChange={(e) => { setWallId(Number(e.target.value)); setOrder(null) }}>
            {afeWalls.map((w) => <option key={w.id} value={w.id}>AFE wall {w.id}</option>)}
          </select>
        </label>
        <label>
          Misroute rate {Math.round(rate * 100)}%{' '}
          <input type="range" min={0} max={1} step={0.05} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
        </label>
        <button className="act alt" onClick={newBatch}>New batch</button>
      </div>

      <div className="grid">
        {wallOrders.map((o) => (
          <button key={o.id} className={`chute ${order?.id === o.id ? 'on' : ''}`} onClick={() => open(o)}>
            <strong>Chute {o.chute}</strong>
            <small>{o.id}</small>
            <small>{o.items.length} items expected</small>
            {isLeak(o) && <span className="tag">Smart Pack</span>}
          </button>
        ))}
      </div>

      {order && (
        <>
          <h2>Packing {order.id}</h2>
          <div className="panel">
            <p>Scanned {good.length} of {order.items.length} items. {queue.length} left in the chute.</p>
            <button className="act" onClick={scan} disabled={!queue.length}>Simulate scan</button>

            {notes.map((n, i) => <p key={i} className="warn">{n.text}</p>)}
            {queue.length === 0 && missing.map((i) => (
              <p key={i.id} className="warn">Missing {i.sku ?? i.id}. It is {where(i)}.</p>
            ))}

            {isLeak(order) && (
              <p>
                Package used:{' '}
                {aeBoxes.map((b) => (
                  <button key={b.id} className={`act ${pkgId === b.id ? '' : 'alt'}`} onClick={() => setPkgId(b.id)}>{b.id}</button>
                ))}
              </p>
            )}

            <button className="act" onClick={finish} disabled={!ready}>
              {missing.length && !queue.length ? 'Pack short' : 'Complete pack'}
            </button>
            {result && <p className="ok">{result}</p>}
          </div>
        </>
      )}

      <h2>Where the problems come from</h2>
      <table>
        <thead><tr><th>Problem</th><th>This batch</th><th>Saved</th></tr></thead>
        <tbody>
          {summary.map(([k, v]) => (
            <tr key={k}><td>{label(k)}</td><td>{v.batch}</td><td>{v.saved}</td></tr>
          ))}
        </tbody>
      </table>
    </main>
  )
}

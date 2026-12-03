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
type Spot = { wall: number; chute: number }
type Problem = { key: string; kind: string; text: string; fix?: { label: string; run: () => void } }

const SETTINGS = { afeWalls: 14, smartPackWalls: 1, chutesPerWall: 4 }
const sum = (xs: Item[]) => xs.reduce((a, i) => a + i.w, 0)
const isLeak = (o: Order) => (o.expectedDept ?? o.dept) !== 'AFE'
const label = (k: string) => k.replace(/_/g, ' ')

// Removes an item from wherever it is and, if `to` is given, puts it there.
function moveItem(p: Scenario, it: Item, to?: Spot): Scenario {
  const id = it.id.replace(/-MIXED$/, '')
  const already = !!to && p.locations.some((l) => l.wall === to.wall && l.chute === to.chute && l.items.some((x) => x.id === id))
  return {
    ...p,
    locations: p.locations.map((l) => {
      const rest = l.items.filter((x) => x.id !== it.id)
      const add = !!to && !already && l.wall === to.wall && l.chute === to.chute
      return { ...l, items: add ? [...rest, { ...it, id, wall: to!.wall, chute: to!.chute, failure: undefined }] : rest }
    }),
  }
}

export default function App() {
  const [rate, setRate] = useState(0.25)
  const [sc, setSc] = useState<Scenario>(() => build(0.25, SETTINGS))
  const [wallId, setWallId] = useState(1)
  const [order, setOrder] = useState<Order | null>(null)
  const [scanned, setScanned] = useState<string[]>([])
  const [pkgId, setPkgId] = useState('')
  const [result, setResult] = useState('')
  const [leaks, setLeaks] = useState<Leak[]>([])

  const loadLeaks = () =>
    fetch('/api/leaks').then((r) => r.json()).then((d) => setLeaks(Array.isArray(d) ? d : [])).catch(() => {})
  useEffect(() => { loadLeaks() }, [])

  const post = (o: Order, kind: string, detail: string) =>
    fetch('/api/leaks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, orderId: o.id, wall: o.wall, chute: o.chute, detail }),
    }).then(loadLeaks).catch(() => {})

  const afeWalls = sc.walls.filter((w) => w.dept === 'AFE')
  const wallOrders = sc.orders.filter((o) => o.wall === wallId)
  const here = order ? sc.locations.find((l) => l.wall === order.wall && l.chute === order.chute)?.items ?? [] : []
  const queue = here.filter((i) => !scanned.includes(i.id))
  const seen = here.filter((i) => scanned.includes(i.id))
  const good = order
    ? seen.filter((i) => i.orderId === order.id && !i.duplicateOf && order.items.some((x) => x.id === i.id))
    : []
  const missing = order ? order.items.filter((i) => !good.some((g) => g.id === i.id)) : []

  const newBatch = () => { setSc(build(rate, SETTINGS)); setOrder(null); setResult('') }

  const open = (o: Order) => {
    setOrder(o); setScanned([]); setResult('')
    if (isLeak(o)) {
      setPkgId(selectPackage('AFE', o.items)?.id ?? '')
      post(o, 'wrong_department', 'Smart Pack order at an AFE wall')
    } else setPkgId(o.pkg)
  }

  // Simulate scan: scans the next physical item sitting in this chute.
  const scan = () => { if (queue.length) setScanned((s) => [...s, queue[0].id]) }

  const fix = (it: Item, kind: string, text: string, to?: Spot) => {
    if (!order) return
    setSc((p) => moveItem(p, it, to))
    post(order, kind, `Fixed: ${text}`)
  }

  const problems: Problem[] = []
  if (order) {
    for (const it of seen) {
      if (it.duplicateOf) {
        const t = `${it.id} was scanned twice.`
        problems.push({ key: it.id, kind: 'duplicate_scan', text: t, fix: { label: 'Set duplicate aside', run: () => fix(it, 'duplicate_scan', t) } })
      } else if (it.orderId !== order.id) {
        const home = sc.orders.find((o) => o.id === it.orderId)
        const t = `${it.id} belongs to another order.`
        problems.push({
          key: it.id, kind: 'mixed_order', text: t,
          fix: home
            ? { label: `Send to Wall ${home.wall}, Chute ${home.chute}`, run: () => fix(it, 'mixed_order', t, { wall: home.wall, chute: home.chute }) }
            : { label: 'Set aside', run: () => fix(it, 'mixed_order', t) },
        })
      } else if (!order.items.some((x) => x.id === it.id)) {
        const t = `${it.id} is not on this order.`
        problems.push({ key: it.id, kind: 'extra_item', text: t, fix: { label: 'Set item aside', run: () => fix(it, 'extra_item', t) } })
      }
    }
    if (!queue.length) {
      for (const m of missing) {
        const loc = sc.locations.find((l) => l.items.some((x) => x.id === m.id))
        const t = `${m.sku ?? m.id} is missing${loc ? `. It is in Wall ${loc.wall}, Chute ${loc.chute}` : ' and is not in any chute'}.`
        problems.push({
          key: `miss-${m.id}`, kind: 'missing_item', text: t,
          fix: loc ? { label: `Request from Wall ${loc.wall}, Chute ${loc.chute}`, run: () => fix(m, 'missing_item', t, { wall: order.wall, chute: order.chute }) } : undefined,
        })
      }
    }
  }

  const finish = () => {
    if (!order) return
    const box = BOXES.find((b) => b.id === pkgId)
    const actual = sum(good) + (box?.weight ?? 0) + DUNNAGE
    const exp = calculateExpectedWeight(order.items, order.pkg)
    const range = getWeightRange(exp, order.items.length)
    const oldPasses = actual >= range.min && actual <= range.max
    problems.forEach((p) => post(order, p.kind, `Unresolved: ${p.text}`))
    setResult(
      `Current system: expected ${exp} g (allowed ${range.min} to ${range.max}), actual ${actual} g. ` +
        `${oldPasses ? 'Passes.' : 'Kicked out.'} With the fix: expected ${actual} g in ${pkgId}. Passes` +
        `${missing.length ? ' (packed short, logged)' : ''}.`,
    )
  }

  const summary = useMemo(() => {
    const m: Record<string, { batch: number; saved: number }> = {}
    const bump = (k: string, f: 'batch' | 'saved') => { m[k] ??= { batch: 0, saved: 0 }; m[k][f]++ }
    sc.orders.forEach((o) => o.failures.forEach((f) => bump(f, 'batch')))
    leaks.forEach((l) => bump(l.kind, 'saved'))
    return Object.entries(m).sort((a, b) => b[1].batch - a[1].batch)
  }, [sc.orders, leaks])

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

            {isLeak(order) && (
              <>
                <p className="warn">Smart Pack order at an AFE wall. Pack it here in AFE material.</p>
                <p>
                  Package used:{' '}
                  {aeBoxes.map((b) => (
                    <button key={b.id} className={`act ${pkgId === b.id ? '' : 'alt'}`} onClick={() => setPkgId(b.id)}>{b.id}</button>
                  ))}
                </p>
              </>
            )}

            {problems.map((p) => (
              <div key={p.key}>
                <p className="warn">{p.text}</p>
                {p.fix && <button className="act alt" onClick={p.fix.run}>{p.fix.label}</button>}
              </div>
            ))}
            {queue.length === 0 && problems.length === 0 && <p className="ok">No problems. Ready to pack.</p>}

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

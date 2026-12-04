import { useEffect, useMemo, useRef, useState } from 'react'
import {
  build, fitting, pkgOf, spotIdx,
  WALLS, PACKERS, CHUTES, TOTE_SLOTS, DUNNAGE, TOLERANCE,
  type Scenario, type Order, type Item, type Opts, type Dept,
} from './sim'

type Leak = { id: number; kind: string; order_id: string; wall: number; chute: number; detail: string }
type Problem = { key: string; kind: string; text: string; fix?: { label: string; run: () => void } }

const DEFAULTS: Opts = { afeLoad: 0.6, spOrders: 160, spStations: 40, sorterErr: 0.1 }
const NAME: Record<Dept, string> = { AFE: 'AFE', SMART_PACK: 'Smart Pack' }
const PIC: Record<string, string> = { 'Phone case': '📱', Charger: '🔌', Mug: '☕', Notebook: '📓', Headphones: '🎧', 'Water bottle': '🥤', 'Desk lamp': '💡', Puzzle: '🧩' }
const sum = (xs: Item[]) => xs.reduce((a, i) => a + i.w, 0)
const label = (k: string) => k.replace(/_/g, ' ')
const bagName = (id: string) => pkgOf(id)?.label ?? id

// Moves an item to another chute behind the same packer, or removes it if no chute is given.
function moveItem(p: Scenario, it: Item, o: Order, chute?: number): Scenario {
  const base = spotIdx(o.wall, o.packer, 1)
  const spots = p.spots.slice()
  for (let i = base; i < base + CHUTES; i++) {
    const s = spots[i]
    const rest = s.items.filter((x) => x.id !== it.id)
    if (s.chute === chute) spots[i] = { ...s, items: [...rest, it] }
    else if (rest.length !== s.items.length) spots[i] = { ...s, items: rest }
  }
  return { ...p, spots }
}

export default function App() {
  const [opts, setOpts] = useState<Opts>(DEFAULTS)
  const [sc, setSc] = useState<Scenario>(() => build(DEFAULTS))
  const [wallId, setWallId] = useState(1)
  const [packerId, setPackerId] = useState(1)
  const [order, setOrder] = useState<Order | null>(null)
  const [scanned, setScanned] = useState<string[]>([])
  const [pkgId, setPkgId] = useState('')
  const [dun, setDun] = useState(DUNNAGE)
  const [result, setResult] = useState('')
  const [leaks, setLeaks] = useState<Leak[]>([])
  const [theme, setTheme] = useState<'day' | 'night'>('day')
  const [now, setNow] = useState(new Date())
  const [packed, setPacked] = useState(0)
  const [note, setNote] = useState('')
  const startedAt = useRef<number | null>(null)

  useEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t) }, [])

  const loadLeaks = () =>
    fetch('/api/leaks').then((r) => r.json()).then((d) => setLeaks(Array.isArray(d) ? d : [])).catch(() => {})
  useEffect(() => { loadLeaks() }, [])

  const post = (o: Order, kind: string, detail: string) =>
    fetch('/api/leaks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, orderId: o.id, wall: o.wall, chute: o.chute, detail }),
    }).then(loadLeaks).catch(() => {})

  const update = (patch: Partial<Opts>) => {
    const next = { ...opts, ...patch }
    setOpts(next); setSc(build(next)); setOrder(null); setResult(''); setNote('')
  }

  const stationOrders = sc.orders.filter((o) => o.wall === wallId && o.packer === packerId)
  const packerSpots = sc.spots.slice(spotIdx(wallId, packerId, 1), spotIdx(wallId, packerId, 1) + CHUTES)
  const here = order ? sc.spots[spotIdx(order.wall, order.packer, order.chute)].items : []
  const queue = here.filter((i) => !scanned.includes(i.id))
  const seen = here.filter((i) => scanned.includes(i.id))
  const good = order ? seen.filter((i) => i.orderId === order.id) : []
  const missing = order ? order.items.filter((i) => !good.some((g) => g.id === i.id)) : []
  const orderSize = (o: Order) => o.items.reduce((a, i) => a + i.size, 0)

  const open = (o: Order) => {
    setOrder(o); setScanned([]); setResult(''); setDun(DUNNAGE); setNote('')
    if (o.dept !== 'AFE') {
      setPkgId(fitting(orderSize(o))[0].id)
      post(o, 'overflow', 'Smart Pack order diverted to an AFE wall')
    } else setPkgId(o.pkg)
  }

  const findLeak = () => {
    const l = sc.orders.find((o) => o.dept !== 'AFE')
    if (!l) { setNote('No Smart Pack orders landed on AFE walls in this batch.'); return }
    setWallId(l.wall); setPackerId(l.packer); setOrder(null); setNote(`Jumped to Wall ${l.wall}, Packer ${l.packer}.`)
  }

  // Simulate scan: scans the next physical item sitting in this chute.
  const scan = () => {
    if (!queue.length) return
    startedAt.current ??= Date.now()
    setScanned((s) => [...s, queue[0].id])
  }

  const fix = (it: Item, kind: string, text: string, chute?: number) => {
    if (!order) return
    setSc((p) => moveItem(p, it, order, chute))
    post(order, kind, `Fixed: ${text}`)
  }

  const problems: Problem[] = []
  if (order) {
    for (const it of seen.filter((i) => i.orderId !== order.id)) {
      const home = sc.orders.find((o) => o.id === it.orderId)
      const t = `${it.sku} belongs in Chute ${home?.chute ?? '?'}, not here.`
      problems.push({
        key: it.id, kind: 'wrong_chute', text: t,
        fix: home ? { label: `Move to Chute ${home.chute}`, run: () => fix(it, 'wrong_chute', t, home.chute) } : undefined,
      })
    }
    if (!queue.length) {
      for (const m of missing) {
        const loc = packerSpots.find((s) => s.items.some((x) => x.id === m.id))
        const t = `${m.sku} is missing${loc ? `. It is in Chute ${loc.chute}` : ' and is not behind you'}.`
        problems.push({
          key: `miss-${m.id}`, kind: 'missing_item', text: t,
          fix: loc ? { label: `Take from Chute ${loc.chute}`, run: () => fix(m, 'missing_item', t, order.chute) } : undefined,
        })
      }
    }
  }

  // What packing at this station would weigh compared with what the system expects.
  const equiv = (o: Order) => {
    const w = pkgOf(pkgId)?.weight ?? 0
    const items = sum(o.items)
    const exp = items + (pkgOf(o.pkg)?.weight ?? 0) + DUNNAGE
    const actual = items + w + dun
    const lo = exp - TOLERANCE
    const hi = exp + TOLERANCE
    const off = actual < lo ? lo - actual : actual > hi ? actual - hi : 0
    return { items, w, exp, actual, lo, hi, off, over: actual > hi, minD: Math.max(0, lo - items - w), maxD: hi - items - w }
  }
  const delta = (o: Order, id: string) => {
    const w = pkgOf(id)?.weight ?? 0
    const d = sum(good) + w + dun - (sum(o.items) + (pkgOf(o.pkg)?.weight ?? 0) + DUNNAGE)
    return `${d > 0 ? '+' : ''}${d} g`
  }

  const finish = () => {
    if (!order) return
    const actual = sum(good) + (pkgOf(pkgId)?.weight ?? 0) + dun
    const exp = sum(order.items) + (pkgOf(order.pkg)?.weight ?? 0) + DUNNAGE
    const passes = Math.abs(actual - exp) <= TOLERANCE
    problems.forEach((p) => post(order, p.kind, `Unresolved: ${p.text}`))
    if (passes) setPacked((n) => n + good.length)
    setResult(
      `Expected ${exp} g (allowed ${exp - TOLERANCE} to ${exp + TOLERANCE}), actual ${actual} g. ` +
        `${passes ? 'Passes.' : `Kicked out, ${Math.abs(actual - exp)} g ${actual > exp ? 'over' : 'under'}.`}` +
        `${missing.length ? ' Packed short.' : ''}`,
    )
    if (!passes) post(order, 'weight_kickout', `${actual} g vs expected ${exp} g in ${pkgId}`)
  }

  const history = useMemo(() => {
    const m: Record<string, number> = {}
    leaks.forEach((l) => { m[l.kind] = (m[l.kind] ?? 0) + 1 })
    return Object.entries(m).sort((a, b) => b[1] - a[1])
  }, [leaks])

  const eq = order ? equiv(order) : null
  const ready = !!order && queue.length === 0 && pkgId !== ''
  const depts: Dept[] = ['AFE', 'SMART_PACK']
  const lastId = scanned[scanned.length - 1]
  const centerItem = queue.length ? good.find((i) => i.id === lastId) : undefined
  const done = good.filter((i) => i.id !== centerItem?.id)
  const hours = startedAt.current ? (now.getTime() - startedAt.current) / 3600000 : 0
  const rate = packed > 0 && hours > 0 ? Math.round(packed / hours) : null
  const leakCount = sc.orders.filter((o) => o.dept !== 'AFE').length
  const num = (n: number) => n.toLocaleString()

  return (
    <div className="app">
      <header className="top">
        <span>Rate: {rate ?? '--'} items/hr</span>
        <button onClick={() => setTheme(theme === 'day' ? 'night' : 'day')}>{theme === 'day' ? 'Night mode' : 'Day mode'}</button>
      </header>

      <div className="cols">
        <aside className="side left">
          <h3>Chute info</h3>
          {order ? (
            <>
              <p className="kv"><small>Station</small>Wall {order.wall}, Packer {order.packer}</p>
              <p className="kv"><small>Chute</small>{order.chute}</p>
              <p className="kv"><small>Order</small>{order.id}</p>
              <p className="kv"><small>Scanned</small>{good.length} of {order.items.length}</p>
            </>
          ) : <p className="kv"><small>Pick a chute below</small></p>}
          <h3>Your station</h3>
          <label>Wall{' '}
            <select value={wallId} onChange={(e) => { setWallId(Number(e.target.value)); setOrder(null) }}>
              {Array.from({ length: WALLS }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
          </label>{' '}
          <label>Packer{' '}
            <select value={packerId} onChange={(e) => { setPackerId(Number(e.target.value)); setOrder(null) }}>
              {Array.from({ length: PACKERS }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
          </label>
          <h3 style={{ marginTop: 14 }}>Chutes with orders</h3>
          {stationOrders.length === 0 && <p className="kv"><small>None right now</small></p>}
          {stationOrders.map((o) => (
            <button key={o.id} className={`chip ${order?.id === o.id ? 'on' : ''}`} onClick={() => open(o)}>
              Chute {o.chute}: {o.items.length} items
              {o.dept !== 'AFE' && <span className="tag">Smart Pack</span>}
            </button>
          ))}
        </aside>

        <section className="center">
          {!order ? (
            <p className="sub">Select a chute to start packing.</p>
          ) : (
            <>
              <div className="big">{order.items.length} items</div>
              <div className="sub">Chute {order.chute}</div>
              <div className="pkg">Package: {bagName(order.pkg)}</div>

              {order.dept !== 'AFE' && (
                <div className="banner">
                  <strong>Smart Pack order on an AFE wall.</strong> Pack it here in AFE material. The weight check does not change, so pick the package closest to the expected weight.
                  <div>
                    {fitting(orderSize(order)).slice(0, 6).map((b) => (
                      <button key={b.id} className={`act ${pkgId === b.id ? '' : 'alt'}`} onClick={() => setPkgId(b.id)}>{b.label} ({delta(order, b.id)})</button>
                    ))}
                  </div>
                  <div>
                    Dunnage:{' '}
                    {[['None', 0], ['Light', 8], ['Normal', DUNNAGE]].map(([n, g]) => (
                      <button key={n} className={`act ${dun === g ? '' : 'alt'}`} onClick={() => setDun(g as number)}>{n} ({g} g)</button>
                    ))}
                  </div>
                  {eq && (
                    <p>
                      Target weight: {eq.lo} to {eq.hi} g. The system expects {eq.exp} g for a {bagName(order.pkg).toLowerCase()}.<br />
                      At your station: {eq.items} g items + {eq.w} g {bagName(pkgId)} + {dun} g dunnage = {eq.actual} g.{' '}
                      <strong className={eq.off ? 'warn' : 'ok'}>
                        {eq.off ? `${eq.off} g ${eq.over ? 'over' : 'under'}, it will kick out.` : 'This will pass.'}
                      </strong><br />
                      {eq.maxD >= eq.minD && eq.maxD >= 0
                        ? `Dunnage that fits with this package: ${eq.minD} to ${eq.maxD} g.`
                        : 'No dunnage amount fits with this package. It is too heavy.'}
                    </p>
                  )}
                </div>
              )}

              {centerItem && (
                <div className="tile">
                  <span className="pic">{PIC[centerItem.sku] ?? '📦'}</span>
                  <strong>{centerItem.sku}</strong>
                  <small>Scanned</small>
                </div>
              )}

              {problems.map((p) => (
                <div key={p.key} className="banner">
                  <div className="warn">{p.text}</div>
                  {p.fix && <button className="act alt" onClick={p.fix.run}>{p.fix.label}</button>}
                </div>
              ))}
              {queue.length === 0 && problems.length === 0 && <p className="ok">All items scanned. Ready to pack.</p>}
              {result && <p className={result.includes('Kicked out') ? 'warn' : 'ok'}>{result}</p>}
            </>
          )}
        </section>

        <aside className="side right">
          <h3>Completed</h3>
          {done.length === 0 && <p className="kv"><small>No items yet</small></p>}
          {done.map((i) => (
            <div key={i.id} className="row"><span className="pic">{PIC[i.sku] ?? '📦'}</span>{i.sku}</div>
          ))}
        </aside>
      </div>

      <footer className="bottom">
        <span>{now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
        <span>
          <button className="act alt" onClick={scan} disabled={!order || !queue.length}>Simulate scan</button>
          <button className="act" onClick={finish} disabled={!ready}>
            {missing.length && !queue.length ? 'Pack short' : 'Complete pack'}
          </button>
        </span>
      </footer>

      <section className="sim">
        <h2>Simulation controls</h2>
        <label>
          AFE load {Math.round(opts.afeLoad * 100)}% of chutes{' '}
          <input type="range" min={0} max={1.2} step={0.05} value={opts.afeLoad} onChange={(e) => update({ afeLoad: Number(e.target.value) })} />
        </label>
        <label>
          Smart Pack orders {opts.spOrders}{' '}
          <input type="range" min={0} max={400} step={10} value={opts.spOrders} onChange={(e) => update({ spOrders: Number(e.target.value) })} />
        </label>
        <label>
          Smart Pack stations open {opts.spStations}{' '}
          <input type="range" min={1} max={100} value={opts.spStations} onChange={(e) => update({ spStations: Number(e.target.value) })} />
        </label>
        <label>
          Sorter mistakes {Math.round(opts.sorterErr * 100)}%{' '}
          <input type="range" min={0} max={0.5} step={0.05} value={opts.sorterErr} onChange={(e) => update({ sorterErr: Number(e.target.value) })} />
        </label>
        <button className="act alt" onClick={findLeak}>Find a station with a leak</button>
        {note && <p className="ok">{note}</p>}
        <p>{leakCount} Smart Pack orders are sitting on AFE chutes in this batch.</p>

        <h2>Capacity this batch</h2>
        <table>
          <thead><tr><th>Department</th><th>Orders</th><th>Capacity</th><th>Overflowed</th><th>No wall</th></tr></thead>
          <tbody>
            {depts.map((d) => (
              <tr key={d}>
                <td>{NAME[d]}</td><td>{num(sc.stats[d].orders)}</td><td>{num(sc.stats[d].capacity)}</td>
                <td>{num(sc.stats[d].overflow)}</td><td>{num(sc.stats[d].held)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {sc.stats.SMART_PACK.overflow > 0 && (
          <p className="warn">
            Smart Pack stations were full for {num(sc.stats.SMART_PACK.overflow)} orders, so they were sent to wall
            departments. Each station holds {TOTE_SLOTS} orders, so {Math.ceil(sc.stats.SMART_PACK.overflow / TOTE_SLOTS)} more
            station(s) would stop it.
          </p>
        )}
        {sc.stats.AFE.overflow > 0 && (
          <p className="warn">
            AFE chutes were full for {num(sc.stats.AFE.overflow)} orders, which spilled to other wall departments.
            That is about {Math.ceil(sc.stats.AFE.overflow / (PACKERS * CHUTES))} more AFE wall(s).
          </p>
        )}
        {sc.stats.SMART_PACK.held > 0 && (
          <p className="warn">{num(sc.stats.SMART_PACK.held)} Smart Pack orders have nowhere to go and are not being packed.</p>
        )}

        <h2>Saved problems</h2>
        <table>
          <thead><tr><th>Problem</th><th>Count</th></tr></thead>
          <tbody>
            {history.map(([k, n]) => <tr key={k}><td>{label(k)}</td><td>{n}</td></tr>)}
          </tbody>
        </table>
      </section>
    </div>
  )
}

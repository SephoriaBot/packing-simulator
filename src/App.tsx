import { useEffect, useMemo, useRef, useState } from 'react'
import { build, BOXES, CHUTES, TOTE_SLOTS, DUNNAGE, TOLERANCE, type Scenario, type Order, type Item, type Opts, type Dept } from './sim'

type Leak = { id: number; kind: string; order_id: string; wall: number; chute: number; detail: string }
type Problem = { key: string; kind: string; text: string; fix?: { label: string; run: () => void } }

const DEFAULTS: Opts = { afeOrders: 8, spOrders: 8, afeWalls: 3, spStations: 2, sorterErr: 0.15 }
const NAME: Record<Dept, string> = { AFE: 'AFE', SMART_PACK: 'Smart Pack' }
const sum = (xs: Item[]) => xs.reduce((a, i) => a + i.w, 0)
const bagName = (id: string) => BOXES.find((b) => b.id === id)?.label ?? id
const label = (k: string) => k.replace(/_/g, ' ')
const PIC: Record<string, string> = { 'Phone case': '📱', Charger: '🔌', Mug: '☕', Notebook: '📓', Headphones: '🎧', 'Water bottle': '🥤', 'Desk lamp': '💡', Puzzle: '🧩' }

// Moves an item to another chute on the same wall, or removes it if no chute is given.
function moveItem(p: Scenario, it: Item, wall: number, chute?: number): Scenario {
  return {
    ...p,
    spots: p.spots.map((s) => {
      const rest = s.items.filter((x) => x.id !== it.id)
      return s.wall === wall && s.chute === chute ? { ...s, items: [...rest, it] } : { ...s, items: rest }
    }),
  }
}

export default function App() {
  const [opts, setOpts] = useState<Opts>(DEFAULTS)
  const [sc, setSc] = useState<Scenario>(() => build(DEFAULTS))
  const [wallId, setWallId] = useState(1)
  const [order, setOrder] = useState<Order | null>(null)
  const [scanned, setScanned] = useState<string[]>([])
  const [pkgId, setPkgId] = useState('')
  const [dun, setDun] = useState(DUNNAGE)
  const [result, setResult] = useState('')
  const [leaks, setLeaks] = useState<Leak[]>([])
  const [theme, setTheme] = useState<'day' | 'night'>('day')
  const [now, setNow] = useState(new Date())
  const [packed, setPacked] = useState(0)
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
    setOpts(next); setSc(build(next)); setOrder(null); setResult('')
  }

  const afeWalls = sc.walls.filter((w) => w.dept === 'AFE')
  const wallOrders = sc.orders.filter((o) => o.wall === wallId)
  const here = order ? sc.spots.find((s) => s.wall === order.wall && s.chute === order.chute)?.items ?? [] : []
  const queue = here.filter((i) => !scanned.includes(i.id))
  const seen = here.filter((i) => scanned.includes(i.id))
  const good = order ? seen.filter((i) => i.orderId === order.id) : []
  const missing = order ? order.items.filter((i) => !good.some((g) => g.id === i.id)) : []
  const aeBoxes = BOXES.filter((b) => b.dept === 'AFE')

  const open = (o: Order) => {
    setOrder(o); setScanned([]); setResult(''); setDun(DUNNAGE)
    if (o.dept !== 'AFE') {
      setPkgId(o.items.length > 2 ? 'RUM-M' : 'RUM-S')
      post(o, 'overflow', 'Smart Pack order overflowed to an AFE wall')
    } else setPkgId(o.pkg)
  }

  // Simulate scan: scans the next physical item sitting in this chute.
  const scan = () => {
    if (!queue.length) return
    startedAt.current ??= Date.now()
    setScanned((s) => [...s, queue[0].id])
  }

  const fix = (it: Item, kind: string, text: string, chute?: number) => {
    if (!order) return
    setSc((p) => moveItem(p, it, order.wall, chute))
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
        const loc = sc.spots.find((s) => s.wall === order.wall && s.items.some((x) => x.id === m.id))
        const t = `${m.sku} is missing${loc ? `. It is in Chute ${loc.chute}` : ' and is not on this wall'}.`
        problems.push({
          key: `miss-${m.id}`, kind: 'missing_item', text: t,
          fix: loc ? { label: `Take from Chute ${loc.chute}`, run: () => fix(m, 'missing_item', t, order.chute) } : undefined,
        })
      }
    }
  }

  // How far a package would put the weight from what the system expects.
  const delta = (o: Order, id: string) => {
    const w = BOXES.find((b) => b.id === id)?.weight ?? 0
    const assigned = BOXES.find((b) => b.id === o.pkg)?.weight ?? 0
    const d = sum(good) + w + dun - (sum(o.items) + assigned + DUNNAGE)
    return `${d > 0 ? '+' : ''}${d} g`
  }

  // What packing at this station would weigh compared with what the system expects.
  const equiv = (o: Order) => {
    const w = BOXES.find((b) => b.id === pkgId)?.weight ?? 0
    const items = sum(o.items)
    const exp = items + (BOXES.find((b) => b.id === o.pkg)?.weight ?? 0) + DUNNAGE
    const actual = items + w + dun
    const lo = exp - TOLERANCE
    const hi = exp + TOLERANCE
    const off = actual < lo ? lo - actual : actual > hi ? actual - hi : 0
    return { items, w, exp, actual, lo, hi, off, over: actual > hi, minD: Math.max(0, lo - items - w), maxD: hi - items - w }
  }

  const finish = () => {
    if (!order) return
    const box = BOXES.find((b) => b.id === pkgId)
    const actual = sum(good) + (box?.weight ?? 0) + dun
    const exp = sum(order.items) + (BOXES.find((b) => b.id === order.pkg)?.weight ?? 0) + DUNNAGE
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
              <p className="kv"><small>Wall</small>AFE {order.wall}</p>
              <p className="kv"><small>Chute</small>{order.chute}</p>
              <p className="kv"><small>Order</small>{order.id}</p>
              <p className="kv"><small>Scanned</small>{good.length} of {order.items.length}</p>
            </>
          ) : <p className="kv"><small>Pick a chute below</small></p>}
          <h3>Wall</h3>
          <select value={wallId} onChange={(e) => { setWallId(Number(e.target.value)); setOrder(null) }}>
            {afeWalls.map((w) => <option key={w.id} value={w.id}>AFE wall {w.id}</option>)}
          </select>
          <h3 style={{ marginTop: 14 }}>Chutes</h3>
          {wallOrders.map((o) => (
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
                    {aeBoxes.map((b) => (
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
                      At your station: {eq.items} g items + {eq.w} g {bagName(pkgId).toLowerCase()} + {dun} g dunnage = {eq.actual} g.{' '}
                      <strong className={eq.off ? 'warn' : 'ok'}>
                        {eq.off ? `${eq.off} g ${eq.over ? 'over' : 'under'}, it will kick out.` : 'This will pass.'}
                      </strong><br />
                      {eq.maxD >= eq.minD && eq.maxD >= 0
                        ? `Dunnage that fits with this bag: ${eq.minD} to ${eq.maxD} g.`
                        : 'No dunnage amount fits with this bag. It is too heavy.'}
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
          Smart Pack orders {opts.spOrders}{' '}
          <input type="range" min={0} max={16} value={opts.spOrders} onChange={(e) => update({ spOrders: Number(e.target.value) })} />
        </label>
        <label>
          Smart Pack stations open {opts.spStations}{' '}
          <input type="range" min={1} max={6} value={opts.spStations} onChange={(e) => update({ spStations: Number(e.target.value) })} />
        </label>
        <label>
          Sorter mistakes {Math.round(opts.sorterErr * 100)}%{' '}
          <input type="range" min={0} max={0.5} step={0.05} value={opts.sorterErr} onChange={(e) => update({ sorterErr: Number(e.target.value) })} />
        </label>

        <h2>Capacity this batch</h2>
        <table>
          <thead><tr><th>Department</th><th>Orders</th><th>Capacity</th><th>Overflowed</th><th>No wall</th></tr></thead>
          <tbody>
            {depts.map((d) => (
              <tr key={d}>
                <td>{NAME[d]}</td><td>{sc.stats[d].orders}</td><td>{sc.stats[d].capacity}</td>
                <td>{sc.stats[d].overflow}</td><td>{sc.stats[d].held}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {sc.stats.SMART_PACK.overflow > 0 && (
          <p className="warn">
            Smart Pack stations were full for {sc.stats.SMART_PACK.overflow} orders, so they were sent to wall
            departments. Each station holds {TOTE_SLOTS} orders, so {Math.ceil(sc.stats.SMART_PACK.overflow / TOTE_SLOTS)} more
            station(s) would stop it.
          </p>
        )}
        {sc.stats.AFE.overflow > 0 && (
          <p className="warn">
            AFE walls were full for {sc.stats.AFE.overflow} orders, which spilled to other wall departments.
            Opening {Math.ceil(sc.stats.AFE.overflow / CHUTES)} more AFE wall(s) would stop it.
          </p>
        )}
        {depts.map((d) => sc.stats[d].held > 0 && (
          <p key={`h${d}`} className="warn">{sc.stats[d].held} {NAME[d]} orders have no wall at all and are not being packed.</p>
        ))}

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

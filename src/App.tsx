import { useEffect, useMemo, useRef, useState } from 'react'
import {
  build, fitting, pkgOf, spotIdx, leakKickoutRate, DEPT_NAME, REPLACE_SECONDS,
  WALLS, PACKERS, CHUTES, AFE_CHUTES, DUNNAGE, TOLERANCE,
  type Scenario, type Order, type Item,
} from './sim'
import { LogLeak, LeakReport } from './Leaks'
import { initial, tick, status, forecast, speeds, chutesOpen, smartPackCapacity, MAX_PACKERS, MAX_SORTERS, PPW_LIMIT, type Controls, type Flow, type Plan } from './flow'

type Leak = { id: number; kind: string; order_id: string; wall: number; chute: number; detail: string }
type Problem = { key: string; kind: string; text: string; fix?: { label: string; run: () => void } }

const DEFAULT_CTL: Controls = { itemsPerOrder: 2.5, wallsOpen: 8, otherWalls: 8, pickRate: 26, packers: 40, packerRate: 100, spStations: 12, spArrivals: 2.8, sorters: 16, sorterRate: 300, inductors: 6, inductorRate: 900, floorDown: false, min99: false }
type Pin = Controls & { incomplete: number; ready: number; tote: number }
type Num = Exclude<keyof Pin, 'floorDown' | 'min99'>
// [key, label, min, max, step]
const SLIDERS: [Exclude<keyof Controls, 'floorDown' | 'min99'>, string, number, number, number][] = [
  ['wallsOpen', 'AFE walls open (of 14)', 1, 14, 1],
  ['otherWalls', 'Pack Batch and Problem Solve walls open', 0, 28, 1],
  ['pickRate', 'Orders pick sends per minute', 5, 120, 1],
  ['packers', `Packers working (of ${MAX_PACKERS})`, 0, MAX_PACKERS, 1],
  ['packerRate', 'Packer speed (items per hour)', 60, 300, 10],
  ['sorters', `Sorters working (of ${MAX_SORTERS})`, 0, MAX_SORTERS, 1],
  ['sorterRate', 'Sorter speed (items per hour, one item at a time)', 100, 400, 10],
  ['inductors', 'Inductors working', 0, 30, 1],
  ['inductorRate', 'Inductor speed (items per hour)', 800, 1000, 10],
  ['spStations', 'Tote stations open (Smart Pack and Pack Singles)', 1, 30, 1],
  ['spArrivals', 'Tote orders arriving per minute', 0, 6, 0.1],
  ['itemsPerOrder', 'Items in an average order', 1, 6, 0.5],
]
const SCENARIOS: { name: string; patch: Partial<Controls> }[] = [
  { name: 'Normal day', patch: {} },
  { name: 'Floor goes down', patch: { floorDown: true } },
  { name: 'Short on packers', patch: { packers: 24 } },
  { name: 'Short on sorters', patch: { sorters: 8 } },
  { name: 'Smart Pack backed up', patch: { spArrivals: 4.6, spStations: 8 } },
]

const PIC: Record<string, string> = { 'Phone case': '📱', Charger: '🔌', Mug: '☕', Notebook: '📓', Headphones: '🎧', 'Water bottle': '🥤', 'Desk lamp': '💡', Puzzle: '🧩' }
const sum = (xs: Item[]) => xs.reduce((a, i) => a + i.w, 0)
const label = (k: string) => k.replace(/_/g, ' ')
const bagName = (id: string) => pkgOf(id)?.label ?? id
const num = (n: number) => Math.round(n).toLocaleString()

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
  // simulation
  const [flow, setFlow] = useState(() => initial(DEFAULT_CTL.wallsOpen))
  const [ctl, setCtl] = useState<Controls>(DEFAULT_CTL)
  const [running, setRunning] = useState(false)
  const [speed, setSpeed] = useState(5)
  const [sorterErr, setSorterErr] = useState(0.1)
  // pack screen
  const [page, setPage] = useState<'log' | 'report' | 'pack' | 'sim' | 'predict'>('log')
  const [tol, setTol] = useState(TOLERANCE)
  const [pin, setPin] = useState<Pin>({ ...DEFAULT_CTL, incomplete: 200, ready: 250, tote: 20 })
  const [sc, setSc] = useState<Scenario>(() => build({ ready: initial(DEFAULT_CTL.wallsOpen).ready, leaks: 0, sorterErr: 0.1, wallsOpen: DEFAULT_CTL.wallsOpen }))
  const [wallId, setWallId] = useState(1)
  const [packerId, setPackerId] = useState(1)
  const [order, setOrder] = useState<Order | null>(null)
  const [scanned, setScanned] = useState<string[]>([])
  const [pkgId, setPkgId] = useState('')
  const [dun, setDun] = useState(DUNNAGE)
  const [result, setResult] = useState('')
  const [note, setNote] = useState('')
  const [leaks, setLeaks] = useState<Leak[]>([])
  const [theme, setTheme] = useState<'day' | 'night'>('day')
  const [now, setNow] = useState(new Date())
  const [packedItems, setPackedItems] = useState(0)
  const startedAt = useRef<number | null>(null)

  useEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t) }, [])
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setFlow((f) => { let n = f; for (let i = 0; i < speed; i++) n = tick(n, ctl); return n }), 500)
    return () => clearInterval(id)
  }, [running, speed, ctl])

  const loadLeaks = () =>
    fetch('/api/leaks').then((r) => r.json()).then((d) => setLeaks(Array.isArray(d) ? d : [])).catch(() => {})
  useEffect(() => { loadLeaks() }, [])
  const post = (o: Order, kind: string, detail: string) =>
    fetch('/api/leaks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, orderId: o.id, wall: o.wall, chute: o.chute, detail }),
    }).then(loadLeaks).catch(() => {})

  // The pack screen shows a snapshot of what the simulation looks like right now.
  const refresh = () => {
    setSc(build({ ready: Math.round(Math.min(flow.ready, chutesOpen(ctl))), leaks: Math.round(flow.leaks), sorterErr, wallsOpen: ctl.wallsOpen }))
    setWallId((w) => Math.min(w, ctl.wallsOpen))
    setOrder(null); setResult(''); setNote('')
  }
  const goPack = () => { refresh(); setPage('pack') }

  const stationOrders = sc.orders.filter((o) => o.wall === wallId && o.packer === packerId)
  const packerSpots = sc.spots.slice(spotIdx(wallId, packerId, 1), spotIdx(wallId, packerId, 1) + CHUTES)
  const here = order ? sc.spots[spotIdx(order.wall, order.packer, order.chute)].items : []
  const queue = here.filter((i) => !scanned.includes(i.id))
  const seen = here.filter((i) => scanned.includes(i.id))
  const good = order ? seen.filter((i) => i.orderId === order.id) : []
  const missing = order ? order.items.filter((i) => !good.some((g) => g.id === i.id)) : []
  const orderSize = (o: Order) => o.items.reduce((a, i) => a + i.size, 0)
  // The package that fits and weighs closest to what the system assigned.
  const bestPkgFor = (o: Order) => {
    const a = pkgOf(o.pkg)?.weight ?? 0
    return [...fitting(orderSize(o))].slice(0, 6).sort((x, y) => Math.abs(x.weight - a) - Math.abs(y.weight - a))[0]
  }

  const open = (o: Order) => {
    setOrder(o); setScanned([]); setResult(''); setDun(DUNNAGE); setNote('')
    if (o.dept !== 'AFE') {
      setPkgId(bestPkgFor(o).id)
      post(o, 'overflow', `${DEPT_NAME[o.dept]} order diverted to an AFE wall`)
      if (o.dept === 'PACK_SINGLES') post(o, 'package_not_stocked', 'Pack Singles package is not stocked at AFE')
    } else setPkgId(o.pkg)
  }

  const findLeak = () => {
    const l = sc.orders.find((o) => o.dept !== 'AFE')
    if (!l) { setNote('No Smart Pack or Pack Singles orders on AFE chutes right now. Back up the tote stations on the Simulation page to see some.'); return }
    setWallId(l.wall); setPackerId(l.packer); setOrder(null); setNote('')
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
    const lo = exp - tol
    const hi = exp + tol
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
    const passes = Math.abs(actual - exp) <= tol
    problems.forEach((p) => post(order, p.kind, `Unresolved: ${p.text}`))
    if (passes) setPackedItems((n) => n + good.length)
    setResult(
      `Expected ${exp} g (allowed ${exp - tol} to ${exp + tol}), actual ${actual} g. ` +
        `${passes ? 'Passes.' : `Kicked out, ${Math.abs(actual - exp)} g ${actual > exp ? 'over' : 'under'}.`}` +
        `${missing.length ? ' Packed short.' : ''}` +
        `${order.dept === 'PACK_SINGLES' ? ` Lost about ${REPLACE_SECONDS} s finding a package.` : ''}`,
    )
    if (!passes) post(order, 'weight_kickout', `${actual} g vs expected ${exp} g in ${pkgId}`)
  }

  const history = useMemo(() => {
    const m: Record<string, number> = {}
    leaks.forEach((l) => { m[l.kind] = (m[l.kind] ?? 0) + 1 })
    return Object.entries(m).sort((a, b) => b[1] - a[1])
  }, [leaks])

  const kickRate = useMemo(() => leakKickoutRate(tol), [tol])
  const eq = order ? equiv(order) : null
  const ready = !!order && queue.length === 0 && pkgId !== ''
  const lastId = scanned[scanned.length - 1]
  const centerItem = queue.length ? good.find((i) => i.id === lastId) : undefined
  const done = good.filter((i) => i.id !== centerItem?.id)
  const hours = startedAt.current ? (now.getTime() - startedAt.current) / 3600000 : 0
  const rate = packedItems > 0 && hours > 0 ? Math.round(packedItems / hours) : null
  const st = status(flow, ctl)
  const spCap = smartPackCapacity(ctl)
  const set = (patch: Partial<Controls>) => setCtl((c) => ({ ...c, ...patch }))

  const runScenario = (patch: Partial<Controls>) => {
    const next = { ...DEFAULT_CTL, ...patch }
    setCtl(next); setFlow(initial(next.wallsOpen)); setSpeed(5); setRunning(true)
  }

  // Predict page: run the model forward from numbers typed in, and compare fixes.
  const copyFromSim = () =>
    setPin({ ...ctl, incomplete: Math.round(flow.incomplete), ready: Math.round(flow.ready), tote: Math.round(flow.tote) })
  const pnum = (k: Num) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setPin((p) => ({ ...p, [k]: Math.max(0, Number(e.target.value) || 0) }))
  const pflow = (): Flow => ({ t: 0, free: Math.max(0, chutesOpen(pin) - pin.incomplete - pin.ready), incomplete: pin.incomplete, ready: pin.ready, tote: pin.tote, leaks: 0, packed: 0, diverted: 0, elsewhere: 0, held: 0 })
  const pctl: Controls = { itemsPerOrder: pin.itemsPerOrder, wallsOpen: pin.wallsOpen, otherWalls: pin.otherWalls, pickRate: pin.pickRate, packers: pin.packers, packerRate: pin.packerRate, spStations: pin.spStations, spArrivals: pin.spArrivals, sorters: pin.sorters, sorterRate: pin.sorterRate, inductors: pin.inductors, inductorRate: pin.inductorRate, floorDown: pin.floorDown, min99: pin.min99 }
  const options: { name: string; plan?: Plan }[] = [
    { name: 'Do nothing' },
    { name: 'Add 10 packers now', plan: { at: 0, patch: { packers: Math.min(MAX_PACKERS, pin.packers + 10) } } },
    { name: 'Start MINs 99 now', plan: { at: 0, patch: { min99: true } } },
    { name: 'Start MINs 99 in 30 min', plan: { at: 30, patch: { min99: true } } },
    { name: 'Add 5 sorters now', plan: { at: 0, patch: { sorters: Math.min(MAX_SORTERS, pin.sorters + 5) } } },
    { name: 'Open 4 more tote stations', plan: { at: 0, patch: { spStations: pin.spStations + 4 } } },
  ]
  const rows = page === 'predict' ? options.map((o) => ({ ...o, fc: forecast(pflow(), pctl, o.plan) })) : []
  const base = rows[0]?.fc
  const lockKey = (r: (typeof rows)[number]) => r.fc.lockIn ?? Infinity
  const best = rows.length ? [...rows.slice(1)].sort((a, b) => lockKey(b) - lockKey(a) || a.fc.held - b.fc.held || a.fc.diverted - b.fc.diverted)[0] : undefined
  const needsHelp = !!base && (base.lockIn !== null || base.warnIn !== null || base.diverted > 0)
  const mins = (n: number | null) => (n === null ? 'None in 4 h' : `${n} min`)

  return (
    <div className="app">
      <header className="top">
        <span>{page === 'pack' ? `Rate: ${rate ?? '--'} items/hr` : page === 'sim' ? `Simulation, minute ${flow.t}` : page === 'predict' ? 'Predict' : 'Leak tracker'}</span>
        <button onClick={() => setTheme(theme === 'day' ? 'night' : 'day')}>{theme === 'day' ? 'Night mode' : 'Day mode'}</button>
      </header>
      <nav className="tabs">
        <button className={page === 'log' ? 'on' : ''} onClick={() => setPage('log')}>Log a leak</button>
        <button className={page === 'report' ? 'on' : ''} onClick={() => setPage('report')}>Leak report</button>
        <button className={page === 'pack' ? 'on' : ''} onClick={goPack}>Pack screen</button>
        <button className={page === 'sim' ? 'on' : ''} onClick={() => setPage('sim')}>Simulation</button>
        <button className={page === 'predict' ? 'on' : ''} onClick={() => setPage('predict')}>Predict</button>
      </nav>

      {page === 'log' ? (
        <LogLeak />
      ) : page === 'report' ? (
        <LeakReport />
      ) : page === 'pack' ? (
        <>
          <div className="station">
            <label>Wall{' '}
              <select value={wallId} onChange={(e) => { setWallId(Number(e.target.value)); setOrder(null) }}>
                {Array.from({ length: ctl.wallsOpen }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
            </label>
            <label>Packer{' '}
              <select value={packerId} onChange={(e) => { setPackerId(Number(e.target.value)); setOrder(null) }}>
                {Array.from({ length: PACKERS }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
            </label>
            <button className="act alt" onClick={findLeak}>Find a leak</button>
            <button className="act alt" onClick={refresh}>Refresh orders</button>
            {note && <span className="warn">{note}</span>}
          </div>

          <div className="cols">
            <aside className="side left">
              <h3>Chutes with orders</h3>
              {stationOrders.length === 0 && <p className="kv"><small>None right now</small></p>}
              {stationOrders.map((o) => (
                <button key={o.id} className={`chip ${order?.id === o.id ? 'on' : ''}`} onClick={() => open(o)}>
                  Chute {o.chute}: {o.items.length} items
                  {o.dept !== 'AFE' && <span className="tag">{DEPT_NAME[o.dept]}</span>}
                </button>
              ))}
            </aside>

            <section className="center">
              {!order ? (
                <div>
                  <p className="sub">How to use this screen</p>
                  <p>1. Tap Find a leak.<br />2. Tap the chute with the orange tag on the left.<br />3. Press Simulate scan until the chute is empty.<br />4. If it is a leak, pick a package. Then press Complete pack.</p>
                </div>
              ) : (
                <>
                  <div className="big">{order.items.length} items</div>
                  <div className="sub">Chute {order.chute}</div>
                  <div className="pkg">Package: {bagName(order.pkg)}</div>

                  {order.dept !== 'AFE' && (
                    <div className="banner">
                      <strong>{DEPT_NAME[order.dept]} order on an AFE wall.</strong>{order.dept === 'PACK_SINGLES' && ` Its package is not stocked here, so finding a replacement costs about ${REPLACE_SECONDS} seconds.`} Pack it here in AFE material. The weight check does not change, so pick the package closest to the expected weight.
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
        </>
      ) : page === 'sim' ? (
        <section className="sim">
          <p>This page runs a pretend day at AFE. Tap a scenario to start it. The bar turns red when chutes lock.</p>
          <div className="switches">
            {SCENARIOS.map((sc2) => (
              <button key={sc2.name} className="act alt" onClick={() => runScenario(sc2.patch)}>{sc2.name}</button>
            ))}
          </div>

          <div className={`status ${st.level}`}>
            <strong>{st.level === 'ok' ? 'Running' : st.level === 'warn' ? 'Warning' : 'Locked'}.</strong> {st.text}
          </div>

          <div className="cards">
            <div className="card">
              <small>Empty chutes</small><strong>{num(flow.free)}</strong>
              <div className="meter"><div style={{ width: `${(flow.free / chutesOpen(ctl)) * 100}%` }} /></div>
              <small>of {num(chutesOpen(ctl))} on {ctl.wallsOpen} open walls</small>
            </div>
            <div className="card"><small>Orders waiting for items</small><strong>{num(flow.incomplete)}</strong><small>sort side</small></div>
            <div className="card"><small>Orders ready to pack</small><strong>{num(flow.ready)}</strong><small>pack side</small></div>
            <div className="card">
              <small>Tote orders waiting</small><strong>{num(flow.tote)}</strong>
              <div className="meter"><div style={{ width: `${Math.min(100, (flow.tote / Math.max(1, spCap)) * 100)}%` }} /></div>
              <small>room for {num(spCap)}</small>
            </div>
            <div className="card"><small>Tote orders on AFE chutes</small><strong>{num(flow.leaks)}</strong><small>the leaks</small></div>
            <div className="card"><small>Tote orders sent to other walls</small><strong>{num(flow.elsewhere)}</strong><small>Pack Batch, Problem Solve</small></div>
          </div>

          <div className="switches">
            <button className="act" onClick={() => setRunning(!running)}>{running ? 'Pause' : 'Play'}</button>
            {[1, 5, 20].map((n) => (
              <button key={n} className={`act ${speed === n ? '' : 'alt'}`} onClick={() => setSpeed(n)}>{n} min/sec</button>
            ))}
            <button className="act alt" onClick={() => { setFlow(initial(ctl.wallsOpen)); setRunning(false) }}>Reset</button>
          </div>
          <div className="switches">
            <button className={`act ${ctl.floorDown ? 'on' : 'alt'}`} onClick={() => set({ floorDown: !ctl.floorDown })}>Floor down: {ctl.floorDown ? 'on' : 'off'}</button>
            <button className={`act ${ctl.min99 ? 'on' : 'alt'}`} onClick={() => set({ min99: !ctl.min99 })}>MINs 99: {ctl.min99 ? 'on' : 'off'}</button>
          </div>

          <h2>How fast each step is</h2>
          <p><small>Orders per minute. A step slower than the others holds everything up. Orders are several items, but sorters and inductors handle one item at a time.</small></p>
          <table>
            <tbody>
              {(['pick', 'inductors', 'sorters', 'packers'] as const).map((k) => {
                const sp = speeds(ctl)
                const slowest = (['inductors', 'sorters', 'packers'] as const).reduce((a, b) => (sp[a] <= sp[b] ? a : b))
                return (
                  <tr key={k} style={k === slowest ? { fontWeight: 700 } : undefined}>
                    <td>{{ pick: 'Pick sends', inductors: 'Inductors', sorters: 'Sorters', packers: 'Packers' }[k]}</td>
                    <td>{sp[k].toFixed(0)} orders/min{k === slowest ? ' (slowest)' : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <p><small>At a {tol} g weight tolerance, about {Math.round(kickRate * 100)}% of leaked orders still get kicked out even when packed carefully. You told me about 20%, so adjust the tolerance in Advanced settings until this matches.</small></p>

          <details>
            <summary><strong>Advanced settings</strong></summary>
            {SLIDERS.map(([k, text, min, max, step]) => (
              <label key={k}>{text} {Number(ctl[k]).toFixed(step < 1 ? 1 : 0)}{' '}
                <input type="range" min={min} max={max} step={step} value={Number(ctl[k])} onChange={(e) => set({ [k]: Number(e.target.value) })} />
              </label>
            ))}
            <label>Weight check tolerance {tol} g{' '}
              <input type="range" min={5} max={100} step={5} value={tol} onChange={(e) => setTol(Number(e.target.value))} />
            </label>
            <label>Sorter mistakes {Math.round(sorterErr * 100)}% of items{' '}
              <input type="range" min={0} max={0.5} step={0.05} value={sorterErr} onChange={(e) => setSorterErr(Number(e.target.value))} />
            </label>
            <p><small>Pace, stations, sorter and inductor speed, and tote volume come from your estimates. Pick speed, headcounts, walls open and tote stations are guesses. Smart Pack and Pack Singles share one queue here, and leaks are split evenly. AFE rarely goes above {PPW_LIMIT} packable per wall.</small></p>
          </details>

          <details>
            <summary><strong>Saved problems</strong></summary>
            <table>
              <thead><tr><th>Problem</th><th>Count</th></tr></thead>
              <tbody>
                {history.map(([k, n]) => <tr key={k}><td>{label(k)}</td><td>{n}</td></tr>)}
              </tbody>
            </table>
          </details>
        </section>
      ) : (
        <section className="sim">
          <p>Type in how things look right now. The page forecasts when chutes would lock and which fix helps most.</p>
          <button className="act alt" onClick={copyFromSim}>Copy from simulation</button>
          {([
            ['incomplete', 'Orders waiting for items'],
            ['ready', 'Orders ready to pack'],
            ['tote', 'Tote orders waiting (Smart Pack and Pack Singles)'],
          ] as const).map(([k, text]) => (
            <label key={k}>{text}{' '}
              <input type="number" inputMode="numeric" min={0} value={pin[k]} onChange={pnum(k)} style={{ width: 90 }} />
            </label>
          ))}
          <div className="switches">
            <button className={`act ${pin.floorDown ? 'on' : 'alt'}`} onClick={() => setPin((p) => ({ ...p, floorDown: !p.floorDown }))}>Floor down: {pin.floorDown ? 'on' : 'off'}</button>
            <button className={`act ${pin.min99 ? 'on' : 'alt'}`} onClick={() => setPin((p) => ({ ...p, min99: !p.min99 }))}>MINs 99: {pin.min99 ? 'on' : 'off'}</button>
          </div>
          <details>
            <summary><strong>Staffing and speeds</strong></summary>
            {SLIDERS.map(([k, text, , , step]) => (
              <label key={k}>{text}{' '}
                <input type="number" inputMode="decimal" min={0} step={step} value={pin[k]} onChange={pnum(k as Num)} style={{ width: 90 }} />
              </label>
            ))}
          </details>
          {pin.incomplete + pin.ready > chutesOpen(pin) && <p className="warn">Those add up to more than the {num(chutesOpen(pin))} chutes on {pin.wallsOpen} open walls.</p>}

          {base && (
            <>
              <div className={`status ${base.lockIn !== null ? 'lock' : base.warnIn !== null ? 'warn' : ''}`}>
                <strong>At this pace:</strong>{' '}
                {base.lockIn !== null
                  ? `${base.lockText} It locks in about ${base.lockIn} minutes.`
                  : base.warnIn !== null
                    ? `No lock in the next 4 hours, but a warning in about ${base.warnIn} minutes.`
                    : 'No lock or warning in the next 4 hours.'}
                {base.leaksIn !== null && ` Tote orders start going to AFE in about ${base.leaksIn} minutes.`}
              </div>

              <h2>Compare fixes</h2>
              <table>
                <thead><tr><th>Option</th><th>Lock in</th><th>Sent to AFE</th><th>Held back</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.name} style={r === best && needsHelp ? { fontWeight: 700 } : undefined}>
                      <td>{r.name}</td><td>{mins(r.fc.lockIn)}</td><td>{num(r.fc.diverted)}</td><td>{num(r.fc.held)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {best && needsHelp && (
                <p className="ok">
                  Best here: {best.name}.{best.fc.held > 0 && ` It holds back about ${num(best.fc.held)} orders over 4 hours, but keeps chutes from locking.`}
                </p>
              )}
              <p><small>Held back is orders pick could not send. Orders held by MINs 99 can go out again when things clear. Orders stuck in locked chutes cannot move until their items arrive.</small></p>
              {!needsHelp && <p className="ok">Nothing needs fixing at these numbers.</p>}
              <p><small>This is only as accurate as the numbers you type in and the model's guesses. Use it to compare options, not as an exact clock.</small></p>
            </>
          )}
        </section>
      )}
    </div>
  )
}

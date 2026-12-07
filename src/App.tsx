
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  build, fitting, pkgOf, spotIdx,
  WALLS, PACKERS, CHUTES, AFE_CHUTES, DUNNAGE, TOLERANCE,
  type Scenario, type Order, type Item,
} from './sim'
import { LogLeak, LeakReport } from './Leaks'
import { Present } from './Present'
import {
  DEFAULT_CTL, initial, tick, status, forecast, speeds, chutesOpen,
  smartPackCapacity, MAX_PACKERS, MAX_SORTERS, PPW_LIMIT,
  type Controls, type Flow, type Plan,
} from './flow'

type Leak = {
  id: number
  kind: string
  order_id: string
  wall: number
  chute: number
  detail: string
}

type Problem = {
  key: string
  kind: string
  text: string
  fix?: { label: string; run: () => void }
}

type Pin = Controls & { incomplete: number; ready: number; tote: number }
type Num = Exclude<keyof Pin, 'floorDown' | 'min99'>

const SLIDERS: [
  Exclude<keyof Controls, 'floorDown' | 'min99'>,
  string,
  number,
  number,
  number
][] = [
  ['wallsOpen', 'AFE walls open (of 14)', 1, 14, 1],
  ['otherWalls', 'Pack Batch and Problem Solve walls open', 0, 28, 1],
  ['shipmentsPerHour', 'Shipments per hour', 100, 6000, 60],
  ['packers', `Packers working (of ${MAX_PACKERS})`, 0, MAX_PACKERS, 1],
  ['packerRate', 'Packer speed (items per hour)', 60, 300, 10],
  ['sorters', `Sorters working (of ${MAX_SORTERS})`, 0, MAX_SORTERS, 1],
  ['sorterRate', 'Sorter speed (items per hour, one item at a time)', 100, 400, 10],
  ['inductors', 'Inductors working', 0, 30, 1],
  ['inductorRate', 'Inductor speed (items per hour)', 800, 1000, 10],
  ['spStations', 'Tote stations open', 1, 30, 1],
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

const PIC: Record<string, string> = {
  'Phone case': '📱',
  Charger: '🔌',
  Mug: '☕',
  Notebook: '📓',
  Headphones: '🎧',
  'Water bottle': '🥤',
  'Desk lamp': '💡',
  Puzzle: '🧩',
}

const sum = (xs: Item[]) => xs.reduce((a, i) => a + i.w, 0)
const label = (k: string) => k.replace(/_/g, ' ')
const bagName = (id: string) => pkgOf(id)?.label ?? id
const num = (n: number) => Math.round(n).toLocaleString()
const deptName = (dept: string) =>
  (DEPT_NAME as Record<string, string>)[dept] ?? dept.replace(/_/g, ' ')

function moveItem(p: Scenario, it: Item, o: Order, chute?: number): Scenario {
  const base = spotIdx(o.wall, o.packer, 1)
  const spots = p.spots.slice()

  for (let i = base; i < base + CHUTES; i++) {
    const s = spots[i]
    const rest = s.items.filter((x) => x.id !== it.id)

    if (s.chute === chute) {
      spots[i] = { ...s, items: [...rest, it] }
    } else if (rest.length !== s.items.length) {
      spots[i] = { ...s, items: rest }
    }
  }

  return { ...p, spots }
}

export default function App() {
  const [flow, setFlow] = useState(() => initial(DEFAULT_CTL.wallsOpen))
  const [ctl, setCtl] = useState<Controls>(DEFAULT_CTL)
  const [running, setRunning] = useState(false)
  const [speed, setSpeed] = useState(5)
  const [sorterErr, setSorterErr] = useState(0.1)

  const [page, setPage] = useState<'present' | 'log' | 'report' | 'pack' | 'sim' | 'predict'>('present')

  // Estimates are adjustable and are not represented as confirmed company costs.
  const [baseKick, setBaseKick] = useState(0.17)
  const [slamMin, setSlamMin] = useState(5)
  const [recoveryAvg, setRecoveryAvg] = useState(5)
  const [recoveryWiggle, setRecoveryWiggle] = useState(1)
  const [hourlyRate, setHourlyRate] = useState(22)
  const [upgradeCost, setUpgradeCost] = useState(8)
  const [upgradeExposureMin, setUpgradeExposureMin] = useState(90)
  const [upgradeExposureMax, setUpgradeExposureMax] = useState(100)

  const [pin, setPin] = useState<Pin>({
    ...DEFAULT_CTL,
    incomplete: 200,
    ready: 250,
    tote: 20,
  })

  const [sc, setSc] = useState<Scenario>(() =>
    build({
      ready: initial(DEFAULT_CTL.wallsOpen).ready,
      leaks: 0,
      sorterErr: 0.1,
      wallsOpen: DEFAULT_CTL.wallsOpen,
    }),
  )

  const [wallId, setWallId] = useState(1)
  const [packerId, setPackerId] = useState(1)
  const [order, setOrder] = useState<Order | null>(null)
  const [scanned, setScanned] = useState<string[]>([])
  const [pkgId, setPkgId] = useState('')
  const [result, setResult] = useState('')
  const [note, setNote] = useState('')
  const [leaks, setLeaks] = useState<Leak[]>([])
  const [theme, setTheme] = useState<'day' | 'night'>('day')
  const [now, setNow] = useState(new Date())
  const [packedItems, setPackedItems] = useState(0)

  const startedAt = useRef<number | null>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    if (!running) return

    const id = setInterval(() => {
      setFlow((f) => {
        let n = f
        for (let i = 0; i < speed; i++) n = tick(n, ctl)
        return n
      })
    }, 500)

    return () => clearInterval(id)
  }, [running, speed, ctl])

  const loadLeaks = () =>
    fetch('/api/leaks')
      .then((r) => r.json())
      .then((d) => setLeaks(Array.isArray(d) ? d : []))
      .catch(() => {})

  useEffect(() => {
    loadLeaks()
  }, [])

  const post = (
    o: Order,
    kind: string,
    detail: string,
    extra: Record<string, unknown> = {},
  ) =>
    fetch('/api/leaks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind,
        orderId: o.id,
        wall: o.wall,
        chute: o.chute,
        sourceDept: o.dept,
        detail,
        ...extra,
      }),
    })
      .then(loadLeaks)
      .catch(() => {})

  const refresh = () => {
    setSc(
      build({
        ready: Math.round(Math.min(flow.ready, chutesOpen(ctl))),
        leaks: Math.round(flow.leaks),
        sorterErr,
        wallsOpen: ctl.wallsOpen,
      }),
    )
    setWallId((w) => Math.max(1, Math.min(w, ctl.wallsOpen)))
    setOrder(null)
    setResult('')
    setNote('')
  }

  const goPack = () => {
    refresh()
    setPage('pack')
  }

  const stationOrders = sc.orders.filter(
    (o) => o.wall === wallId && o.packer === packerId,
  )

  const packerSpots = sc.spots.slice(
    spotIdx(wallId, packerId, 1),
    spotIdx(wallId, packerId, 1) + CHUTES,
  )

  const here = order
    ? sc.spots[spotIdx(order.wall, order.packer, order.chute)].items
    : []

  const queue = here.filter((i) => !scanned.includes(i.id))
  const seen = here.filter((i) => scanned.includes(i.id))
  const good = order ? seen.filter((i) => i.orderId === order.id) : []

  const missing = order
    ? order.items.filter((i) => !good.some((g) => g.id === i.id))
    : []

  const open = (o: Order) => {
    setOrder(o)
    setScanned([])
    setResult('')
    setNote('')
    setPkgId(o.pkg)
  }

  const findLeak = () => {
    const l = sc.orders.find((o) => o.dept !== 'AFE')

    if (!l) {
      setNote('No non-AFE shipments are on AFE chutes right now. Increase tote arrivals on the Simulation page to generate some.')
      return
    }

    setWallId(l.wall)
    setPackerId(l.packer)
    setOrder(null)
    setNote('')
  }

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
        key: it.id,
        kind: 'wrong_chute',
        text: t,
        fix: home
          ? {
              label: `Move to Chute ${home.chute}`,
              run: () => fix(it, 'wrong_chute', t, home.chute),
            }
          : undefined,
      })
    }

    if (!queue.length) {
      for (const m of missing) {
        const loc = packerSpots.find((s) =>
          s.items.some((x) => x.id === m.id),
        )

        const t = `${m.sku} is missing${loc ? `. It is in Chute ${loc.chute}` : ' and is not behind you'}.`

        problems.push({
          key: `miss-${m.id}`,
          kind: 'missing_item',
          text: t,
          fix: loc
            ? {
                label: `Take from Chute ${loc.chute}`,
                run: () => fix(m, 'missing_item', t, order.chute),
              }
            : undefined,
        })
      }
    }
  }

  const finish = () => {
    if (!order) return

    problems.forEach((p) =>
      post(order, p.kind, `Unresolved: ${p.text}`),
    )

    // Any shipment originating outside AFE is rejected automatically at SLAM.
    // This is a department-routing rejection, not a weight kickout.
    if (order.dept !== 'AFE') {
      const recoveryMin = Math.max(
        0.5,
        recoveryAvg + (Math.random() * 2 - 1) * recoveryWiggle,
      )

      const exposurePercent =
        upgradeExposureMin +
        Math.random() * (upgradeExposureMax - upgradeExposureMin)

      const laborCost = (recoveryMin / 60) * hourlyRate
      const upgradeCostEstimate = upgradeCost * (exposurePercent / 100)

      const department = deptName(order.dept)

      setResult(
        `Automatically rejected at SLAM. Originating department: ${department}. ` +
        `The shipment is marked for recovery and repacking. ` +
        `Estimated recovery: ${recoveryMin.toFixed(1)} minutes. ` +
        `Estimated labor: $${laborCost.toFixed(2)}. ` +
        `Estimated shipping-upgrade exposure: $${upgradeCostEstimate.toFixed(2)}.`,
      )

      post(
        order,
        'cross_department_slam_rejection',
        `${department} shipment rejected at SLAM because its originating department is not AFE. Automatically marked for recovery and repacking.`,
        {
          recoveryMin: Number(recoveryMin.toFixed(2)),
          laborCost: Number(laborCost.toFixed(2)),
          upgradeCost: Number(upgradeCostEstimate.toFixed(2)),
          upgradeExposurePercent: Number(exposurePercent.toFixed(1)),
          cptAtRisk: true,
          recoveryRequired: true,
        },
      )

      return
    }

    // AFE shipments proceed through packing. The weight check happens at SLAM,
    // where the shipping label/address is applied, not at the packing wall.
    const actual =
      sum(good) +
      (pkgOf(pkgId)?.weight ?? 0) +
      DUNNAGE

    const expected =
      sum(order.items) +
      (pkgOf(order.pkg)?.weight ?? 0) +
      DUNNAGE

    const passes = Math.abs(actual - expected) <= TOLERANCE

    if (passes) setPackedItems((n) => n + good.length)

    setResult(
      `SLAM weight check: expected ${expected} g (allowed ${expected - TOLERANCE} to ${expected + TOLERANCE}), actual ${actual} g. ` +
      `${passes ? 'Passes.' : `Rejected at SLAM: ${Math.abs(actual - expected)} g ${actual > expected ? 'over' : 'under'} the expected weight.`}` +
      `${missing.length ? ' Packed short.' : ''}`,
    )

    if (!passes) {
      post(
        order,
        'weight_kickout',
        `SLAM weight discrepancy: ${actual} g vs expected ${expected} g in ${pkgId}`,
      )
    }
  }

  const history = useMemo(() => {
    const m: Record<string, number> = {}

    leaks.forEach((l) => {
      m[l.kind] = (m[l.kind] ?? 0) + 1
    })

    return Object.entries(m).sort((a, b) => b[1] - a[1])
  }, [leaks])

  const ready = !!order && queue.length === 0
  const leakKicks = flow.diverted
  const kicks =
    leakKicks +
    Math.max(0, flow.packed - leakKicks) * baseKick

  const slamHours = (kicks * slamMin) / 60
  const leakHours = (leakKicks * slamMin) / 60

  // Financial projections use the simulated cross-department rejection count.
  const recoveryHours = (leakKicks * recoveryAvg) / 60
  const recoveryLaborCost = recoveryHours * hourlyRate
  const averageExposure =
    (upgradeExposureMin + upgradeExposureMax) / 2 / 100

  const upgradeCostExposure =
    leakKicks * upgradeCost * averageExposure

  const totalImpact =
    recoveryLaborCost + upgradeCostExposure

  const lastId = scanned[scanned.length - 1]
  const centerItem = queue.length
    ? good.find((i) => i.id === lastId)
    : undefined

  const done = good.filter((i) => i.id !== centerItem?.id)

  const hours = startedAt.current
    ? (now.getTime() - startedAt.current) / 3600000
    : 0

  const rate =
    packedItems > 0 && hours > 0
      ? Math.round(packedItems / hours)
      : null

  const st = status(flow, ctl)
  const spCap = smartPackCapacity(ctl)

  const set = (patch: Partial<Controls>) =>
    setCtl((c) => ({ ...c, ...patch }))

  const runScenario = (patch: Partial<Controls>) => {
    const next = { ...DEFAULT_CTL, ...patch }
    setCtl(next)
    setFlow(initial(next.wallsOpen))
    setSpeed(5)
    setRunning(true)
  }

  const copyFromSim = () =>
    setPin({
      ...ctl,
      incomplete: Math.round(flow.incomplete),
      ready: Math.round(flow.ready),
      tote: Math.round(flow.tote),
    })

  const pnum = (k: Num) =>
    (e: React.ChangeEvent<HTMLInputElement>) =>
      setPin((p) => ({
        ...p,
        [k]: Math.max(0, Number(e.target.value) || 0),
      }))

  const pflow = (): Flow => ({
  t: 0,
  free: Math.max(0, chutesOpen(pin) - pin.incomplete - pin.ready),
  incomplete: pin.incomplete,
  ready: pin.ready,
  tote: pin.tote,
  leaks: 0,
  packed: 0,
  diverted: 0,
  elsewhere: 0,
  held: 0,
  divertedByDept: {},
  elsewhereByDept: {},
})

  const pctl: Controls = {
  itemsPerOrder: pin.itemsPerOrder,
  wallsOpen: pin.wallsOpen,
  otherWalls: pin.otherWalls,
  shipmentsPerHour: pin.shipmentsPerHour,
  packers: pin.packers,
  packerRate: pin.packerRate,
  spStations: pin.spStations,
  spArrivals: pin.spArrivals,
  sorters: pin.sorters,
  sorterRate: pin.sorterRate,
  inductors: pin.inductors,
  inductorRate: pin.inductorRate,
  floorDown: pin.floorDown,
  min99: pin.min99,
}

  const options: { name: string; plan?: Plan }[] = [
    { name: 'Do nothing' },
    {
      name: 'Add 10 packers now',
      plan: {
        at: 0,
        patch: { packers: Math.min(MAX_PACKERS, pin.packers + 10) },
      },
    },
    { name: 'Start MINs 99 now', plan: { at: 0, patch: { min99: true } } },
    { name: 'Start MINs 99 in 30 min', plan: { at: 30, patch: { min99: true } } },
    {
      name: 'Add 5 sorters now',
      plan: {
        at: 0,
        patch: { sorters: Math.min(MAX_SORTERS, pin.sorters + 5) },
      },
    },
    {
      name: 'Open 4 more tote stations',
      plan: { at: 0, patch: { spStations: pin.spStations + 4 } },
    },
  ]

  const rows =
    page === 'predict'
      ? options.map((o) => ({
          ...o,
          fc: forecast(pflow(), pctl, o.plan),
        }))
      : []

  const base = rows[0]?.fc

  const lockKey = (r: (typeof rows)[number]) =>
    r.fc.lockIn ?? Infinity

  const best = rows.length
    ? [...rows.slice(1)].sort(
        (a, b) =>
          lockKey(b) - lockKey(a) ||
          a.fc.held - b.fc.held ||
          a.fc.diverted - b.fc.diverted,
      )[0]
    : undefined

  const needsHelp =
    !!base &&
    (base.lockIn !== null || base.warnIn !== null || base.diverted > 0)

  const mins = (n: number | null) =>
    n === null ? 'None in 4 h' : `${n} min`

  return (
    <div className="app">
      <header className="top">
        <span>
          {page === 'pack'
            ? `Rate: ${rate ?? '--'} items/hr`
            : page === 'sim'
              ? `Simulation, minute ${flow.t}`
              : page === 'predict'
                ? 'Predict'
                : 'Leak tracker'}
        </span>

        <button onClick={() => setTheme(theme === 'day' ? 'night' : 'day')}>
          {theme === 'day' ? 'Night mode' : 'Day mode'}
        </button>
      </header>

      <nav className="tabs">
        <button className={page === 'present' ? 'on' : ''} onClick={() => setPage('present')}>Walkthrough</button>
        <button className={page === 'log' ? 'on' : ''} onClick={() => setPage('log')}>Log a leak</button>
        <button className={page === 'report' ? 'on' : ''} onClick={() => setPage('report')}>Leak report</button>
        <button className={page === 'pack' ? 'on' : ''} onClick={goPack}>Pack screen</button>
        <button className={page === 'sim' ? 'on' : ''} onClick={() => setPage('sim')}>Simulation</button>
        <button className={page === 'predict' ? 'on' : ''} onClick={() => setPage('predict')}>Predict</button>
      </nav>

      {page === 'present' ? (
        <Present go={(p) => (p === 'pack' ? goPack() : setPage(p))} />
      ) : page === 'log' ? (
        <LogLeak />
      ) : page === 'report' ? (
        <LeakReport />
      ) : page === 'pack' ? (
        <>
          <div className="station">
            <label>
              Wall{' '}
              <select
                value={wallId}
                onChange={(e) => {
                  setWallId(Number(e.target.value))
                  setOrder(null)
                }}
              >
                {Array.from({ length: ctl.wallsOpen }, (_, i) => (
                  <option key={i} value={i + 1}>{i + 1}</option>
                ))}
              </select>
            </label>

            <label>
              Packer{' '}
              <select
                value={packerId}
                onChange={(e) => {
                  setPackerId(Number(e.target.value))
                  setOrder(null)
                }}
              >
                {Array.from({ length: PACKERS }, (_, i) => (
                  <option key={i} value={i + 1}>{i + 1}</option>
                ))}
              </select>
            </label>

            <button className="act alt" onClick={findLeak}>Find a leak</button>
            <button className="act alt" onClick={refresh}>Refresh orders</button>
            {note && <span className="warn">{note}</span>}
          </div>

          <div className="cols">
            <aside className="side left">
              <h3>Chutes with orders</h3>

              {stationOrders.length === 0 && (
                <p className="kv"><small>None right now</small></p>
              )}

              {stationOrders.map((o) => (
                <button
                  key={o.id}
                  className={`chip ${order?.id === o.id ? 'on' : ''}`}
                  onClick={() => open(o)}
                >
                  Chute {o.chute}: {o.items.length} items
                  {o.dept !== 'AFE' && (
                    <span className="tag">{deptName(o.dept)}</span>
                  )}
                </button>
              ))}
            </aside>

            <section className="center">
              {!order ? (
                <div>
                  <p className="sub">How to use this screen</p>
                  <p>
                    1. Tap Find a leak.
                    <br />
                    2. Tap the chute with the orange tag on the left.
                    <br />
                    3. Press Simulate scan until the chute is empty.
                    <br />
                    4. Press Complete pack. Non-AFE shipments are automatically rejected at SLAM and marked for recovery.
                  </p>
                </div>
              ) : (
                <>
                  <div className="big">{order.items.length} items</div>
                  <div className="sub">Chute {order.chute}</div>
                  <div className="pkg">Package: {bagName(order.pkg)}</div>

                  {order.dept !== 'AFE' && (
                    <div className="banner">
                      <strong>{deptName(order.dept)} shipment on an AFE wall.</strong>{' '}
                      This shipment will be automatically rejected at SLAM because its originating department is not AFE. It will be marked for recovery and repacking, regardless of package size or weight.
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
                      {p.fix && (
                        <button className="act alt" onClick={p.fix.run}>
                          {p.fix.label}
                        </button>
                      )}
                    </div>
                  ))}

                  {queue.length === 0 && problems.length === 0 && (
                    <p className="ok">All items scanned. Ready to pack.</p>
                  )}

                  {result && (
                    <p className={result.includes('Rejected') || result.includes('rejected') ? 'warn' : 'ok'}>
                      {result}
                    </p>
                  )}
                </>
              )}
            </section>

            <aside className="side right">
              <h3>Completed</h3>

              {done.length === 0 && (
                <p className="kv"><small>No items yet</small></p>
              )}

              {done.map((i) => (
                <div key={i.id} className="row">
                  <span className="pic">{PIC[i.sku] ?? '📦'}</span>
                  {i.sku}
                </div>
              ))}
            </aside>
          </div>

          <footer className="bottom">
            <span>
              {now.toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
              })}
            </span>

            <span>
              <button
                className="act alt"
                onClick={scan}
                disabled={!order || !queue.length}
              >
                Simulate scan
              </button>

              <button
                className="act"
                onClick={finish}
                disabled={!ready}
              >
                {missing.length && !queue.length ? 'Pack short' : 'Complete pack'}
              </button>
            </span>
          </footer>
        </>
      ) : page === 'sim' ? (
        <section className="sim">
          <p>
            This page models shipment flow through the operation. Tap a scenario to start it. The bar turns red when chutes lock.
          </p>

          <div className="switches">
            {SCENARIOS.map((sc2) => (
              <button
                key={sc2.name}
                className="act alt"
                onClick={() => runScenario(sc2.patch)}
              >
                {sc2.name}
              </button>
            ))}
          </div>

          <div className={`status ${st.level}`}>
            <strong>
              {st.level === 'ok' ? 'Running' : st.level === 'warn' ? 'Warning' : 'Locked'}.
            </strong>{' '}
            {st.text}
          </div>

          <div className="cards">
            <div className="card">
              <small>Empty chutes</small>
              <strong>{num(flow.free)}</strong>
              <div className="meter">
                <div style={{ width: `${(flow.free / Math.max(1, chutesOpen(ctl))) * 100}%` }} />
              </div>
              <small>of {num(chutesOpen(ctl))} on {ctl.wallsOpen} open walls</small>
            </div>

            <div className="card">
              <small>Orders waiting for items</small>
              <strong>{num(flow.incomplete)}</strong>
              <small>Sort side</small>
            </div>

            <div className="card">
              <small>Orders ready to pack</small>
              <strong>{num(flow.ready)}</strong>
              <small>Pack side</small>
            </div>

            <div className="card">
              <small>Tote orders waiting</small>
              <strong>{num(flow.tote)}</strong>
              <div className="meter">
                <div style={{ width: `${Math.min(100, (flow.tote / Math.max(1, spCap)) * 100)}%` }} />
              </div>
              <small>Room for {num(spCap)}</small>
            </div>

            <div className="card">
              <small>Tote orders on AFE chutes</small>
              <strong>{num(flow.leaks)}</strong>
              <small>Cross-department shipments</small>
            </div>

            <div className="card">
              <small>Tote orders sent to other walls</small>
              <strong>{num(flow.elsewhere)}</strong>
              <small>Other processing areas</small>
            </div>
          </div>

          {flow.packed >= 50 && (
            <div className="status">
              <strong>SLAM processing.</strong>{' '}
              Of {num(flow.packed)} packages so far, an estimated {num(kicks)} ({Math.round((kicks / flow.packed) * 100)}%) require some type of SLAM intervention, about {slamHours.toFixed(1)} hours of estimated work.
              Cross-department shipments account for {num(leakKicks)} of those, or {leakHours.toFixed(1)} estimated SLAM hours using the general SLAM time setting.
            </div>
          )}

          <h2>Estimated impact of cross-department rejections</h2>

          <div className="cards">
            <div className="card">
              <small>Cross-department shipments rejected</small>
              <strong>{num(leakKicks)}</strong>
            </div>

            <div className="card">
              <small>Shipments delayed / CPT at risk</small>
              <strong>{num(leakKicks)}</strong>
              <small>At-risk estimate, not confirmed missed CPTs</small>
            </div>

            <div className="card">
              <small>Average recovery time</small>
              <strong>{recoveryAvg.toFixed(1)} min</strong>
              <small>Per rejected shipment</small>
            </div>

            <div className="card">
              <small>Total recovery time</small>
              <strong>{recoveryHours.toFixed(1)} hrs</strong>
              <small>Estimated</small>
            </div>

            <div className="card">
              <small>Recovery labor cost</small>
              <strong>${recoveryLaborCost.toFixed(2)}</strong>
              <small>Estimated</small>
            </div>

            <div className="card">
              <small>Shipping-upgrade cost exposure</small>
              <strong>${upgradeCostExposure.toFixed(2)}</strong>
              <small>Estimated expected cost</small>
            </div>

            <div className="card">
              <small>Total estimated financial impact</small>
              <strong>${totalImpact.toFixed(2)}</strong>
              <small>Labor plus shipping-upgrade exposure</small>
            </div>
          </div>

          <div className="switches">
            <button className="act" onClick={() => setRunning(!running)}>
              {running ? 'Pause' : 'Play'}
            </button>

            {[1, 5, 20].map((n) => (
              <button
                key={n}
                className={`act ${speed === n ? '' : 'alt'}`}
                onClick={() => setSpeed(n)}
              >
                {n} min/sec
              </button>
            ))}

            <button
              className="act alt"
              onClick={() => {
                setFlow(initial(ctl.wallsOpen))
                setRunning(false)
              }}
            >
              Reset
            </button>
          </div>

          <div className="switches">
            <button
              className={`act ${ctl.floorDown ? 'on' : 'alt'}`}
              onClick={() => set({ floorDown: !ctl.floorDown })}
            >
              Floor down: {ctl.floorDown ? 'on' : 'off'}
            </button>

            <button
              className={`act ${ctl.min99 ? 'on' : 'alt'}`}
              onClick={() => set({ min99: !ctl.min99 })}
            >
              MINs 99: {ctl.min99 ? 'on' : 'off'}
            </button>
          </div>

          <h2>How fast each step is</h2>
          <p>
            <small>
              Orders per minute. A step slower than the others holds everything up. Sorters and inductors handle individual items.
            </small>
          </p>

          <table>
            <tbody>
              {(['pick', 'inductors', 'sorters', 'packers'] as const).map((k) => {
                const sp = speeds(ctl)
                const slowest = (
                  ['inductors', 'sorters', 'packers'] as const
                ).reduce((a, b) => (sp[a] <= sp[b] ? a : b))

                return (
                  <tr
                    key={k}
                    style={k === slowest ? { fontWeight: 700 } : undefined}
                  >
                    <td>
                      {{
                        pick: 'Pick sends',
                        inductors: 'Inductors',
                        sorters: 'Sorters',
                        packers: 'Packers',
                      }[k]}
                    </td>
                    <td>
                      {sp[k].toFixed(0)} orders/min
                      {k === slowest ? ' (slowest)' : ''}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <details>
            <summary><strong>Advanced settings</strong></summary>

            {SLIDERS.map(([k, text, min, max, step]) => (
              <label key={k}>
                {text} {Number(ctl[k]).toFixed(step < 1 ? 1 : 0)}{' '}
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={Number(ctl[k])}
                  onChange={(e) => set({ [k]: Number(e.target.value) })}
                />
              </label>
            ))}

            <h3>SLAM and recovery estimates</h3>

            <label>
              Other kickouts (not cross-department rejections): {Math.round(baseKick * 100)}%
              <input
                type="range"
                min={0}
                max={0.4}
                step={0.01}
                value={baseKick}
                onChange={(e) => setBaseKick(Number(e.target.value))}
              />
            </label>

            <label>
              General SLAM minutes per kickout: {slamMin}
              <input
                type="range"
                min={1}
                max={30}
                value={slamMin}
                onChange={(e) => setSlamMin(Number(e.target.value))}
              />
            </label>

            <label>
              Average recovery / repacking time: {recoveryAvg} minutes
              <input
                type="range"
                min={1}
                max={30}
                step={0.5}
                value={recoveryAvg}
                onChange={(e) => setRecoveryAvg(Number(e.target.value))}
              />
            </label>

            <label>
              Recovery-time variation: ±{recoveryWiggle} minutes
              <input
                type="range"
                min={0}
                max={10}
                step={0.5}
                value={recoveryWiggle}
                onChange={(e) => setRecoveryWiggle(Number(e.target.value))}
              />
            </label>

            <label>
              Employee hourly rate: ${hourlyRate.toFixed(2)}
              <input
                type="range"
                min={10}
                max={50}
                step={0.5}
                value={hourlyRate}
                onChange={(e) => setHourlyRate(Number(e.target.value))}
              />
            </label>

            <label>
              Average shipping-upgrade cost: ${upgradeCost.toFixed(2)}
              <input
                type="range"
                min={0}
                max={50}
                step={0.5}
                value={upgradeCost}
                onChange={(e) => setUpgradeCost(Number(e.target.value))}
              />
            </label>

            <label>
              Minimum upgrade-cost exposure: {upgradeExposureMin}%
              <input
                type="range"
                min={0}
                max={100}
                value={upgradeExposureMin}
                onChange={(e) =>
                  setUpgradeExposureMin(
                    Math.min(Number(e.target.value), upgradeExposureMax),
                  )
                }
              />
            </label>

            <label>
              Maximum upgrade-cost exposure: {upgradeExposureMax}%
              <input
                type="range"
                min={0}
                max={100}
                value={upgradeExposureMax}
                onChange={(e) =>
                  setUpgradeExposureMax(
                    Math.max(Number(e.target.value), upgradeExposureMin),
                  )
                }
              />
            </label>

            <label>
              Sorter mistakes: {Math.round(sorterErr * 100)}% of items
              <input
                type="range"
                min={0}
                max={0.5}
                step={0.05}
                value={sorterErr}
                onChange={(e) => setSorterErr(Number(e.target.value))}
              />
            </label>

            <p>
              <small>
                Recovery time, hourly rate, and shipping-upgrade costs are estimates. Upgrade exposure defaults to 90–100% because the cost may still be incurred even if a customer cancels. Adjust these values to match better information. CPT-at-risk is an estimate of delayed shipments, not a count of confirmed missed CPTs.
              </small>
            </p>

            <p>
              <small>
                The model uses your selected staffing, speeds, wall count, tote stations, and shipment volume. AFE rarely goes above {PPW_LIMIT} packable per wall.
              </small>
            </p>
          </details>

          <details>
            <summary><strong>Saved problems</strong></summary>

            <table>
              <thead>
                <tr><th>Problem</th><th>Count</th></tr>
              </thead>
              <tbody>
                {history.map(([k, n]) => (
                  <tr key={k}>
                    <td>{label(k)}</td>
                    <td>{n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>
      ) : (
        <section className="sim">
          <p>
            Type in how things look right now. The page forecasts when chutes would lock and which fix helps most.
          </p>

          <button className="act alt" onClick={copyFromSim}>
            Copy from simulation
          </button>

          {([
            ['incomplete', 'Orders waiting for items'],
            ['ready', 'Orders ready to pack'],
            ['tote', 'Tote orders waiting'],
          ] as const).map(([k, text]) => (
            <label key={k}>
              {text}{' '}
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={pin[k]}
                onChange={pnum(k)}
                style={{ width: 90 }}
              />
            </label>
          ))}

          <div className="switches">
            <button
              className={`act ${pin.floorDown ? 'on' : 'alt'}`}
              onClick={() =>
                setPin((p) => ({ ...p, floorDown: !p.floorDown }))
              }
            >
              Floor down: {pin.floorDown ? 'on' : 'off'}
            </button>

            <button
              className={`act ${pin.min99 ? 'on' : 'alt'}`}
              onClick={() =>
                setPin((p) => ({ ...p, min99: !p.min99 }))
              }
            >
              MINs 99: {pin.min99 ? 'on' : 'off'}
            </button>
          </div>

          <details>
            <summary><strong>Staffing and speeds</strong></summary>

            {SLIDERS.map(([k, text, , , step]) => (
              <label key={k}>
                {text}{' '}
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={step}
                  value={pin[k]}
                  onChange={pnum(k as Num)}
                  style={{ width: 90 }}
                />
              </label>
            ))}
          </details>

          {pin.incomplete + pin.ready > chutesOpen(pin) && (
            <p className="warn">
              Those add up to more than the {num(chutesOpen(pin))} chutes on {pin.wallsOpen} open walls.
            </p>
          )}

          {base && (
            <>
              <div className={`status ${base.lockIn !== null ? 'lock' : base.warnIn !== null ? 'warn' : ''}`}>
                <strong>At this pace:</strong>{' '}
                {base.lockIn !== null
                  ? `${base.lockText} It locks in about ${base.lockIn} minutes.`
                  : base.warnIn !== null
                    ? `No lock in the next 4 hours, but a warning in about ${base.warnIn} minutes.`
                    : 'No lock or warning in the next 4 hours.'}

                {base.leaksIn !== null &&
                  ` Tote orders start going to AFE in about ${base.leaksIn} minutes.`}
              </div>

              <h2>Compare fixes</h2>

              <table>
                <thead>
                  <tr>
                    <th>Option</th>
                    <th>Lock in</th>
                    <th>Sent to AFE</th>
                    <th>Held back</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.name}
                      style={r === best && needsHelp ? { fontWeight: 700 } : undefined}
                    >
                      <td>{r.name}</td>
                      <td>{mins(r.fc.lockIn)}</td>
                      <td>{num(r.fc.diverted)}</td>
                      <td>{num(r.fc.held)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {best && needsHelp && (
                <p className="ok">
                  Best here: {best.name}.
                  {best.fc.held > 0 &&
                    ` It holds back about ${num(best.fc.held)} orders over 4 hours, but keeps chutes from locking.`}
                </p>
              )}

              <p>
                <small>
                  Held back is orders pick could not send. Orders held by MINs 99 can go out again when things clear. Orders stuck in locked chutes cannot move until their items arrive.
                </small>
              </p>

              {!needsHelp && (
                <p className="ok">Nothing needs fixing at these numbers.</p>
              )}

              <p>
                <small>
                  This is only as accurate as the numbers you enter and the model's assumptions. Use it to compare options, not as an exact clock.
                </small>
              </p>
            </>
          )}
        </section>
      )}
    </div>
  )
}

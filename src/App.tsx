import { useEffect, useState } from 'react'
import { build, PKG, DUNNAGE, TOLERANCE, WALL, type Scenario, type Order, type Item } from './sim'

type Leak = { id: number; kind: string; order_id: string; chute: number; detail: string; at: string }
const sum = (xs: Item[]) => xs.reduce((a, i) => a + i.w, 0)

export default function App() {
  const [rate, setRate] = useState(0.25)
  const [sc, setSc] = useState<Scenario>(() => build(0.25))
  const [active, setActive] = useState<Order | null>(null)
  const [queue, setQueue] = useState<Item[]>([])
  const [scanned, setScanned] = useState<Item[]>([])
  const [msgs, setMsgs] = useState<string[]>([])
  const [pkg, setPkg] = useState('')
  const [result, setResult] = useState<string | null>(null)
  const [leaks, setLeaks] = useState<Leak[]>([])

  const load = () =>
    fetch('/api/leaks').then((r) => r.json()).then(setLeaks).catch(() => {})
  useEffect(() => { load() }, [])

  const log = (kind: string, o: Order, detail: string) =>
    fetch('/api/leaks', {
      method: 'POST',
      body: JSON.stringify({ kind, orderId: o.id, wall: WALL, chute: o.chute, detail }),
    }).then(load).catch(() => {})

  const newShift = () => { setSc(build(rate)); setActive(null); setResult(null) }

  const open = (o: Order) => {
    setActive(o); setQueue([...sc.chutes[o.chute - 1]]); setScanned([]); setPkg(''); setResult(null)
    if (o.dept !== 'AFE') {
      setMsgs(['Smart Pack order at an AFE wall. Pack it here and pick the package you use.'])
      log('dept_leak', o, 'Smart Pack order at AFE wall')
    } else setMsgs([])
  }

  // The "Simulate scan" button: scans the next physical item in this chute.
  const scan = () => {
    if (!active || !queue.length) return
    const [it, ...rest] = queue
    setQueue(rest)
    if (it.orderId === active.id) { setScanned([...scanned, it]); return }
    const home = sc.orders.find((o) => o.id === it.orderId)!
    const m = `Extra item ${it.id} belongs to Wall ${WALL}, Chute ${home.chute}.`
    setMsgs((x) => [...x, m]); log('extra_item', active, m)
  }

  const missing = active ? active.items.filter((i) => !scanned.some((s) => s.id === i.id)) : []
  const where = (i: Item) => sc.chutes.findIndex((c) => c.some((x) => x.id === i.id)) + 1

  const finish = () => {
    if (!active) return
    const used = active.dept === 'AFE' ? active.pkg : pkg
    const actual = sum(scanned) + PKG[used] + DUNNAGE
    const old = sum(active.items) + PKG[active.pkg] + DUNNAGE
    const oldOk = Math.abs(old - actual) <= TOLERANCE
    missing.forEach((i) => log('missing_item', active, `${i.id} found in Chute ${where(i)}`))
    setResult(
      `Current system: expected ${old} g, actual ${actual} g. ${oldOk ? 'Passes.' : 'Kicked out.'} ` +
      `With the fix: expected ${actual} g. Passes${missing.length ? ' (packed short, logged)' : ''}.`,
    )
  }

  const ready = !!active && queue.length === 0 && (active.dept === 'AFE' || pkg !== '')

  return (
    <main>
      <h1>AFE pack station, Wall {WALL}</h1>
      <div className="bar">
        <label>
          Misroute rate {Math.round(rate * 100)}%{' '}
          <input type="range" min={0} max={1} step={0.05} value={rate}
            onChange={(e) => setRate(Number(e.target.value))} />
        </label>
        <button className="act alt" onClick={newShift}>New batch</button>
      </div>

      <div className="grid">
        {sc.orders.map((o) => (
          <button key={o.id} className={`chute ${active?.id === o.id ? 'on' : ''}`} onClick={() => open(o)}>
            <strong>Chute {o.chute}</strong>
            <small>{o.id}</small>
            <small>{sc.chutes[o.chute - 1].length} items in chute</small>
            {o.dept !== 'AFE' && <span className="tag">Smart Pack</span>}
          </button>
        ))}
      </div>

      {active && (
        <>
          <h2>Packing {active.id}</h2>
          <div className="panel">
            <p>
              Scanned {scanned.length} of {active.items.length} items. {queue.length} left in the chute.
            </p>
            <button className="act" onClick={scan} disabled={!queue.length}>Simulate scan</button>

            {msgs.map((m, i) => <p key={i} className="warn">{m}</p>)}
            {queue.length === 0 && missing.map((i) => (
              <p key={i.id} className="warn">Missing {i.id}. Last seen in Wall {WALL}, Chute {where(i)}.</p>
            ))}

            {active.dept !== 'AFE' && (
              <p>
                Package used:{' '}
                {['AFE-S', 'AFE-M'].map((p) => (
                  <button key={p} className={`act ${pkg === p ? '' : 'alt'}`} onClick={() => setPkg(p)}>{p}</button>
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

      <h2>Leak log</h2>
      <table>
        <thead><tr><th>Type</th><th>Order</th><th>Chute</th><th>Detail</th></tr></thead>
        <tbody>
          {leaks.map((l) => (
            <tr key={l.id}><td>{l.kind}</td><td>{l.order_id}</td><td>{l.chute}</td><td>{l.detail}</td></tr>
          ))}
        </tbody>
      </table>
    </main>
  )
}

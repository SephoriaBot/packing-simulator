
import { useEffect, useState } from 'react'
import {
  build,
  PKG,
  DUNNAGE,
  TOLERANCE,
  WALL,
  FAILURE_TYPES,
  type FailureType,
  type Scenario,
  type Order,
  type Item,
} from './sim'

type Leak = {
  id: number
  kind: string
  order_id: string
  chute: number
  detail: string
  at: string
}

const sum = (xs: Item[]) => xs.reduce((a, i) => a + i.w, 0)

const initialFailures: FailureType[] = [
  'item_misroute',
  'missing_item',
  'extra_item',
  'wrong_department',
  'wrong_wall',
]

export default function App() {
  const [rate, setRate] = useState(0.25)
  const [enabledFailures, setEnabledFailures] =
    useState<FailureType[]>(initialFailures)

  const [sc, setSc] = useState<Scenario>(() =>
    build(0.25, { enabledFailures: initialFailures }),
  )

  const [active, setActive] = useState<Order | null>(null)
  const [queue, setQueue] = useState<Item[]>([])
  const [scanned, setScanned] = useState<Item[]>([])
  const [msgs, setMsgs] = useState<string[]>([])
  const [pkg, setPkg] = useState('')
  const [result, setResult] = useState<string | null>(null)
  const [leaks, setLeaks] = useState<Leak[]>([])

  const load = () =>
    fetch('/api/leaks')
      .then((r) => r.json())
      .then(setLeaks)
      .catch(() => {})

  useEffect(() => {
    load()
  }, [])

  const log = (kind: string, o: Order, detail: string) =>
    fetch('/api/leaks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind,
        orderId: o.id,
        wall: o.wall ?? WALL,
        chute: o.chute,
        detail,
      }),
    })
      .then(load)
      .catch(() => {})

  const toggleFailure = (failure: FailureType) => {
    setEnabledFailures((current) =>
      current.includes(failure)
        ? current.filter((f) => f !== failure)
        : [...current, failure],
    )
  }

  const newShift = () => {
    setSc(build(rate, { enabledFailures }))
    setActive(null)
    setQueue([])
    setScanned([])
    setMsgs([])
    setPkg('')
    setResult(null)
  }

  const open = (o: Order) => {
    setActive(o)
    setQueue([...sc.chutes[o.chute - 1]])
    setScanned([])
    setPkg('')
    setResult(null)

    const messages: string[] = []

    if (o.dept !== 'AFE') {
      messages.push(
        'Smart Pack order at an AFE wall. Pack it here and pick the package you use.',
      )
      log('dept_leak', o, 'Smart Pack order at AFE wall')
    }

    if (o.wall !== WALL) {
      messages.push(
        `Routing error: Order assigned to Wall ${o.wall}, currently viewed at Wall ${WALL}.`,
      )
      log('wrong_wall', o, `Order assigned to Wall ${o.wall}`)
    }

    setMsgs(messages)
  }

  const scan = () => {
    if (!active || !queue.length) return

    const [it, ...rest] = queue
    setQueue(rest)

    if (it.orderId === active.id) {
      setScanned((current) => [...current, it])
      return
    }

    const home = sc.orders.find((o) => o.id === it.orderId)

    const m = home
      ? `Extra item ${it.id} belongs to Wall ${home.wall ?? WALL}, Chute ${home.chute}.`
      : `Unknown item ${it.id} does not belong to this order.`

    setMsgs((current) => [...current, m])
    log('extra_item', active, m)
  }

  const missing = active
    ? active.items.filter(
        (i) => !scanned.some((s) => s.id === i.id),
      )
    : []

  const where = (i: Item) =>
    sc.chutes.findIndex((c) => c.some((x) => x.id === i.id)) + 1

  const finish = () => {
    if (!active) return

    const used =
      active.dept === 'AFE' ? active.pkg : pkg

    const actual = sum(scanned) + (PKG[used] ?? 0) + DUNNAGE
    const old = sum(active.items) + PKG[active.pkg] + DUNNAGE

    const oldOk = Math.abs(old - actual) <= TOLERANCE

    missing.forEach((i) =>
      log(
        'missing_item',
        active,
        `${i.id} found in Chute ${where(i)}`,
      ),
    )

    setResult(
      `Current system: expected ${old} g, actual ${actual} g. ${
        oldOk ? 'Passes.' : 'Kicked out.'
      } With the fix: expected ${actual} g. Passes${
        missing.length ? ' (packed short, logged)' : ''
      }.`,
    )
  }

  const ready =
    !!active &&
    queue.length === 0 &&
    (active.dept === 'AFE' || pkg !== '')

  return (
    <main>
      <h1>AFE Pack Station Simulator</h1>

      <div className="bar">
        <label>
          Failure rate: {Math.round(rate * 100)}%
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
          />
        </label>

        <button className="act" onClick={newShift}>
          Generate new batch
        </button>
      </div>

      <section className="panel">
        <h2>Failure configuration</h2>
        <p>
          Select the packing problems you want to reproduce.
          The failure rate controls how frequently they occur.
        </p>

        <div className="failure-list">
          {FAILURE_TYPES.filter((f) =>
            initialFailures.includes(f.id),
          ).map((failure) => (
            <label
              key={failure.id}
              className="failure-option"
            >
              <input
                type="checkbox"
                checked={enabledFailures.includes(failure.id)}
                onChange={() => toggleFailure(failure.id)}
              />

              <span>
                <strong>{failure.label}</strong>
                <small>{failure.description}</small>
              </span>
            </label>
          ))}
        </div>
      </section>

      <h2>Wall {WALL} — Order chutes</h2>

      <div className="grid">
        {sc.orders.map((o) => (
          <button
            key={o.id}
            className={`chute ${
              active?.id === o.id ? 'on' : ''
            }`}
            onClick={() => open(o)}
          >
            <strong>Chute {o.chute}</strong>
            <small>{o.id}</small>
            <small>
              {sc.chutes[o.chute - 1].length} items in chute
            </small>

            {o.dept !== 'AFE' && (
              <span className="tag">Smart Pack</span>
            )}

            {o.wall !== WALL && (
              <span className="tag">Wrong Wall</span>
            )}
          </button>
        ))}
      </div>

      {active && (
        <>
          <h2>Packing {active.id}</h2>

          <div className="panel">
            <p>
              Scanned {scanned.length} of {active.items.length} items.
              {' '}{queue.length} left in the chute.
            </p>

            <button
              className="act"
              onClick={scan}
              disabled={!queue.length}
            >
              Simulate scan
            </button>

            {msgs.map((m, i) => (
              <p key={i} className="warn">{m}</p>
            ))}

            {queue.length === 0 &&
              missing.map((i) => (
                <p key={i.id} className="warn">
                  Missing {i.id}. Last seen in Wall {WALL},
                  Chute {where(i)}.
                </p>
              ))}

            {active.dept !== 'AFE' && (
              <p>
                Package used:{' '}
                {['AFE-S', 'AFE-M'].map((p) => (
                  <button
                    key={p}
                    className={`act ${
                      pkg === p ? '' : 'alt'
                    }`}
                    onClick={() => setPkg(p)}
                  >
                    {p}
                  </button>
                ))}
              </p>
            )}

            <button
              className="act"
              onClick={finish}
              disabled={!ready}
            >
              {missing.length && !queue.length
                ? 'Pack short'
                : 'Complete pack'}
            </button>

            {result && (
              <p className="ok">{result}</p>
            )}
          </div>
        </>
      )}

      <h2>Leak log</h2>

      <table>
        <thead>
          <tr>
            <th>Type</th>
            <th>Order</th>
            <th>Chute</th>
            <th>Detail</th>
          </tr>
        </thead>

        <tbody>
          {leaks.map((l) => (
            <tr key={l.id}>
              <td>{l.kind}</td>
              <td>{l.order_id}</td>
              <td>{l.chute}</td>
              <td>{l.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  )
}

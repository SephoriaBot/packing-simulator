
import { useEffect, useMemo, useState } from 'react'
import {
  build,
  FAILURE_TYPES,
  PKG,
  type FailureType,
  type Scenario,
  type Order,
  type Item,
} from './sim'

type Leak = {
  id: number
  kind: string
  order_id: string
  wall: number
  chute: number
  detail: string
  at: string
}

const FAILURE_ACTIONS: Record<FailureType, string> = {
  item_misroute: 'Reroute misplaced items to the assigned chute.',
  missing_item: 'Restore the missing item after locating it.',
  extra_item: 'Remove unexpected items from the order.',
  wrong_department: 'Divert the order to its correct department.',
  wrong_package: 'Replace the package with the correct packaging.',
  duplicate_scan: 'Remove the duplicate scan.',
  weight_discrepancy: 'Reweigh and correct the item weight.',
  mixed_order: 'Separate the foreign item from this order.',
  wrong_wall: 'Transfer misplaced items to the assigned wall.',
}

const ALL_FAILURES: FailureType[] = FAILURE_TYPES.map((f) => f.id)

function App() {
  const [scenario, setScenario] = useState<Scenario>(() =>
    build(0.25, {
      walls: 3,
      chutesPerWall: 4,
      enabledFailures: ALL_FAILURES,
    }),
  )
  const [selectedWall, setSelectedWall] = useState(1)
  const [selectedChute, setSelectedChute] = useState(1)
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null)
  const [scanned, setScanned] = useState<string[]>([])
  const [resolved, setResolved] = useState<string[]>([])
  const [held, setHeld] = useState<string[]>([])
  const [completed, setCompleted] = useState<string[]>([])
  const [leaks, setLeaks] = useState<Leak[]>([])
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  const activeOrder =
    scenario.orders.find((order) => order.id === selectedOrder) ?? null

  const routedItems = useMemo(() => {
    if (!activeOrder) return []

    return scenario.locations.flatMap((location) =>
      location.items
        .filter((item) => item.orderId === activeOrder.id)
        .map((item) => ({
          ...item,
          actualWall: location.wall,
          actualChute: location.chute,
        })),
    )
  }, [scenario, activeOrder])

  const orderIssues = activeOrder?.failures ?? []

  const unresolved = orderIssues.filter(
    (kind) => !resolved.includes(`${activeOrder?.id}:${kind}`),
  )

  const isHeld = activeOrder ? held.includes(activeOrder.id) : false
  const isCompleted = activeOrder
    ? completed.includes(activeOrder.id)
    : false

  const loadLeaks = async () => {
    try {
      const response = await fetch('/api/leaks')
      if (!response.ok) throw new Error()
      const data = await response.json()
      setLeaks(Array.isArray(data) ? data : [])
    } catch {
      setMessage('Could not load incident history.')
    }
  }

  useEffect(() => {
    void loadLeaks()
  }, [])

  const saveIncident = async (
    kind: string,
    order: Order,
    detail: string,
  ) => {
    const response = await fetch('/api/leaks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind,
        orderId: order.id,
        wall: order.wall,
        chute: order.chute,
        detail,
      }),
    })

    if (!response.ok) throw new Error('Could not save incident.')
  }

  const generateBatch = () => {
    setScenario(
      build(0.25, {
        walls: 3,
        chutesPerWall: 4,
        enabledFailures: ALL_FAILURES,
      }),
    )
    setSelectedWall(1)
    setSelectedChute(1)
    setSelectedOrder(null)
    setScanned([])
    setResolved([])
    setHeld([])
    setCompleted([])
    setMessage('New batch generated.')
  }

  const selectOrder = (order: Order) => {
    setSelectedOrder(order.id)
    setScanned([])
    setMessage('')
  }

  const scanItem = (item: Item) => {
    if (!activeOrder || isHeld || isCompleted) return

    if (scanned.includes(item.id)) {
      setMessage('Duplicate scan rejected.')
      return
    }

    setScanned((previous) => [...previous, item.id])
    setMessage(`Item ${item.id} scanned.`)
  }

  const resolveIssue = async (kind: FailureType) => {
    if (!activeOrder) return

    const order = activeOrder
    const key = `${order.id}:${kind}`

    if (resolved.includes(key)) return

    setHeld((previous) =>
      previous.includes(order.id) ? previous : [...previous, order.id],
    )

    try {
      setScenario((previous) => {
        const next = {
          ...previous,
          orders: previous.orders.map((o) => ({ ...o, items: [...o.items], failures: [...o.failures] })),
          locations: previous.locations.map((location) => ({
            ...location,
            items: [...location.items],
          })),
          walls: previous.walls.map((wall) => ({
            ...wall,
            chutes: wall.chutes.map((chute) => ({
              ...chute,
              items: [...chute.items],
            })),
          })),
          chutes: previous.chutes.map((chute) => [...chute]),
        }

        const currentOrder = next.orders.find((o) => o.id === order.id)!
        const expectedIds = new Set(currentOrder.items.map((item) => item.id))

        const removeFromLocations = (predicate: (item: Item) => boolean) => {
          next.locations.forEach((location) => {
            location.items = location.items.filter((item) => !predicate(item))
          })
        }

        const addToAssignedChute = (item: Item) => {
          const destination = next.locations.find(
            (location) =>
              location.wall === currentOrder.wall &&
              location.chute === currentOrder.chute,
          )
          destination?.items.push({
            ...item,
            wall: currentOrder.wall,
            chute: currentOrder.chute,
          })
        }

        if (kind === 'item_misroute' || kind === 'wrong_wall') {
          const misplaced = next.locations.flatMap((location) =>
            location.items
              .filter(
                (item) =>
                  item.orderId === order.id &&
                  expectedIds.has(item.id) &&
                  (location.wall !== order.wall ||
                    location.chute !== order.chute),
              )
              .map((item) => ({ ...item })),
          )

          removeFromLocations(
            (item) =>
              item.orderId === order.id &&
              expectedIds.has(item.id),
          )

          next.locations.forEach((location) => {
            location.items = location.items.filter(
              (item) => item.orderId !== order.id || !expectedIds.has(item.id),
            )
          })

          misplaced.forEach(addToAssignedChute)
        }

        if (kind === 'missing_item') {
          const present = new Set(
            next.locations.flatMap((location) =>
              location.items
                .filter((item) => item.orderId === order.id)
                .map((item) => item.id),
            ),
          )

          currentOrder.items
            .filter((item) => !present.has(item.id))
            .forEach(addToAssignedChute)
        }

        if (kind === 'extra_item') {
          removeFromLocations(
            (item) =>
              item.orderId === order.id && !expectedIds.has(item.id),
          )
        }

        if (kind === 'duplicate_scan') {
          removeFromLocations(
            (item) =>
              item.orderId === order.id && Boolean(item.duplicateOf),
          )
        }

        if (kind === 'weight_discrepancy') {
          const expectedWeights = new Map(
            currentOrder.items.map((item) => [item.id, item.w]),
          )

          next.locations.forEach((location) => {
            location.items = location.items.map((item) =>
              item.orderId === order.id && expectedWeights.has(item.id)
                ? { ...item, w: expectedWeights.get(item.id)! }
                : item,
            )
          })
        }

        if (kind === 'mixed_order') {
          removeFromLocations(
            (item) => item.failure === 'mixed_order',
          )
        }

        if (kind === 'wrong_package') {
          currentOrder.pkg =
            currentOrder.dept === 'SMART_PACK'
              ? 'SP-POLY'
              : currentOrder.items.length > 2
                ? 'AFE-M'
                : 'AFE-S'
        }

        if (kind === 'wrong_department') {
          currentOrder.dept = 'SMART_PACK'
        }

        currentOrder.failures = currentOrder.failures.filter(
          (failure) => failure !== kind,
        )

        next.locations.forEach((location) => {
          location.items = location.items.map((item) => ({
            ...item,
            wall: location.wall,
            chute: location.chute,
          }))
        })

        next.chutes = next.locations.map((location) => location.items)

        next.walls.forEach((wall) => {
          wall.chutes = next.locations.filter(
            (location) => location.wall === wall.id,
          )
        })

        return next
      })

      await saveIncident(
        `resolved_${kind}`,
        order,
        `Corrective action completed: ${FAILURE_ACTIONS[kind]}`,
      )

      setResolved((previous) => [...previous, key])
      setMessage(`Resolved: ${kind.replaceAll('_', ' ')}.`)
      await loadLeaks()
    } catch {
      setMessage('Could not record the corrective action. Please retry.')
    }
  }

  const releaseOrder = () => {
    if (!activeOrder) return

    const remaining = activeOrder.failures.filter(
      (kind) => !resolved.includes(`${activeOrder.id}:${kind}`),
    )

    if (remaining.length) {
      setMessage('Order cannot be released. Resolve all issues first.')
      return
    }

    setHeld((previous) => previous.filter((id) => id !== activeOrder.id))
    setMessage('Order released for packing.')
  }

  const finishOrder = async () => {
    if (!activeOrder) return

    if (isHeld || unresolved.length) {
      setMessage('Order is on hold. Resolve all issues before completion.')
      return
    }

    if (scanned.length < routedItems.length) {
      setMessage('Scan every routed item before completing this order.')
      return
    }

    setLoading(true)
    try {
      await saveIncident(
        'order_completed',
        activeOrder,
        'Order passed checks and was completed.',
      )
      setCompleted((previous) => [...previous, activeOrder.id])
      setMessage('Order completed successfully.')
      await loadLeaks()
    } catch {
      setMessage('Could not record order completion.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main style={{
      minHeight: '100vh',
      padding: 24,
      background: '#101827',
      color: '#f1f5f9',
      fontFamily: 'Arial, sans-serif',
    }}>
      <style>{`
        .panel { background:#1e293b; border:1px solid #334155; border-radius:12px; padding:18px; margin-bottom:18px; }
        .btn { padding:10px 14px; margin:4px; border-radius:8px; border:1px solid #475569; background:#334155; color:white; cursor:pointer; }
        .selected { background:#075985; border-color:#38bdf8; }
        .muted { color:#94a3b8; font-size:13px; }
        .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:12px; }
        .issue { padding:12px; margin:8px 0; border:1px solid #92400e; border-radius:8px; background:#422006; }
        button:disabled { opacity:.45; cursor:not-allowed; }
        table { width:100%; border-collapse:collapse; text-align:left; }
        th,td { padding:9px; border-bottom:1px solid #334155; }
      `}</style>

      <h1>AFE Packing Simulator</h1>
      <p className="muted">Multi-wall packing and corrective-action training</p>

      <section className="panel">
        <h2>Simulation controls</h2>
        <p className="muted">
          {scenario.walls.length} walls · {scenario.locations.length} chutes
        </p>
        <button className="btn selected" onClick={generateBatch}>
          Generate new batch
        </button>
      </section>

      <section className="panel">
        <h2>Walls</h2>
        {scenario.walls.map((wall) => (
          <button
            key={wall.id}
            className={`btn ${selectedWall === wall.id ? 'selected' : ''}`}
            onClick={() => {
              setSelectedWall(wall.id)
              setSelectedChute(1)
              setSelectedOrder(null)
            }}
          >
            Wall {wall.id}
          </button>
        ))}
      </section>

      <section className="panel">
        <h2>Wall {selectedWall} — Chutes</h2>
        <div className="grid">
          {scenario.locations
            .filter((location) => location.wall === selectedWall)
            .map((location) => (
              <button
                key={`${location.wall}-${location.chute}`}
                className={`btn ${selectedChute === location.chute ? 'selected' : ''}`}
                onClick={() => {
                  setSelectedChute(location.chute)
                  setSelectedOrder(null)
                }}
              >
                Chute {location.chute}
                <br />
                <small>{location.items.length} items</small>
              </button>
            ))}
        </div>
      </section>

      <section className="panel">
        <h2>Orders — Wall {selectedWall}, Chute {selectedChute}</h2>
        {scenario.orders
          .filter(
            (order) =>
              order.wall === selectedWall &&
              order.chute === selectedChute,
          )
          .map((order) => (
            <button
              key={order.id}
              className={`btn ${selectedOrder === order.id ? 'selected' : ''}`}
              onClick={() => selectOrder(order)}
            >
              {order.id}
              {held.includes(order.id) ? ' · HOLD' : ''}
              {completed.includes(order.id) ? ' · DONE' : ''}
            </button>
          ))}
      </section>

      {activeOrder && (
        <section className="panel">
          <h2>Order {activeOrder.id}</h2>
          <p>Department: {activeOrder.dept}</p>
          <p>Package: {activeOrder.pkg}</p>
          <p>Assigned wall: {activeOrder.wall} · Chute: {activeOrder.chute}</p>
          <p>Expected items: {activeOrder.items.length}</p>

          {isHeld && <h3 style={{ color: '#fbbf24' }}>ORDER ON HOLD</h3>}
          {isCompleted && <h3 style={{ color: '#86efac' }}>ORDER COMPLETED</h3>}

          {orderIssues.length > 0 && (
            <>
              <h3>Detected issues</h3>
              {orderIssues.map((kind) => {
                const done = resolved.includes(`${activeOrder.id}:${kind}`)
                const description =
                  FAILURE_TYPES.find((failure) => failure.id === kind)?.description

                return (
                  <div className="issue" key={kind}>
                    <strong>{kind.replaceAll('_', ' ').toUpperCase()}</strong>
                    <p>{description}</p>
                    <p className="muted">{FAILURE_ACTIONS[kind]}</p>
                    {done ? (
                      <strong style={{ color: '#86efac' }}>RESOLVED</strong>
                    ) : (
                      <button
                        className="btn"
                        disabled={isCompleted}
                        onClick={() => resolveIssue(kind)}
                      >
                        Perform corrective action
                      </button>
                    )}
                  </div>
                )
              })}
            </>
          )}

          <h3>Items in this order</h3>
          {routedItems.map((item) => (
            <div key={item.id} style={{ borderTop: '1px solid #334155', padding: 10 }}>
              <strong>{item.id}</strong>
              <p className="muted">
                {item.w}g · Wall {item.actualWall}, Chute {item.actualChute}
              </p>
              <button
                className="btn"
                disabled={isHeld || isCompleted || scanned.includes(item.id)}
                onClick={() => scanItem(item)}
              >
                {scanned.includes(item.id) ? 'Scanned' : 'Scan item'}
              </button>
            </div>
          ))}

          <p className="muted">
            Scanned {scanned.length} of {routedItems.length} routed items
          </p>

          {isHeld && !isCompleted && (
            <button
              className="btn selected"
              disabled={unresolved.length > 0}
              onClick={releaseOrder}
            >
              Release order
            </button>
          )}

          {!isHeld && !isCompleted && (
            <button
              className="btn"
              onClick={() => {
                setHeld((previous) => [...previous, activeOrder.id])
                setMessage('Order placed on hold.')
              }}
            >
              Place order on hold
            </button>
          )}

          <button
            className="btn selected"
            disabled={loading || isHeld || isCompleted || unresolved.length > 0}
            onClick={finishOrder}
          >
            {loading ? 'Checking...' : 'Complete order'}
          </button>
        </section>
      )}

      {message && <section className="panel" role="status">{message}</section>}

      <section className="panel">
        <h2>Incident and action history</h2>
        <button className="btn" onClick={loadLeaks}>Refresh history</button>
        {leaks.length === 0 ? (
          <p className="muted">No records yet.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Order</th>
                  <th>Wall</th>
                  <th>Chute</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {leaks.map((leak) => (
                  <tr key={leak.id}>
                    <td>{leak.kind}</td>
                    <td>{leak.order_id}</td>
                    <td>{leak.wall}</td>
                    <td>{leak.chute}</td>
                    <td>{leak.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  )
}

export default App

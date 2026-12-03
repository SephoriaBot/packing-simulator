
import { useEffect, useMemo, useState } from 'react'
import {
  build,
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
  wall: number
  chute: number
  detail: string
  at: string
}

const ALL_FAILURES: FailureType[] = FAILURE_TYPES.map((f) => f.id)

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: '100vh',
    padding: 24,
    background: '#101827',
    color: '#f1f5f9',
    fontFamily: 'Arial, sans-serif',
  },
  panel: {
    background: '#1e293b',
    border: '1px solid #334155',
    borderRadius: 12,
    padding: 18,
    marginBottom: 18,
  },
  button: {
    padding: '10px 14px',
    borderRadius: 8,
    border: '1px solid #475569',
    background: '#334155',
    color: '#f8fafc',
    cursor: 'pointer',
    margin: 4,
  },
  activeButton: {
    padding: '10px 14px',
    borderRadius: 8,
    border: '1px solid #38bdf8',
    background: '#075985',
    color: '#fff',
    cursor: 'pointer',
    margin: 4,
  },
  muted: { color: '#94a3b8', fontSize: 13 },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
    gap: 12,
  },
}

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
  const [leaks, setLeaks] = useState<Leak[]>([])
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')

  const currentLocation = scenario.locations.find(
    (location) =>
      location.wall === selectedWall &&
      location.chute === selectedChute,
  )

  const ordersAtChute = scenario.orders.filter(
    (order) =>
      order.wall === selectedWall &&
      order.chute === selectedChute,
  )

  const activeOrder = scenario.orders.find(
    (order) => order.id === selectedOrder,
  ) ?? null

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

  const loadLeaks = async () => {
    try {
      const response = await fetch('/api/leaks')
      if (!response.ok) throw new Error('Could not load incident history')
      const data = await response.json()
      setLeaks(Array.isArray(data) ? data : [])
    } catch {
      setMessage('Could not load incident history.')
    }
  }

  useEffect(() => {
    void loadLeaks()
  }, [])

  const generateBatch = () => {
    const next = build(0.25, {
      walls: 3,
      chutesPerWall: 4,
      enabledFailures: ALL_FAILURES,
    })

    setScenario(next)
    setSelectedWall(1)
    setSelectedChute(1)
    setSelectedOrder(null)
    setScanned([])
    setMessage('New simulation generated.')
  }

  const selectOrder = (order: Order) => {
    setSelectedOrder(order.id)
    setScanned([])
    setMessage('')
  }

  const scanItem = (item: Item) => {
    if (scanned.includes(item.id)) {
      setMessage('This item has already been scanned.')
      return
    }

    setScanned((previous) => [...previous, item.id])
    setMessage(`Scanned ${item.id}`)
  }

  const logIncident = async (
    kind: string,
    order: Order,
    detail: string,
    wall = order.wall,
    chute = order.chute,
  ) => {
    const response = await fetch('/api/leaks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind,
        orderId: order.id,
        wall,
        chute,
        detail,
      }),
    })

    if (!response.ok) {
      throw new Error('Failed to save incident')
    }
  }

  const finishOrder = async () => {
    if (!activeOrder) return

    setLoading(true)
    setMessage('Checking order...')

    try {
      const expectedIds = activeOrder.items.map((item) => item.id)
      const actualIds = routedItems.map((item) => item.id)

      const missing = expectedIds.filter(
        (id) => !actualIds.includes(id),
      )

      const unexpected = routedItems.filter(
        (item) =>
          !expectedIds.includes(item.id) &&
          !item.duplicateOf,
      )

      const duplicates = routedItems.filter(
        (item) => Boolean(item.duplicateOf),
      )

      const incidents = new Set<FailureType>(activeOrder.failures)

      if (missing.length) incidents.add('missing_item')
      if (unexpected.length) incidents.add('extra_item')
      if (duplicates.length) incidents.add('duplicate_scan')

      const wrongWall = routedItems.filter(
        (item) => item.actualWall !== activeOrder.wall,
      )

      const wrongChute = routedItems.filter(
        (item) => item.actualChute !== activeOrder.chute,
      )

      if (wrongWall.length) incidents.add('wrong_wall')
      if (wrongChute.length) incidents.add('item_misroute')

      const unscanned = routedItems.filter(
        (item) => !scanned.includes(item.id),
      )

      if (unscanned.length) {
        setMessage(
          `${unscanned.length} routed item(s) were not scanned. Scan them or finish anyway.`,
        )
      }

      const details: Record<FailureType, string> = {
        item_misroute: 'One or more items arrived in the wrong chute.',
        missing_item: `Missing item(s): ${missing.join(', ')}`,
        extra_item: 'Unexpected item(s) were found.',
        wrong_department: 'Order belongs to the wrong department.',
        wrong_package: `Incorrect package type: ${activeOrder.pkg}`,
        duplicate_scan: 'Duplicate item scan detected.',
        weight_discrepancy: 'Weight discrepancy was generated.',
        mixed_order: 'An item from another order entered this chute.',
        wrong_wall: 'One or more items arrived on the wrong wall.',
      }

      for (const kind of incidents) {
        await logIncident(
          kind,
          activeOrder,
          details[kind],
        )
      }

      await loadLeaks()
      setMessage(
        incidents.size
          ? `Order checked. ${incidents.size} incident type(s) logged.`
          : 'Order checked. No incidents detected.',
      )
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Something went wrong while checking the order.',
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <main style={styles.page}>
      <header style={{ marginBottom: 24 }}>
        <h1 style={{ marginBottom: 6 }}>AFE Packing Simulator</h1>
        <p style={styles.muted}>
          Multi-wall packing and troubleshooting simulation
        </p>
      </header>

      <section style={styles.panel}>
        <h2>Simulation controls</h2>
        <p style={styles.muted}>
          {scenario.walls.length} walls ·{' '}
          scenario.locations.length} chutes
        </p>
        <button style={styles.activeButton} onClick={generateBatch}>
          Generate new batch
        </button>
      </section>

      <section style={styles.panel}>
        <h2>Walls</h2>
        <div>
          {scenario.walls.map((wall) => (
            <button
              key={wall.id}
              style={
                selectedWall === wall.id
                  ? styles.activeButton
                  : styles.button
              }
              onClick={() => {
                setSelectedWall(wall.id)
                setSelectedChute(1)
                setSelectedOrder(null)
                setScanned([])
              }}
            >
              Wall {wall.id}
            </button>
          ))}
        </div>
      </section>

      <section style={styles.panel}>
        <h2>Wall {selectedWall} — Chutes</h2>
        <div style={styles.grid}>
          {scenario.locations
            .filter((location) => location.wall === selectedWall)
            .map((location) => (
              <button
                key={`${location.wall}-${location.chute}`}
                style={
                  selectedChute === location.chute
                    ? styles.activeButton
                    : styles.button
                }
                onClick={() => {
                  setSelectedChute(location.chute)
                  setSelectedOrder(null)
                  setScanned([])
                }}
              >
                Chute {location.chute}
                <br />
                <small>{location.items.length} item(s)</small>
              </button>
            ))}
        </div>
      </section>

      <section style={styles.panel}>
        <h2>Orders at Wall {selectedWall}, Chute {selectedChute}</h2>

        {ordersAtChute.length === 0 ? (
          <p style={styles.muted}>No orders assigned here.</p>
        ) : (
          ordersAtChute.map((order) => (
            <button
              key={order.id}
              style={
                selectedOrder === order.id
                  ? styles.activeButton
                  : styles.button
              }
              onClick={() => selectOrder(order)}
            >
              {order.id}
            </button>
          ))
        )}
      </section>

      {activeOrder && (
        <section style={styles.panel}>
          <h2>Order inspection: {activeOrder.id}</h2>
          <p>Department: {activeOrder.dept}</p>
          <p>Package: {activeOrder.pkg}</p>
          <p>Assigned wall: {activeOrder.wall}</p>
          <p>Assigned chute: {activeOrder.chute}</p>
          <p>Expected items: {activeOrder.items.length}</p>

          <h3>Routed items</h3>
          {routedItems.length === 0 ? (
            <p style={styles.muted}>No items reached a chute.</p>
          ) : (
            routedItems.map((item) => (
              <div
                key={item.id}
                style={{
                  borderTop: '1px solid #334155',
                  padding: '10px 0',
                }}
              >
                <strong>{item.id}</strong>
                <p style={styles.muted}>
                  Weight: {item.w}g · Wall {item.actualWall}, Chute{' '}
                  {item.actualChute}
                </p>
                <button
                  style={
                    scanned.includes(item.id)
                      ? styles.activeButton
                      : styles.button
                  }
                  disabled={scanned.includes(item.id)}
                  onClick={() => scanItem(item)}
                >
                  {scanned.includes(item.id) ? 'Scanned' : 'Scan item'}
                </button>
              </div>
            ))
          )}

          <p style={styles.muted}>
            Scanned {scanned.length} of {routedItems.length} routed items
          </p>

          <button
            style={styles.activeButton}
            onClick={finishOrder}
            disabled={loading}
          >
            {loading ? 'Checking...' : 'Finish and check order'}
          </button>
        </section>
      )}

      {message && (
        <section style={styles.panel} role="status">
          {message}
        </section>
      )}

      <section style={styles.panel}>
        <h2>Incident history</h2>
        <button style={styles.button} onClick={loadLeaks}>
          Refresh history
        </button>

        {leaks.length === 0 ? (
          <p style={styles.muted}>No incidents recorded yet.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                textAlign: 'left',
              }}
            >
              <thead>
                <tr>
                  <th style={{ padding: 8 }}>Issue</th>
                  <th style={{ padding: 8 }}>Order</th>
                  <th style={{ padding: 8 }}>Wall</th>
                  <th style={{ padding: 8 }}>Chute</th>
                  <th style={{ padding: 8 }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {leaks.map((leak) => (
                  <tr key={leak.id}>
                    <td style={{ padding: 8 }}>{leak.kind}</td>
                    <td style={{ padding: 8 }}>{leak.order_id}</td>
                    <td style={{ padding: 8 }}>{leak.wall}</td>
                    <td style={{ padding: 8 }}>{leak.chute}</td>
                    <td style={{ padding: 8 }}>{leak.detail}</td>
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


import { useEffect, useMemo, useState } from 'react'
import {
  build,
  BOXES,
  PRODUCTS,
  FAILURE_TYPES,
  selectPackage,
  calculateExpectedWeight,
  getWeightRange,
  getCombinedDimensions,
  type Scenario,
  type Order,
  type FailureType,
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

type Finding = {
  id: string
  title: string
  detail: string
}

const BATCH_SETTINGS = {
  afeWalls: 14,
  smartPackWalls: 1,
  chutesPerWall: 4,
  enabledFailures: FAILURE_TYPES.map((f) => f.id),
}

function fits(
  item: { length: number; width: number; height: number },
  container: { length: number; width: number; height: number },
) {
  const { length: l, width: w, height: h } = item

  return [
    [l, w, h],
    [l, h, w],
    [w, l, h],
    [w, h, l],
    [h, l, w],
    [h, w, l],
  ].some(
    ([a, b, c]) =>
      a <= container.length &&
      b <= container.width &&
      c <= container.height,
  )
}

function App() {
  const [scenario, setScenario] = useState<Scenario>(() =>
    build(0.25, BATCH_SETTINGS),
  )

  const [selectedOrder, setSelectedOrder] = useState<string | null>(null)
  const [leaks, setLeaks] = useState<Leak[]>([])
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  const activeOrder =
    scenario.orders.find((order) => order.id === selectedOrder) ?? null

  const activeStation = activeOrder
    ? scenario.stations.find(
        (station) => station.id === activeOrder.stationId,
      )
    : null

  const activeWall = activeOrder
    ? scenario.walls.find((wall) => wall.id === activeOrder.wall)
    : null

  // Include this order's items wherever they landed, plus foreign items
  // that entered its assigned chute.
  const actualItems = useMemo(() => {
    if (!activeOrder) return []

    return scenario.locations.flatMap((location) =>
      location.items
        .filter(
          (item) =>
            item.orderId === activeOrder.id ||
            (location.wall === activeOrder.wall &&
              location.chute === activeOrder.chute),
        )
        .map((item) => ({
          ...item,
          actualWall: location.wall,
          actualChute: location.chute,
        })),
    )
  }, [scenario, activeOrder])

  const findings = useMemo((): Finding[] => {
    if (!activeOrder) return []

    const results: Finding[] = []
    const expectedIds = new Set(activeOrder.items.map((item) => item.id))
    const actualIds = new Set(
      actualItems
        .filter((item) => item.orderId === activeOrder.id)
        .map((item) => item.id),
    )

    if (activeOrder.dept !== activeOrder.expectedDept) {
      results.push({
        id: 'wrong_department',
        title: 'Wrong department',
        detail: `Expected ${activeOrder.expectedDept}; actual department is ${activeOrder.dept}.`,
      })
    }

    if (!activeStation) {
      results.push({
        id: 'missing_station',
        title: 'Induction station not found',
        detail: `Station ${activeOrder.stationId ?? 'unknown'} is not configured.`,
      })
    } else if (activeStation.dept !== activeOrder.expectedDept) {
      results.push({
        id: 'station_department',
        title: 'Incorrect induction station',
        detail: `Expected a ${activeOrder.expectedDept} station; ${activeStation.id} belongs to ${activeStation.dept}.`,
      })
    }

    const assignedWall = scenario.walls.find(
      (wall) => wall.id === activeOrder.wall,
    )

    if (
      assignedWall?.dept !== activeOrder.dept ||
      (activeStation && assignedWall?.id !== activeStation.wall)
    ) {
      results.push({
        id: 'wrong_wall',
        title: 'Incorrect wall assignment',
        detail: `Station ${activeStation?.id ?? 'unknown'} is assigned to wall ${activeStation?.wall ?? 'unknown'}. Actual wall ${activeOrder.wall} belongs to ${assignedWall?.dept ?? 'unknown'}.`,
      })
    }

    const misplaced = actualItems.filter(
      (item) =>
        item.orderId === activeOrder.id &&
        (item.actualWall !== activeOrder.wall ||
          item.actualChute !== activeOrder.chute),
    )

    if (misplaced.length > 0) {
      results.push({
        id: 'item_misroute',
        title: 'Items split across chutes or walls',
        detail: `${misplaced.length} item(s) did not reach the order's assigned wall ${activeOrder.wall}, chute ${activeOrder.chute}.`,
      })
    }

    const missing = activeOrder.items.filter(
      (item) => !actualIds.has(item.id),
    )

    if (missing.length > 0) {
      results.push({
        id: 'missing_item',
        title: 'Missing items',
        detail: `Missing ${missing.map((item) => item.sku ?? item.id).join(', ')}.`,
      })
    }

    const extra = actualItems.filter(
      (item) =>
        item.orderId === activeOrder.id &&
        !expectedIds.has(item.id) &&
        !item.duplicateOf &&
        item.failure !== 'mixed_order',
    )

    if (extra.length > 0) {
      results.push({
        id: 'extra_item',
        title: 'Unexpected items',
        detail: `${extra.length} unexpected item(s) found in the shipment.`,
      })
    }

    const duplicates = actualItems.filter(
      (item) =>
        item.orderId === activeOrder.id && item.duplicateOf,
    )

    if (duplicates.length > 0) {
      results.push({
        id: 'duplicate_scan',
        title: 'Duplicate items',
        detail: `${duplicates.length} duplicate item(s) found.`,
      })
    }

    const mixed = actualItems.filter(
      (item) =>
        item.failure === 'mixed_order' ||
        item.orderId !== activeOrder.id,
    )

    if (mixed.length > 0) {
      results.push({
        id: 'mixed_order',
        title: 'Mixed order',
        detail: `${mixed.length} item(s) belonging to another order found in this order's chute.`,
      })
    }

    const correctPackage = selectPackage(
      activeOrder.expectedDept ?? activeOrder.dept,
      activeOrder.items,
    )

    if (correctPackage && activeOrder.pkg !== correctPackage.id) {
      results.push({
        id: 'wrong_package',
        title: 'Incorrect package selection',
        detail: `Expected ${correctPackage.id}; actual package is ${activeOrder.pkg}.`,
      })
    }

    const expectedWeight = calculateExpectedWeight(
      activeOrder.items,
      activeOrder.pkg,
    )

    const weightRange = getWeightRange(
      expectedWeight,
      activeOrder.items.length,
    )

    const actualWeight =
      actualItems.reduce((total, item) => total + item.w, 0) +
      (BOXES.find((box) => box.id === activeOrder.pkg)?.weight ?? 0) +
      15

    if (
      actualWeight < weightRange.min ||
      actualWeight > weightRange.max
    ) {
      results.push({
        id: 'weight_discrepancy',
        title: 'Weight outside acceptable range',
        detail: `Expected ${expectedWeight}g. Actual ${actualWeight}g. Allowed ${weightRange.min}–${weightRange.max}g.`,
      })
    }

    const packageData = BOXES.find(
      (box) => box.id === activeOrder.pkg,
    )

    if (
      packageData &&
      !fits(
        getCombinedDimensions(activeOrder.items),
        packageData.dimensions,
      )
    ) {
      results.push({
        id: 'wrong_package_fit',
        title: 'Package dimensions do not fit',
        detail: 'The combined shipment dimensions exceed the selected package.',
      })
    }

    const chute = scenario.locations.find(
      (location) =>
        location.wall === activeOrder.wall &&
        location.chute === activeOrder.chute,
    )

    if (
      chute?.dimensions &&
      packageData &&
      !fits(packageData.dimensions, chute.dimensions)
    ) {
      results.push({
        id: 'chute_capacity',
        title: 'Shipment exceeds chute capacity',
        detail: `Package ${activeOrder.pkg} does not fit the assigned chute dimensions.`,
      })
    }

    return results
  }, [activeOrder, activeStation, actualItems, scenario])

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

  const generateBatch = () => {
    setScenario(build(0.25, BATCH_SETTINGS))
    setSelectedOrder(null)
    setMessage('New test batch generated.')
  }

  const recordFindings = async () => {
    if (!activeOrder || findings.length === 0) return

    setLoading(true)
    setMessage('')

    try {
      for (const finding of findings) {
        const response = await fetch('/api/leaks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kind: finding.id,
            orderId: activeOrder.id,
            wall: activeOrder.wall,
            chute: activeOrder.chute,
            detail: finding.detail,
          }),
        })

        if (!response.ok) throw new Error()
      }

      setMessage('Findings saved to incident history.')
      await loadLeaks()
    } catch {
      setMessage('Could not save all findings.')
    } finally {
      setLoading(false)
    }
  }

  const expectedWeight = activeOrder
    ? calculateExpectedWeight(activeOrder.items, activeOrder.pkg)
    : 0

  const weightRange = activeOrder
    ? getWeightRange(expectedWeight, activeOrder.items.length)
    : { min: 0, max: 0 }

  const actualWeight = activeOrder
    ? actualItems.reduce((total, item) => total + item.w, 0) +
      (BOXES.find((box) => box.id === activeOrder.pkg)?.weight ?? 0) +
      15
    : 0

  const weightPass =
    actualWeight >= weightRange.min && actualWeight <= weightRange.max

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
        .finding { padding:12px; margin:8px 0; border:1px solid #92400e; border-radius:8px; background:#422006; }
        .good { padding:12px; margin:8px 0; border:1px solid #166534; border-radius:8px; background:#052e16; }
        .route { padding:14px; background:#0f172a; border:1px solid #334155; border-radius:8px; }
        table { width:100%; border-collapse:collapse; text-align:left; }
        th,td { padding:9px; border-bottom:1px solid #334155; }
        button:disabled { opacity:.45; cursor:not-allowed; }
      `}</style>

      <h1>Packing System Debugger</h1>
      <p className="muted">
        Reproduce packing, weight, department, wall, and chute errors.
      </p>

      <section className="panel">
        <h2>Test controls</h2>
        <p className="muted">
          {scenario.orders.length} orders · {scenario.stations.length} stations · {scenario.walls.length} walls · {scenario.locations.length} chutes
        </p>
        <button className="btn selected" onClick={generateBatch}>
          Generate new test batch
        </button>
      </section>

      <section className="panel">
        <h2>Induction station assignments</h2>
        <p className="muted">
          Each station is currently modeled as having one dedicated wall.
        </p>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Station</th>
                <th>Department</th>
                <th>Assigned wall</th>
                <th>Chutes</th>
              </tr>
            </thead>
            <tbody>
              {scenario.stations.map((station) => (
                <tr key={station.id}>
                  <td>{station.name}</td>
                  <td>{station.dept}</td>
                  <td>{station.wall}</td>
                  <td>
                    {scenario.walls.find((wall) => wall.id === station.wall)?.chutes.length ?? 0}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2>Orders</h2>
        <div className="grid">
          {scenario.orders.map((order) => (
            <button
              key={order.id}
              className={`btn ${selectedOrder === order.id ? 'selected' : ''}`}
              onClick={() => {
                setSelectedOrder(order.id)
                setMessage('')
              }}
            >
              {order.id}
              <br />
              <small>
                {order.stationId ?? 'No station'} · Wall {order.wall} · Chute {order.chute}
              </small>
            </button>
          ))}
        </div>
      </section>

      {activeOrder && (
        <>
          <section className="panel">
            <h2>Order overview: {activeOrder.id}</h2>

            <div className="route">
              <p className="muted">ROUTING PATH</p>
              <strong>{activeStation?.name ?? activeOrder.stationId ?? 'Unknown station'}</strong>
              <p className="muted">
                {activeStation?.dept ?? 'Unknown department'} induction station
              </p>
              <p>↓</p>
              <strong>Wall {activeOrder.wall}</strong>
              <p className="muted">
                Wall department: {activeWall?.dept ?? 'Unknown'}
              </p>
              <p>↓</p>
              <strong>Chute {activeOrder.chute}</strong>
              <p className="muted">
                All items for this order should arrive here.
              </p>
            </div>

            <div className="grid" style={{ marginTop: 16 }}>
              <div>
                <p className="muted">Expected department</p>
                <strong>{activeOrder.expectedDept}</strong>
              </div>
              <div>
                <p className="muted">Actual department</p>
                <strong>{activeOrder.dept}</strong>
              </div>
              <div>
                <p className="muted">Induction station</p>
                <strong>{activeOrder.stationId ?? 'Unknown'}</strong>
              </div>
              <div>
                <p className="muted">Assigned wall</p>
                <strong>{activeOrder.wall}</strong>
              </div>
              <div>
                <p className="muted">Assigned chute</p>
                <strong>{activeOrder.chute}</strong>
              </div>
              <div>
                <p className="muted">Selected package</p>
                <strong>{activeOrder.pkg}</strong>
              </div>
              <div>
                <p className="muted">Expected item count</p>
                <strong>{activeOrder.items.length}</strong>
              </div>
            </div>
          </section>

          <section className="panel">
            <h2>Packing calculation</h2>
            <p>Selected package: <strong>{activeOrder.pkg}</strong></p>
            <p>Package weight: {BOXES.find((box) => box.id === activeOrder.pkg)?.weight ?? 'Unknown'}g</p>
            <p>Dunnage weight: 15g (sample value)</p>
            <p>Expected total: <strong>{expectedWeight}g</strong></p>
            <p>Actual simulated total: <strong>{actualWeight}g</strong></p>
            <p>Acceptable range: {weightRange.min}g – {weightRange.max}g</p>
            <p>
              Weight result:{' '}
              <strong style={{ color: weightPass ? '#86efac' : '#fca5a5' }}>
                {weightPass ? 'PASS' : 'KICKOUT'}
              </strong>
            </p>
          </section>

          <section className="panel">
            <h2>Expected products</h2>
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Product</th>
                    <th>Weight</th>
                    <th>Dimensions</th>
                  </tr>
                </thead>
                <tbody>
                  {activeOrder.items.map((item) => {
                    const product = PRODUCTS.find((p) => p.sku === item.sku)
                    return (
                      <tr key={item.id}>
                        <td>{item.sku}</td>
                        <td>{product?.name ?? 'Unknown product'}</td>
                        <td>{item.w}g</td>
                        <td>
                          {item.dimensions
                            ? `${item.dimensions.length} × ${item.dimensions.width} × ${item.dimensions.height}`
                            : 'Unknown'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <h2>Actual shipment contents</h2>
            {actualItems.length === 0 ? (
              <p className="muted">No items reached a chute.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>SKU</th>
                      <th>Weight</th>
                      <th>Actual wall</th>
                      <th>Actual chute</th>
                      <th>Flag</th>
                    </tr>
                  </thead>
                  <tbody>
                    {actualItems.map((item) => (
                      <tr key={`${item.id}-${item.actualWall}-${item.actualChute}`}>
                        <td>{item.id}</td>
                        <td>{item.sku ?? 'Unknown'}</td>
                        <td>{item.w}g</td>
                        <td>{item.actualWall}</td>
                        <td>{item.actualChute}</td>
                        <td>{item.failure ?? (item.duplicateOf ? 'duplicate' : '—')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <h2>Detected problems</h2>
            {findings.length === 0 ? (
              <div className="good">
                No problems detected by the current test rules.
              </div>
            ) : (
              findings.map((finding) => (
                <div className="finding" key={finding.id}>
                  <strong>{finding.title}</strong>
                  <p>{finding.detail}</p>
                  <small className="muted">Test flag: {finding.id}</small>
                </div>
              ))
            )}

            <button
              className="btn selected"
              disabled={loading || findings.length === 0}
              onClick={recordFindings}
            >
              {loading ? 'Saving...' : 'Record findings'}
            </button>
          </section>
        </>
      )}

      {message && (
        <section className="panel" role="status">{message}</section>
      )}

      <section className="panel">
        <h2>Saved incident history</h2>
        <button className="btn" onClick={loadLeaks}>Refresh history</button>
        {leaks.length === 0 ? (
          <p className="muted">No saved findings yet.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Finding</th>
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

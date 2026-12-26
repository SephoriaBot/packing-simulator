import { useState } from 'react'

export function Losses() {
  const [v, setV] = useState({
    stations: '98',
    rate: '150',
    items: '5',
    leakItems: '1',
    hours: '10',
    leak: '10',
    swing: '2',
    minutes: '7',
    wage: '22',
  })

  const num = (k: keyof typeof v) => Math.max(0, Number(v[k]) || 0)
  const fmt = (x: number) => Math.round(x).toLocaleString()
  const money = (x: number) => `$${fmt(x)}`

  const totalItems = num('stations') * num('rate') * num('hours')

  const scenario = (label: string, percent: number) => {
    const rate = Math.min(100, Math.max(0, percent))
    const share = rate / 100
    const avgItems = share * num('leakItems') + (1 - share) * num('items')
    const leaks = avgItems > 0 ? (totalItems / avgItems) * share : 0
    const lost = (leaks * num('minutes')) / 60
    return { label, rate, leaks, lost, cost: lost * num('wage') }
  }

  const rows = [
    scenario('Low', num('leak') - num('swing')),
    scenario('Expected', num('leak')),
    scenario('High', num('leak') + num('swing')),
  ]

  const field = (k: keyof typeof v, label: string) => (
    <label>
      {label}
      <input
        type="number"
        min="0"
        inputMode="decimal"
        value={v[k]}
        onChange={(e) => setV({ ...v, [k]: e.target.value })}
      />
    </label>
  )

  return (
    <section className="sim">
      <div className="status">
        <strong>Expected per shift:</strong> {fmt(rows[1].leaks)} leaked
        orders, {fmt(rows[1].lost)} labor hours, {money(rows[1].cost)}.
      </div>

      <table>
        <thead>
          <tr>
            <th>Case</th>
            <th>Leaks</th>
            <th>Hours</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td>{r.label} ({r.rate}%)</td>
              <td>{fmt(r.leaks)}</td>
              <td>{fmt(r.lost)}</td>
              <td>{money(r.cost)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Assumptions</h2>
      {field('leak', 'Leaked orders (%)')}
      {field('swing', 'Deviation (plus or minus points)')}
      {field('stations', 'Stations running')}
      {field('rate', 'Items per station per hour')}
      {field('items', 'Items per normal order')}
      {field('leakItems', 'Items per leaked order')}
      {field('hours', 'Hours per shift')}
      {field('minutes', 'Rework minutes per leak')}
      {field('wage', 'Labor cost per hour ($)')}

      <p>
        <small>
          Estimates only. Cost covers rework labor, not materials or
          missed volume.
        </small>
      </p>
    </section>
  )
}

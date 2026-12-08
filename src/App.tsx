
import { useEffect, useMemo, useState } from 'react'
import { LogLeak, LeakReport } from './Leaks'
import { Present } from './Present'
import { NON_AFE_DEPTS } from './sim'
import { BusinessCase } from './BusinessCase'
import {
  DEFAULT_CTL,
  initial,
  tick,
  status,
  forecast,
  speeds,
  chutesOpen,
  smartPackCapacity,
  MAX_PACKERS,
  MAX_SORTERS,
  PPW_LIMIT,
  type Controls,
  type Flow,
  type Plan,
} from './flow'

type Page = 'present' | 'log' | 'report' | 'sim' | 'predict' | 'business'

type Slider = {
  key: Exclude<
    keyof Controls,
    'floorDown' | 'min99' | 'departmentArrivals' | 'departmentCapacities'
  >
  label: string
  min: number
  max: number
  step: number
}

const SLIDERS: Slider[] = [
  { key: 'wallsOpen', label: 'AFE walls open (of 14)', min: 1, max: 14, step: 1 },
  { key: 'otherWalls', label: 'Other department walls open', min: 0, max: 28, step: 1 },
  { key: 'shipmentsPerHour', label: 'Shipments per hour', min: 100, max: 6000, step: 60 },
  { key: 'packers', label: 'Packers working', min: 0, max: MAX_PACKERS, step: 1 },
  { key: 'packerRate', label: 'Base packer speed (items/hour)', min: 60, max: 300, step: 10 },
  { key: 'packerVariation', label: 'Packer rate variation (%)', min: 0, max: 50, step: 5 },
  { key: 'sorters', label: 'Sorters working', min: 0, max: MAX_SORTERS, step: 1 },
  { key: 'sorterRate', label: 'Sorter speed (items/hour)', min: 100, max: 400, step: 10 },
  { key: 'inductors', label: 'Inductors working', min: 0, max: 30, step: 1 },
  { key: 'inductorRate', label: 'Inductor speed (items/hour)', min: 800, max: 1000, step: 10 },
  { key: 'spStations', label: 'Smart Pack tote stations open', min: 1, max: 30, step: 1 },
  { key: 'spArrivals', label: 'Smart Pack tote orders arriving/min', min: 0, max: 6, step: 0.1 },
  { key: 'itemsPerOrder', label: 'Average items per order', min: 1, max: 6, step: 0.5 },
]

const DEPARTMENT_LABELS: Record<string, string> = {
  SMART_PACK: 'Smart Pack',
  PACK_SINGLES: 'Pack Singles',
  PACK_BATCH: 'Pack Batch',
  PROBLEM_SOLVE: 'Problem Solve',
  OTHER: 'Other',
}

const INITIAL_CTL: Controls = {
  ...DEFAULT_CTL,
  departmentArrivals: Object.fromEntries(
    NON_AFE_DEPTS
      .filter((dept) => dept !== 'SMART_PACK')
      .map((dept) => [dept, 0]),
  ),
}

const SCENARIOS: { name: string; patch: Partial<Controls> }[] = [
  { name: 'Normal day', patch: {} },
  { name: 'Floor goes down', patch: { floorDown: true } },
  { name: 'Short on packers', patch: { packers: 24 } },
  { name: 'Short on sorters', patch: { sorters: 8 } },
  { name: 'Smart Pack backed up', patch: { spArrivals: 4.6, spStations: 8 } },
]

const number = (n: number) => Math.round(n).toLocaleString()
const money = (n: number) => `$${n.toFixed(2)}`
const minutes = (n: number | null) =>
  n === null ? 'None in 4 hours' : `${n} min`

export default function App() {
  const [page, setPage] = useState<Page>('present')
  const [flow, setFlow] = useState<Flow>(() => initial(DEFAULT_CTL.wallsOpen))
  const [ctl, setCtl] = useState<Controls>(INITIAL_CTL)
  const [running, setRunning] = useState(false)
  const [speed, setSpeed] = useState(5)
  const [theme, setTheme] = useState<'day' | 'night'>('day')
  const [numberDrafts, setNumberDrafts] = useState<Record<string, string>>({})

  const draftValue = (key: string, fallback: number) =>
    numberDrafts[key] ?? String(fallback)

  const updateDraft = (
    key: string,
    value: string,
    commit: (value: string) => void,
  ) => {
    setNumberDrafts((current) => ({ ...current, [key]: value }))
    commit(value === '' ? '0' : value)
  }

  const [baseKick, setBaseKick] = useState(0.17)
  const [slamMin, setSlamMin] = useState(5)
  const [recoveryAvg, setRecoveryAvg] = useState(5)
  const [recoveryWiggle, setRecoveryWiggle] = useState(1)
  const [hourlyRate, setHourlyRate] = useState(22)
  const [upgradeCost, setUpgradeCost] = useState(8)
  const [upgradeExposureMin, setUpgradeExposureMin] = useState(90)
  const [upgradeExposureMax, setUpgradeExposureMax] = useState(100)

  const [pin, setPin] = useState<Controls & {
    incomplete: number
    ready: number
    tote: number
    departmentQueues: Record<string, number>
  }>({
    ...INITIAL_CTL,
    incomplete: 200,
    ready: 250,
    tote: 20,
    departmentQueues: {},
  })

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    if (!running) return

    const timer = window.setInterval(() => {
      setFlow((current) => {
        let next = current
        for (let i = 0; i < speed; i++) {
          next = tick(next, ctl)
        }
        return next
      })
    }, 500)

    return () => window.clearInterval(timer)
  }, [running, speed, ctl])

  const update = (patch: Partial<Controls>) => {
    setCtl((current) => ({ ...current, ...patch }))
  }

  const updateDepartment = (
    dept: string,
    field: 'departmentArrivals' | 'departmentCapacities',
    value: string,
  ) => {
    setCtl((current) => {
      const values = { ...(current[field] ?? {}) }

      if (value.trim() === '') {
        delete values[dept]
      } else {
        const parsed = Number(value)
        if (!Number.isFinite(parsed)) return current
        values[dept] = Math.max(0, parsed)
      }

      return {
        ...current,
        [field]: values,
      }
    })
  }

  const updateDepartmentArrival = (dept: string, value: string) => {
    if (dept === 'SMART_PACK') {
      update({ spArrivals: Math.max(0, Number(value) || 0) })
      return
    }

    updateDepartment(dept, 'departmentArrivals', value)
  }

  const startScenario = (patch: Partial<Controls>) => {
    const next = { ...INITIAL_CTL, ...patch }
    setCtl(next)
    setFlow(initial(next.wallsOpen))
    setNumberDrafts({})
    setSpeed(5)
    setRunning(true)
    setPage('sim')
  }

  const reset = () => {
    setRunning(false)
    setFlow(initial(ctl.wallsOpen))
    setNumberDrafts({})
  }

  const copyFromSimulation = () => {
    setNumberDrafts({})
    setPin((current) => ({
      ...current,
      ...ctl,
      incomplete: Math.round(flow.incomplete),
      ready: Math.round(flow.ready),
      tote: Math.round(flow.tote),
      departmentQueues: {
        ...flow.departmentQueues,
      },
    }))
  }

  const pinFlow: Flow = {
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
    departmentQueues: {
      ...pin.departmentQueues,
      SMART_PACK: pin.tote,
    },
  }

  const pinControls: Controls = {
    itemsPerOrder: pin.itemsPerOrder,
    wallsOpen: pin.wallsOpen,
    otherWalls: pin.otherWalls,
    shipmentsPerHour: pin.shipmentsPerHour,
    packers: pin.packers,
    packerRate: pin.packerRate,
    packerVariation: pin.packerVariation,
    sorters: pin.sorters,
    sorterRate: pin.sorterRate,
    inductors: pin.inductors,
    inductorRate: pin.inductorRate,
    spStations: pin.spStations,
    spArrivals: pin.spArrivals,
    floorDown: pin.floorDown,
    min99: pin.min99,
    departmentArrivals: pin.departmentArrivals,
    departmentCapacities: pin.departmentCapacities,
  }

  const applyPredictToSimulation = () => {
    const startingFlow = initial(pin.wallsOpen)

    setRunning(false)
    setCtl(pinControls)
    setFlow({
      ...startingFlow,
      ...pinFlow,
      departmentQueues: {
        ...(startingFlow.departmentQueues ?? {}),
        ...pin.departmentQueues,
        SMART_PACK: pin.tote,
      },
    })
    setNumberDrafts({})
    setSpeed(5)
    setPage('sim')
    setRunning(true)
  }

  const plans: { name: string; plan?: Plan }[] = [
    { name: 'Do nothing' },
    {
      name: 'Add 10 packers now',
      plan: {
        at: 0,
        patch: { packers: Math.min(MAX_PACKERS, pin.packers + 10) },
      },
    },
    {
      name: 'Start MINs 99 now',
      plan: { at: 0, patch: { min99: true } },
    },
    {
      name: 'Start MINs 99 in 30 min',
      plan: { at: 30, patch: { min99: true } },
    },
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

  const forecasts = useMemo(
    () =>
      plans.map((option) => ({
        ...option,
        result: forecast(pinFlow, pinControls, option.plan),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, pin],
  )

  const baseline = forecasts[0]?.result

  const best = forecasts.slice(1).sort((a, b) => {
    const aLock = a.result.lockIn ?? Infinity
    const bLock = b.result.lockIn ?? Infinity

    return (
      bLock - aLock ||
      a.result.held - b.result.held ||
      a.result.diverted - b.result.diverted
    )
  })[0]

  const needsHelp =
    !!baseline &&
    (
      baseline.lockIn !== null ||
      baseline.warnIn !== null ||
      baseline.diverted > 0
    )

  const state = status(flow, ctl)
  const chuteCapacity = chutesOpen(ctl)
  const toteCapacity = smartPackCapacity(ctl)

  const nonAfeQueued = NON_AFE_DEPTS.reduce(
    (total, dept) => total + (flow.departmentQueues?.[dept] ?? 0),
    0,
  )

  const rejected = flow.diverted
  const recoveryHours = (rejected * recoveryAvg) / 60
  const laborCost = recoveryHours * hourlyRate
  const averageExposure =
    ((upgradeExposureMin + upgradeExposureMax) / 2) / 100
  const upgradeExposure =
    rejected * upgradeCost * averageExposure
  const totalImpact = laborCost + upgradeExposure

  const otherKickouts =
    Math.max(0, flow.packed - rejected) * baseKick
  const estimatedKickouts = rejected + otherKickouts
  const estimatedSlamHours = (estimatedKickouts * slamMin) / 60

  const activePackerRates = flow.packerRates ?? []
  const activePackerOutput = flow.packerOutput ?? []
  const averagePackerRate =
    activePackerRates.length > 0
      ? activePackerRates.reduce((total, rate) => total + rate, 0) /
        activePackerRates.length
      : 0
  const totalPackerOutput = activePackerOutput.reduce(
    (total, output) => total + output,
    0,
  )
  const currentHour = Math.floor(flow.t / 60) + 1

  const currentSpeeds = {
    ...speeds(ctl),
    packers:
      activePackerRates.length > 0
        ? activePackerRates.reduce((total, rate) => total + rate, 0) /
          60 /
          Math.max(1, ctl.itemsPerOrder)
        : speeds(ctl).packers,
  }

  const setPinNumber = (
    key: 'incomplete' | 'ready' | 'tote',
    value: string,
  ) => {
    setPin((current) => ({
      ...current,
      [key]: Math.max(0, Number(value) || 0),
    }))
  }

  return (
    <div className="app">
      <header className="top">
        <span>
          {page === 'sim'
            ? `Simulation · Minute ${flow.t}`
            : page === 'predict'
              ? 'Predict'
              : 'Leak tracker'}
        </span>

        <button
          onClick={() =>
            setTheme((current) => current === 'day' ? 'night' : 'day')
          }
        >
          {theme === 'day' ? 'Night mode' : 'Day mode'}
        </button>
      </header>

      <nav className="tabs">
        <button
          className={page === 'present' ? 'on' : ''}
          onClick={() => setPage('present')}
        >
          Walkthrough
        </button>
        <button
          className={page === 'log' ? 'on' : ''}
          onClick={() => setPage('log')}
        >
          Log a leak
        </button>
        <button
          className={page === 'report' ? 'on' : ''}
          onClick={() => setPage('report')}
        >
          Leak report
        </button>
        <button
          className={page === 'sim' ? 'on' : ''}
          onClick={() => setPage('sim')}
        >
          Simulation
        </button>
        <button
          className={page === 'predict' ? 'on' : ''}
          onClick={() => setPage('predict')}
        >
          Predict
        </button>
        <button
          className={page === 'business' ? 'on' : ''}
          onClick={() => setPage('business')}
        >
          Business case
        </button>
      </nav>

      {page === 'present' ? (
        <Present
          go={(destination) =>
            setPage(destination === 'pack' ? 'sim' : destination)
          }
        />
      ) : page === 'log' ? (
        <LogLeak />
      ) : page === 'report' ? (
        <LeakReport />
      ) : page === 'sim' ? (
        <section className="sim">
          <p>
            Model shipment flow through the operation. Choose a scenario
            to start, then adjust staffing, rates, and capacity.
          </p>

          <div className="switches">
            {SCENARIOS.map((scenario) => (
              <button
                key={scenario.name}
                className="act alt"
                onClick={() => startScenario(scenario.patch)}
              >
                {scenario.name}
              </button>
            ))}
          </div>

          <div className={`status ${state.level}`}>
            <strong>
              {state.level === 'ok'
                ? 'Running'
                : state.level === 'warn'
                  ? 'Warning'
                  : 'Locked'}
              .
            </strong>{' '}
            {state.text}
          </div>

          <div className="cards">
            <div className="card">
              <small>Empty AFE chutes</small>
              <strong>{number(flow.free)}</strong>
              <div className="meter">
                <div
                  style={{
                    width: `${Math.min(100, flow.free / Math.max(1, chuteCapacity) * 100)}%`,
                  }}
                />
              </div>
              <small>of {number(chuteCapacity)}</small>
            </div>

            <div className="card">
              <small>Orders waiting for items</small>
              <strong>{number(flow.incomplete)}</strong>
              <small>Sort side</small>
            </div>

            <div className="card">
              <small>Orders ready to pack</small>
              <strong>{number(flow.ready)}</strong>
              <small>Pack side</small>
            </div>

            <div className="card">
              <small>Smart Pack orders waiting</small>
              <strong>{number(flow.tote)}</strong>
              <div className="meter">
                <div
                  style={{
                    width: `${Math.min(100, flow.tote / Math.max(1, toteCapacity) * 100)}%`,
                  }}
                />
              </div>
              <small>Station capacity: {number(toteCapacity)}</small>
            </div>

            <div className="card">
              <small>Cross-department shipments sent to AFE</small>
              <strong>{number(rejected)}</strong>
              <small>Automatically rejected at SLAM</small>
            </div>

            <div className="card">
              <small>Non-AFE shipments still queued</small>
              <strong>{number(nonAfeQueued)}</strong>
              <small>Waiting in their department queues</small>
            </div>
          </div>

          <h2>Individual packer performance</h2>

          <div className="cards">
            <div className="card">
              <small>Active packers</small>
              <strong>{number(activePackerRates.length)}</strong>
              <small>Current hour: {currentHour}</small>
            </div>

            <div className="card">
              <small>Average individual rate</small>
              <strong>{averagePackerRate.toFixed(1)}</strong>
              <small>Items per hour per packer</small>
            </div>

            <div className="card">
              <small>Combined packing capacity</small>
              <strong>{currentSpeeds.packers.toFixed(1)}</strong>
              <small>Orders per minute at current rates</small>
            </div>

            <div className="card">
              <small>Actual orders packed this minute</small>
              <strong>{totalPackerOutput.toFixed(2)}</strong>
              <small>Limited by available ready orders</small>
            </div>
          </div>

          {activePackerRates.length > 0 ? (
            <details>
              <summary><strong>View individual packer rates</strong></summary>
              <table>
                <thead>
                  <tr>
                    <th>Packer</th>
                    <th>Rate (items/hr)</th>
                    <th>Output (orders/min)</th>
                  </tr>
                </thead>
                <tbody>
                  {activePackerRates.map((rate, index) => (
                    <tr key={index}>
                      <td>{index + 1}</td>
                      <td>{rate.toFixed(1)}</td>
                      <td>{(activePackerOutput[index] ?? 0).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ) : (
            <p>
              <small>
                Start the simulation to generate individual packer rates.
              </small>
            </p>
          )}

          <h2>MINs 99 operational impact</h2>

          <div className="cards">
            <div className="card">
              <small>MINs 99 status</small>
              <strong>{ctl.min99 ? 'Active' : 'Inactive'}</strong>
              <small>
                {ctl.min99
                  ? 'New AFE releases are held'
                  : 'Normal release behavior'}
              </small>
            </div>

            <div className="card">
              <small>Time running MINs 99</small>
              <strong>{number(flow.min99Minutes ?? 0)} min</strong>
              <small>Cumulative active time</small>
            </div>

            <div className="card">
              <small>Existing AFE shipments packed during MINs 99</small>
              <strong>{number(flow.min99Cleared ?? 0)}</strong>
              <small>Completed through normal packing</small>
            </div>

            <div className="card">
              <small>Incoming demand deferred</small>
              <strong>{number(flow.min99Deferred ?? 0)}</strong>
              <small>Estimated shipments held from release</small>
            </div>
          </div>

          <p>
            <small>
              MINs 99 does not instantly empty AFE chutes. Existing work
              continues through sorting and packing. The deferred-demand
              figure estimates incoming shipments held while MINs 99 is active.
            </small>
          </p>

          <h2>Cross-department rejection impact</h2>

          <div className="cards">
            <div className="card">
              <small>Shipments rejected at SLAM</small>
              <strong>{number(rejected)}</strong>
            </div>

            <div className="card">
              <small>Shipments delayed / CPT at risk</small>
              <strong>{number(rejected)}</strong>
              <small>Estimate, not confirmed missed CPTs</small>
            </div>

            <div className="card">
              <small>Recovery time per shipment</small>
              <strong>{recoveryAvg.toFixed(1)} min</strong>
              <small>Plus/minus {recoveryWiggle} min variation</small>
            </div>

            <div className="card">
              <small>Total recovery time</small>
              <strong>{recoveryHours.toFixed(1)} hrs</strong>
              <small>Estimated</small>
            </div>

            <div className="card">
              <small>Recovery labor cost</small>
              <strong>{money(laborCost)}</strong>
              <small>Estimated</small>
            </div>

            <div className="card">
              <small>Shipping-upgrade cost exposure</small>
              <strong>{money(upgradeExposure)}</strong>
              <small>
                {upgradeExposureMin}–{upgradeExposureMax}% exposure assumption
              </small>
            </div>

            <div className="card">
              <small>Total estimated financial impact</small>
              <strong>{money(totalImpact)}</strong>
              <small>Labor plus upgrade exposure</small>
            </div>
          </div>

          {flow.packed > 0 && (
            <div className="status">
              <strong>Estimated SLAM workload.</strong>{' '}
              {number(estimatedKickouts)} total estimated kickouts,
              including {number(rejected)} cross-department rejections.
              Approximately {estimatedSlamHours.toFixed(1)} hours using
              the general SLAM time setting.
            </div>
          )}

          <div className="switches">
            <button
              className="act"
              onClick={() => setRunning((current) => !current)}
            >
              {running ? 'Pause' : 'Play'}
            </button>

            {[1, 5, 20].map((value) => (
              <button
                key={value}
                className={`act ${speed === value ? '' : 'alt'}`}
                onClick={() => setSpeed(value)}
              >
                {value} min/sec
              </button>
            ))}

            <button className="act alt" onClick={reset}>
              Reset
            </button>
          </div>

          <div className="switches">
            <button
              className={`act ${ctl.floorDown ? 'on' : 'alt'}`}
              onClick={() => update({ floorDown: !ctl.floorDown })}
            >
              Floor down: {ctl.floorDown ? 'on' : 'off'}
            </button>

            <button
              className={`act ${ctl.min99 ? 'on' : 'alt'}`}
              onClick={() => update({ min99: !ctl.min99 })}
            >
              MINs 99: {ctl.min99 ? 'on' : 'off'}
            </button>
          </div>

          <h2>Throughput by process</h2>
          <table>
            <tbody>
              {(['pick', 'inductors', 'sorters', 'packers'] as const).map((key) => {
                const slowest = (
                  ['inductors', 'sorters', 'packers'] as const
                ).reduce((a, b) =>
                  currentSpeeds[a] <= currentSpeeds[b] ? a : b
                )

                const names = {
                  pick: 'Pick sends',
                  inductors: 'Inductors',
                  sorters: 'Sorters',
                  packers: 'Packers',
                }

                return (
                  <tr key={key}>
                    <td>{names[key]}</td>
                    <td>
                      {currentSpeeds[key].toFixed(1)} orders/min
                      {key === slowest && key !== 'pick' ? ' · Slowest' : ''}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <details>
            <summary><strong>Advanced settings</strong></summary>

            {SLIDERS.map((slider) => (
              <label key={slider.key}>
                {slider.label}:{' '}
                {slider.key === 'packerVariation'
                  ? `${Math.round(Number(ctl[slider.key] ?? 0) * 100)}%`
                  : Number(ctl[slider.key]).toFixed(
                      slider.step < 1 ? 1 : 0,
                    )}
                <input
                  type="range"
                  min={slider.min}
                  max={slider.max}
                  step={slider.step}
                  value={
                    slider.key === 'packerVariation'
                      ? Number(ctl[slider.key] ?? 0) * 100
                      : Number(ctl[slider.key])
                  }
                  onChange={(event) =>
                    update({
                      [slider.key]:
                        slider.key === 'packerVariation'
                          ? Number(event.target.value) / 100
                          : Number(event.target.value),
                    } as Partial<Controls>)
                  }
                />
              </label>
            ))}

            <h3>Non-AFE department flow</h3>

            {NON_AFE_DEPTS.map((dept) => (
              <div key={dept} className="department-settings">
                <strong>{DEPARTMENT_LABELS[dept] ?? dept}</strong>

                <label>
                  Arrivals per minute
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={draftValue(
                      `arrival-${dept}`,
                      dept === 'SMART_PACK'
                        ? ctl.spArrivals
                        : ctl.departmentArrivals?.[dept] ?? 0,
                    )}
                    onChange={(event) =>
                      updateDraft(
                        `arrival-${dept}`,
                        event.target.value,
                        (value) => updateDepartmentArrival(dept, value),
                      )
                    }
                  />
                </label>

                {dept === 'SMART_PACK' ? (
                  <small>
                    Capacity is determined by the Smart Pack tote stations setting.
                  </small>
                ) : (
                  <label>
                    Queue capacity (leave blank for unlimited)
                    <input
                      type="number"
                      min={0}
                      step={1}
                      placeholder="Unlimited"
                      value={ctl.departmentCapacities?.[dept] ?? ''}
                      onChange={(event) =>
                        updateDepartment(
                          dept,
                          'departmentCapacities',
                          event.target.value,
                        )
                      }
                    />
                  </label>
                )}

                <small>
                  Current queue: {number(flow.departmentQueues?.[dept] ?? 0)}
                  {' · '}
                  Sent to AFE: {number(flow.divertedByDept?.[dept] ?? 0)}
                </small>
              </div>
            ))}

            <h3>SLAM and recovery estimates</h3>

            <label>
              Other kickout rate: {Math.round(baseKick * 100)}%
              <input
                type="range"
                min={0}
                max={0.4}
                step={0.01}
                value={baseKick}
                onChange={(event) => setBaseKick(Number(event.target.value))}
              />
            </label>

            <label>
              General SLAM time per kickout: {slamMin} min
              <input
                type="range"
                min={1}
                max={30}
                value={slamMin}
                onChange={(event) => setSlamMin(Number(event.target.value))}
              />
            </label>

            <label>
              Average recovery/repacking time: {recoveryAvg} min
              <input
                type="range"
                min={1}
                max={30}
                step={0.5}
                value={recoveryAvg}
                onChange={(event) => setRecoveryAvg(Number(event.target.value))}
              />
            </label>

            <label>
              Recovery-time variation: ±{recoveryWiggle} min
              <input
                type="range"
                min={0}
                max={10}
                step={0.5}
                value={recoveryWiggle}
                onChange={(event) => setRecoveryWiggle(Number(event.target.value))}
              />
            </label>

            <label>
              Employee hourly rate: {money(hourlyRate)}
              <input
                type="range"
                min={10}
                max={50}
                step={0.5}
                value={hourlyRate}
                onChange={(event) => setHourlyRate(Number(event.target.value))}
              />
            </label>

            <label>
              Average shipping-upgrade cost: {money(upgradeCost)}
              <input
                type="range"
                min={0}
                max={50}
                step={0.5}
                value={upgradeCost}
                onChange={(event) => setUpgradeCost(Number(event.target.value))}
              />
            </label>

            <label>
              Minimum upgrade exposure: {upgradeExposureMin}%
              <input
                type="range"
                min={0}
                max={100}
                value={upgradeExposureMin}
                onChange={(event) =>
                  setUpgradeExposureMin(
                    Math.min(Number(event.target.value), upgradeExposureMax),
                  )
                }
              />
            </label>

            <label>
              Maximum upgrade exposure: {upgradeExposureMax}%
              <input
                type="range"
                min={0}
                max={100}
                value={upgradeExposureMax}
                onChange={(event) =>
                  setUpgradeExposureMax(
                    Math.max(Number(event.target.value), upgradeExposureMin),
                  )
                }
              />
            </label>

            <p>
              <small>
                These are estimates, not confirmed company costs or confirmed
                missed CPTs. Upgrade exposure defaults to 90–100%.
              </small>
            </p>

            <p>
              <small>
                The current flow model uses {PPW_LIMIT} packable orders per
                wall as its pressure threshold.
              </small>
            </p>
          </details>
        </section>
      ) : page === 'business' ? (
        <BusinessCase
          simulation={{
            elapsedMinutes: flow.t,
            leaks: flow.diverted,
            packed: flow.packed,
            incomplete: flow.incomplete,
            ready: flow.ready,
            min99Active: ctl.min99,
            min99Minutes: flow.min99Minutes ?? 0,
            min99Cleared: flow.min99Cleared ?? 0,
            min99Deferred: flow.min99Deferred ?? 0,
          }}
        />
      ) : (
        <section className="sim">
          <p>
            Enter current operating conditions to forecast chute pressure
            and compare possible interventions.
          </p>

          <button className="act alt" onClick={copyFromSimulation}>
            Copy from simulation
          </button>

          <label>
            Orders waiting for items
            <input
              type="number"
              min={0}
              value={draftValue('pin-incomplete', pin.incomplete)}
              onChange={(event) =>
                updateDraft('pin-incomplete', event.target.value, (value) =>
                  setPinNumber('incomplete', value),
                )
              }
            />
          </label>

          <label>
            Orders ready to pack
            <input
              type="number"
              min={0}
              value={draftValue('pin-ready', pin.ready)}
              onChange={(event) =>
                updateDraft('pin-ready', event.target.value, (value) =>
                  setPinNumber('ready', value),
                )
              }
            />
          </label>

          <label>
            Smart Pack orders waiting
            <input
              type="number"
              min={0}
              value={draftValue('pin-tote', pin.tote)}
              onChange={(event) =>
                updateDraft('pin-tote', event.target.value, (value) =>
                  setPinNumber('tote', value),
                )
              }
            />
          </label>

          <div className="switches">
            <button
              className={`act ${pin.floorDown ? 'on' : 'alt'}`}
              onClick={() =>
                setPin((current) => ({
                  ...current,
                  floorDown: !current.floorDown,
                }))
              }
            >
              Floor down: {pin.floorDown ? 'on' : 'off'}
            </button>

            <button
              className={`act ${pin.min99 ? 'on' : 'alt'}`}
              onClick={() =>
                setPin((current) => ({
                  ...current,
                  min99: !current.min99,
                }))
              }
            >
              MINs 99: {pin.min99 ? 'on' : 'off'}
            </button>
          </div>

          <details>
            <summary><strong>Staffing and speeds</strong></summary>

            {SLIDERS.map((slider) => (
              <label key={slider.key}>
                {slider.label}
                <input
                  type="number"
                  min={0}
                  step={slider.step}
                  value={draftValue(
                    `pin-${slider.key}`,
                    slider.key === 'packerVariation'
                      ? Number(pin[slider.key] ?? 0) * 100
                      : Number(pin[slider.key]),
                  )}
                  onChange={(event) =>
                    updateDraft(
                      `pin-${slider.key}`,
                      event.target.value,
                      (value) =>
                        setPin((current) => ({
                          ...current,
                          [slider.key]:
                            slider.key === 'packerVariation'
                              ? Math.max(0, Number(value) || 0) / 100
                              : Math.max(0, Number(value) || 0),
                        })),
                    )
                  }
                />
              </label>
            ))}
          </details>

          <button className="act" onClick={applyPredictToSimulation}>
            Apply to Simulation
          </button>

          {pin.incomplete + pin.ready > chutesOpen(pin) && (
            <p className="warn">
              Those orders exceed the {number(chutesOpen(pin))} chutes
              on {pin.wallsOpen} open walls.
            </p>
          )}

          {baseline && (
            <>
              <div className={`status ${
                baseline.lockIn !== null
                  ? 'lock'
                  : baseline.warnIn !== null
                    ? 'warn'
                    : ''
              }`}>
                <strong>At this pace:</strong>{' '}
                {baseline.lockIn !== null
                  ? `${baseline.lockText} Lock in about ${baseline.lockIn} minutes.`
                  : baseline.warnIn !== null
                    ? `Warning in about ${baseline.warnIn} minutes. No lock predicted within 4 hours.`
                    : 'No lock or warning predicted within 4 hours.'}
                {baseline.leaksIn !== null &&
                  ` Cross-department overflow begins in about ${baseline.leaksIn} minutes.`}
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
                  {forecasts.map((row) => (
                    <tr
                      key={row.name}
                      style={
                        row === best && needsHelp
                          ? { fontWeight: 700 }
                          : undefined
                      }
                    >
                      <td>{row.name}</td>
                      <td>{minutes(row.result.lockIn)}</td>
                      <td>{number(row.result.diverted)}</td>
                      <td>{number(row.result.held)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {best && needsHelp && (
                <p className="ok">
                  Best result in this comparison: {best.name}.
                </p>
              )}

              {!needsHelp && (
                <p className="ok">
                  Nothing needs fixing at the entered values.
                </p>
              )}

              <p>
                <small>
                  Forecasts are based on the values entered and the model's
                  assumptions. They are comparisons, not exact predictions.
                </small>
              </p>
            </>
          )}
        </section>
      )}
    </div>
  )
}

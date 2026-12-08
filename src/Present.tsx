
import { useMemo, useState } from 'react'
import { DEFAULT_CTL, initial, tick, type Controls } from './flow'

type Go = (page: 'log' | 'report' | 'pack' | 'sim' | 'predict') => void

const BASE_KICK = 0.17
const SLAM_MIN = 5
const RECOVERY_MIN = 5
const HOURLY_RATE = 22
const UPGRADE_COST = 8
const UPGRADE_EXPOSURE = 0.95

const CAUSES: [string, number][] = [
  ['Incorrect package', 25],
  ['Weight outside limits', 25],
  ['Wrong or unreadable label', 20],
  ['Wrong box type', 15],
  ['Damaged package', 15],
]

function run(patch: Partial<Controls>) {
  const c = { ...DEFAULT_CTL, ...patch }
  let f = initial(c.wallsOpen)

  for (let i = 0; i < 240; i++) {
    f = tick(f, c)
  }

  const leaks = f.diverted
  const kicks = leaks + Math.max(0, f.packed - leaks) * BASE_KICK
  const recoveryHours = (leaks * RECOVERY_MIN) / 60
  const laborCost = recoveryHours * HOURLY_RATE
  const upgradeCost = leaks * UPGRADE_COST * UPGRADE_EXPOSURE

  return {
    leaks,
    kicks,
    leakShare: kicks ? leaks / kicks : 0,
    recoveryHours,
    laborCost,
    upgradeCost,
    totalImpact: laborCost + upgradeCost,
  }
}

const Bar = ({
  label,
  pct,
  note,
}: {
  label: string
  pct: number
  note?: string
}) => (
  <div className="barrow">
    <div>
      {label}
      {note ? <small> {note}</small> : null}
    </div>
    <div className="meter">
      <div style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} />
    </div>
  </div>
)

export function Present({ go }: { go: Go }) {
  const [i, setI] = useState(0)

  const normal = useMemo(() => run({}), [])
  const backed = useMemo(
    () => run({ spArrivals: 4.6, spStations: 8 }),
    [],
  )

  const n = (x: number) => Math.round(x).toLocaleString()
  const pct = (x: number) => Math.round(x * 100)
  const money = (x: number) =>
    x.toLocaleString('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 0,
    })

  const slides = [
    {
      title: 'Cross-department routing leaks',
      body: (
        <>
          <p>
            A shipment belonging to another department gets routed through
            an AFE wall. It is processed at the wrong department's station
            and automatically rejected at SLAM.
          </p>
          <p>
            Each leak creates recovery work, extra handling, and potential
            shipment delays.
          </p>
          <small>All simulation results are estimates, not facility measurements.</small>
        </>
      ),
    },
    {
      title: 'How a leak happens',
      body: (
        <>
          <div className="steps">
            {['Pick', 'Induct', 'Sort', 'AFE wall / chute', 'Pack', 'SLAM'].map(
              (step, index) => (
                <span key={step}>
                  <span className={`step ${index === 5 ? 'hot' : ''}`}>
                    {step}
                  </span>
                  {index < 5 ? ' › ' : ''}
                </span>
              ),
            )}
          </div>
          <p>
            A shipment from another department is incorrectly routed to
            an AFE wall and packed there.
          </p>
          <p>
            <strong>SLAM catches the error.</strong> The printer / URL
            machine applies the label and address and performs the normal
            weight check. The shipment is rejected because it belongs
            to another department.
          </p>
          <p>
            It must then be recovered and repacked through its correct
            department.
          </p>
        </>
      ),
    },
    {
      title: 'Why it happens',
      body: (
        <>
          <p>
            When another department backs up, its overflow can be routed
            to an available AFE wall.
          </p>
          <p>
            A shipment entering AFE from a non-AFE department becomes
            a cross-department leak. Its package fit and weight do not
            change its originating department.
          </p>
          <p><strong>Four-hour simulation</strong></p>
          <p>
            Normal conditions: {n(normal.leaks)} leaks.
            <br />
            Smart Pack backed up: {n(backed.leaks)} leaks.
          </p>
          <small>Illustrative results using the current model settings.</small>
        </>
      ),
    },
    {
      title: 'Operational impact',
      body: (
        <>
          <Bar
            label="Normal conditions"
            pct={pct(normal.leakShare)}
            note={`${pct(normal.leakShare)}% of modeled kickouts`}
          />
          <Bar
            label="Smart Pack backed up"
            pct={pct(backed.leakShare)}
            note={`${pct(backed.leakShare)}% of modeled kickouts`}
          />
          <p>
            Recovery time:
            <br />
            Normal: {normal.recoveryHours.toFixed(1)} hours.
            <br />
            Backed up: {backed.recoveryHours.toFixed(1)} hours.
          </p>
          <small>
            Recovery assumes {RECOVERY_MIN} minutes per shipment.
            General SLAM workload is estimated separately at {SLAM_MIN}
            minutes per kickout.
          </small>
        </>
      ),
    },
    {
      title: 'Estimated financial impact',
      body: (
        <>
          <div className="cards">
            <div className="card">
              <small>Normal recovery labor</small>
              <strong>{money(normal.laborCost)}</strong>
            </div>
            <div className="card">
              <small>Normal upgrade exposure</small>
              <strong>{money(normal.upgradeCost)}</strong>
            </div>
            <div className="card">
              <small>Normal total</small>
              <strong>{money(normal.totalImpact)}</strong>
            </div>
            <div className="card">
              <small>Backed-up total</small>
              <strong>{money(backed.totalImpact)}</strong>
            </div>
          </div>
          <small>
            Assumptions: {RECOVERY_MIN} minutes recovery, ${HOURLY_RATE}/hour
            labor, ${UPGRADE_COST} average shipping upgrade, and
            {` ${pct(UPGRADE_EXPOSURE)}% `}upgrade exposure.
            Actual costs may differ.
          </small>
        </>
      ),
    },
    {
      title: 'Shipment delays and other kickouts',
      body: (
        <>
          <p>
            Recovery and repacking interrupt the normal shipment path
            and can put a shipment at risk of missing its CPT.
          </p>
          <p>
            The model estimates shipments at risk; it does not claim
            they definitely missed CPT.
          </p>
          <p><strong>Other possible SLAM kickouts:</strong></p>
          {CAUSES.map(([name, share]) => (
            <Bar key={name} label={name} pct={share * 2} note={`${share}%`} />
          ))}
          <small>
            Other kickout percentages are illustrative assumptions,
            not measured facility data.
          </small>
        </>
      ),
    },
    {
      title: 'Prevent and track leaks',
      body: (
        <>
          <p>
            <strong>Fix routing:</strong> keep shipments assigned to
            their originating department.
          </p>
          <p>
            <strong>Manage capacity:</strong> address backups before
            overflow reaches AFE.
          </p>
          <p>
            <strong>Forecast:</strong> compare staffing, throughput,
            and department capacity to identify potential backups.
          </p>
          <p>
            <strong>Track incidents:</strong> record observed leaks
            and review their causes and recovery impact.
          </p>
          <div className="switches">
            <button className="act" onClick={() => go('sim')}>
              Run simulation
            </button>
            <button className="act alt" onClick={() => go('predict')}>
              Open Predict
            </button>
            <button className="act alt" onClick={() => go('log')}>
              Log a leak
            </button>
            <button className="act alt" onClick={() => go('report')}>
              View report
            </button>
          </div>
        </>
      ),
    },
  ]

  const slide = slides[i]

  return (
    <>
      <section className="slide">
        <h1>{slide.title}</h1>
        {slide.body}
      </section>

      <div className="slidenav">
        <button
          className="act alt"
          onClick={() => setI((current) => Math.max(0, current - 1))}
          disabled={i === 0}
        >
          Back
        </button>

        <span>{i + 1} of {slides.length}</span>

        {i < slides.length - 1 ? (
          <button
            className="act"
            onClick={() => setI((current) => current + 1)}
          >
            Next
          </button>
        ) : (
          <button className="act alt" onClick={() => setI(0)}>
            Start over
          </button>
        )}
      </div>
    </>
  )
}

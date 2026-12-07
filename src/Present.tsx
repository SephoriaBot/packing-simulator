
import { useMemo, useState, type ReactNode } from 'react'
import { DEFAULT_CTL, initial, tick, type Controls } from './flow'

type Go = (page: 'log' | 'report' | 'pack' | 'sim' | 'predict') => void

const BASE_KICK = 0.17
const SLAM_MIN = 5
const RECOVERY_MIN = 5
const HOURLY_RATE = 22
const UPGRADE_COST = 8
const UPGRADE_EXPOSURE = 0.95

const STEPS = [
  'Pick',
  'Induct',
  'Sort',
  'Chute',
  'Pack',
  'SLAM',
  'Label / address',
]

const CAUSES: [string, number][] = [
  ['Package not correct', 25],
  ['Overweight or underweight', 25],
  ['Wrong or unreadable label', 20],
  ['Wrong box type used', 15],
  ['Damaged', 15],
]

function run(patch: Partial<Controls>) {
  const c = { ...DEFAULT_CTL, ...patch }
  let f = initial(c.wallsOpen)

  for (let i = 0; i < 240; i++) {
    f = tick(f, c)
  }

  const leaks = f.diverted
  const kicks =
    leaks + Math.max(0, f.packed - leaks) * BASE_KICK

  const recoveryHours = (leaks * RECOVERY_MIN) / 60
  const laborCost = recoveryHours * HOURLY_RATE
  const upgradeCost = leaks * UPGRADE_COST * UPGRADE_EXPOSURE

  return {
    packed: f.packed,
    leaks,
    kicks,
    slamHours: (kicks * SLAM_MIN) / 60,
    leakHours: (leaks * SLAM_MIN) / 60,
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

  const slides: { title: string; body: ReactNode }[] = [
    {
      title: 'Cross-department shipments at AFE',
      body: (
        <>
          <p>
            Shipments originating in another department sometimes end up
            routed through an AFE wall. This creates extra handling,
            automatic SLAM rejections, recovery work, and shipment delays.
          </p>
          <p>
            This debugger models where those routing errors happen,
            what they create downstream, and how preventing them could
            reduce operational costs.
          </p>
          <p>
            <small>
              Simulation numbers are estimates based on adjustable
              assumptions, not confirmed facility measurements.
            </small>
          </p>
        </>
      ),
    },
    {
      title: 'What a cross-department leak is',
      body: (
        <>
          <p>
            A shipment belonging to a department other than AFE gets
            routed to an AFE wall and processed there.
          </p>
          <p>
            The issue is the shipment's <strong>originating department</strong>,
            not whether its package happens to fit or whether its weight
            is correct.
          </p>
          <p>
            When that shipment reaches SLAM, it is automatically rejected
            because it does not belong in the AFE process. It must be
            recovered and repacked through the appropriate process.
          </p>
        </>
      ),
    },
    {
      title: 'Where the routing error is caught',
      body: (
        <>
          <div className="steps">
            {STEPS.map((s, k) => (
              <span key={s}>
                <span className={`step ${k === 5 ? 'hot' : ''}`}>
                  {s}
                </span>
                {k < STEPS.length - 1 ? ' ›' : ''}
              </span>
            ))}
          </div>

          <p>
            The wall and chute are selected upstream. A shipment from
            another department can therefore arrive at an AFE packing
            station.
          </p>

          <p>
            <strong>SLAM is where the cross-department rejection occurs.</strong>
            The shipment is identified as belonging to a different
            department and is routed for recovery and repacking.
          </p>

          <p>
            The normal weight check also occurs at SLAM, at the printer /
            URL machine where the shipping label and address are applied.
            It is not a pre-SLAM weight check at the AFE packing wall.
          </p>
        </>
      ),
    },
    {
      title: 'Why these shipments get routed to AFE',
      body: (
        <>
          <p>
            Other departments process their own work through their
            respective stations and routing paths.
          </p>

          <p>
            When those areas back up, shipments can be diverted to
            available walls. If the routing sends a shipment to AFE,
            it becomes a cross-department leak.
          </p>

          <p>
            <strong>Four-hour simulation:</strong>
          </p>

          <p>
            Normal day: about {n(normal.leaks)} cross-department shipments.
            <br />
            Smart Pack backed up: about {n(backed.leaks)} cross-department
            shipments.
          </p>

          <p>
            <small>
              These are simulated results, not actual shipment counts.
            </small>
          </p>
        </>
      ),
    },
    {
      title: 'What the leaks cost operationally',
      body: (
        <>
          <p>
            Every cross-department shipment processed through AFE is
            rejected at SLAM and requires recovery and repacking.
          </p>

          <Bar
            label="Normal day"
            pct={pct(normal.leakShare)}
            note={`${pct(normal.leakShare)}% of modeled kickouts are cross-department shipments`}
          />

          <Bar
            label="Smart Pack backed up"
            pct={pct(backed.leakShare)}
            note={`${pct(backed.leakShare)}% of modeled kickouts are cross-department shipments`}
          />

          <p>
            Normal day: about {normal.recoveryHours.toFixed(1)} recovery
            hours.
            <br />
            Backed up: about {backed.recoveryHours.toFixed(1)} recovery
            hours.
          </p>

          <p>
            <small>
              Recovery time uses an adjustable estimate of {RECOVERY_MIN}
              minutes per shipment. The general SLAM intervention estimate
              uses {SLAM_MIN} minutes per kickout. These are separate
              estimates and should not be added together as though they
              describe the same task.
            </small>
          </p>
        </>
      ),
    },
    {
      title: 'The financial impact',
      body: (
        <>
          <p>
            Each rejected shipment can create additional labor and
            shipping-upgrade exposure.
          </p>

          <div className="cards">
            <div className="card">
              <small>Normal-day recovery labor</small>
              <strong>{money(normal.laborCost)}</strong>
              <small>Estimated</small>
            </div>

            <div className="card">
              <small>Normal-day upgrade exposure</small>
              <strong>{money(normal.upgradeCost)}</strong>
              <small>Estimated</small>
            </div>

            <div className="card">
              <small>Normal-day combined impact</small>
              <strong>{money(normal.totalImpact)}</strong>
              <small>Estimated</small>
            </div>

            <div className="card">
              <small>Backed-up combined impact</small>
              <strong>{money(backed.totalImpact)}</strong>
              <small>Estimated</small>
            </div>
          </div>

          <p>
            <small>
              Example assumptions: {RECOVERY_MIN} minutes of recovery
              per shipment, ${HOURLY_RATE}/hour labor, ${UPGRADE_COST}
              average shipping upgrade, and {pct(UPGRADE_EXPOSURE)}%
              expected upgrade-cost exposure. Actual costs can differ.
            </small>
          </p>
        </>
      ),
    },
    {
      title: 'Shipment delays and CPT risk',
      body: (
        <>
          <p>
            A cross-department rejection interrupts the shipment's normal
            path. It has to be identified, recovered, and repacked before
            it can continue.
          </p>

          <p>
            That creates additional handling time and can put the shipment
            at risk of missing its CPT.
          </p>

          <p>
            The debugger tracks these as <strong>shipments at risk</strong>.
            That is not the same as confirming that a shipment actually
            missed its CPT.
          </p>
        </>
      ),
    },
    {
      title: 'Other SLAM kickout causes',
      body: (
        <>
          <p>
            Cross-department routing is one issue. Other shipments can
            also be rejected for ordinary package or label problems.
          </p>

          {CAUSES.map(([name, share]) => (
            <Bar
              key={name}
              label={name}
              pct={share * 2}
              note={`${share}%`}
            />
          ))}

          <p>
            <small>
              These percentages are illustrative assumptions, not measured
              facility data. They can be replaced when actual rejection
              data is available.
            </small>
          </p>
        </>
      ),
    },
    {
      title: 'What could prevent the leaks',
      body: (
        <>
          <p>
            <strong>Upstream routing:</strong> prevent shipments from
            being assigned to walls belonging to the wrong department.
          </p>

          <p>
            <strong>Capacity planning:</strong> add capacity or hold work
            in the originating department rather than diverting it to AFE.
          </p>

          <p>
            <strong>Early warning:</strong> use the Predict page to see
            how staffing, station capacity, and incoming volume affect
            backups and diversions.
          </p>

          <p>
            <strong>Recovery tracking:</strong> record where shipments
            originated and what extra handling they required.
          </p>
        </>
      ),
    },
    {
      title: 'Track the evidence',
      body: (
        <>
          <p>
            The leak logger records manually observed incidents.
            The report summarizes the recorded department, time loss,
            and outcomes.
          </p>

          <p>
            The simulation separately models automatic cross-department
            rejections and their estimated operational and financial
            impact.
          </p>

          <p>
            <button className="act" onClick={() => go('log')}>
              Log a leak
            </button>
            <button className="act alt" onClick={() => go('report')}>
              See the report
            </button>
          </p>
        </>
      ),
    },
    {
      title: 'Explore the debugger',
      body: (
        <>
          <p>
            <button className="act choice" onClick={() => go('pack')}>
              Open the pack screen
            </button>

            <button className="act choice alt" onClick={() => go('sim')}>
              Run the simulation
            </button>

            <button className="act choice alt" onClick={() => go('predict')}>
              Forecast a backup
            </button>
          </p>
        </>
      ),
    },
  ]

  const s = slides[i]

  return (
    <>
      <section className="slide">
        <h1>{s.title}</h1>
        {s.body}
      </section>

      <div className="slidenav">
        <button
          className="act alt"
          onClick={() => setI(i - 1)}
          disabled={i === 0}
        >
          Back
        </button>

        <span>{i + 1} of {slides.length}</span>

        {i < slides.length - 1 ? (
          <button className="act" onClick={() => setI(i + 1)}>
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

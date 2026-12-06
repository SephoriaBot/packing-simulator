import { useMemo, useState, type ReactNode } from 'react'
import { DEFAULT_CTL, initial, tick, type Controls } from './flow'

type Go = (page: 'log' | 'report' | 'pack' | 'sim' | 'predict') => void

const BASE_KICK = 0.17 // kickouts that are not leaks, as a share of packages (a guess)
const SLAM_MIN = 5 // minutes SLAM spends on one kicked-out package (a guess)
const STEPS = ['Pick', 'Induct', 'Sort', 'Chute', 'Pack', 'Weight check', 'SLAM']
// Other kickout causes. The split is a guess, so the slide says so.
const CAUSES: [string, number][] = [
  ['Package not correct', 25],
  ['Overweight or underweight', 25],
  ['Wrong or unreadable label', 20],
  ['Wrong box type used', 15],
  ['Damaged', 15],
]

// Runs four simulated hours and totals what the leaks cost.
function run(patch: Partial<Controls>) {
  const c = { ...DEFAULT_CTL, ...patch }
  let f = initial(c.wallsOpen)
  for (let i = 0; i < 240; i++) f = tick(f, c)
  const leaks = f.diverted
  const kicks = leaks + Math.max(0, f.packed - leaks) * BASE_KICK
  return { packed: f.packed, leaks, kicks, slamHours: (kicks * SLAM_MIN) / 60, leakHours: (leaks * SLAM_MIN) / 60, leakShare: kicks ? leaks / kicks : 0 }
}

const Bar = ({ label, pct, note }: { label: string; pct: number; note?: string }) => (
  <div className="barrow">
    <div>{label}{note ? <small> {note}</small> : null}</div>
    <div className="meter"><div style={{ width: `${Math.max(2, pct)}%` }} /></div>
  </div>
)

export function Present({ go }: { go: Go }) {
  const [i, setI] = useState(0)
  const normal = useMemo(() => run({}), [])
  const backed = useMemo(() => run({ spArrivals: 4.6, spStations: 8 }), [])
  const n = (x: number) => Math.round(x).toLocaleString()
  const pct = (x: number) => Math.round(x * 100)

  const slides: { title: string; body: ReactNode }[] = [
    {
      title: 'Leaks at AFE',
      body: (
        <>
          <p>Orders from other departments landing at our walls: what they cost, why they happen, and how we can stop them.</p>
          <p><small>Numbers here come from a simulation built on rough floor estimates. They show how the pieces connect, not exact counts.</small></p>
        </>
      ),
    },
    {
      title: 'What a leak is',
      body: (
        <>
          <p>A Smart Pack or Pack Singles order shows up at an AFE wall.</p>
          <p>It carries a package AFE does not use, so it is kicked out at the weight check every time.</p>
          <p>Then it goes to SLAM to be fixed and repacked.</p>
        </>
      ),
    },
    {
      title: 'How an order travels',
      body: (
        <>
          <div className="steps">
            {STEPS.map((s, k) => (
              <span key={s}>
                <span className={`step ${k === 0 || k === 5 ? 'hot' : ''}`}>{s}</span>
                {k < STEPS.length - 1 ? ' ›' : ''}
              </span>
            ))}
          </div>
          <p>The wall and chute are chosen at <strong>Pick</strong>. That is where a leak starts.</p>
          <p>The <strong>weight check</strong> is where it is caught, and where it is sent to SLAM.</p>
        </>
      ),
    },
    {
      title: 'Why leaks happen',
      body: (
        <>
          <p>Smart Pack and Pack Singles work from totes at their stations.</p>
          <p>When those stations back up, orders get diverted to departments with walls, and some land at AFE.</p>
          <p><strong>Simulated four hours:</strong></p>
          <p>Normal day: about {n(normal.leaks)} leaks.<br />Smart Pack backed up: about {n(backed.leaks)} leaks.</p>
        </>
      ),
    },
    {
      title: 'What leaks cost',
      body: (
        <>
          <p>Every leak is kicked out, and SLAM repacks it.</p>
          <Bar label="Normal day" pct={pct(normal.leakShare)} note={`${pct(normal.leakShare)}% of kickouts are leaks, about ${normal.leakHours.toFixed(0)} SLAM hours`} />
          <Bar label="Smart Pack backed up" pct={pct(backed.leakShare)} note={`${pct(backed.leakShare)}% of kickouts are leaks, about ${backed.leakHours.toFixed(0)} SLAM hours`} />
          <p><small>Per four hours, at {SLAM_MIN} minutes of SLAM work per package (a guess).</small></p>
        </>
      ),
    },
    {
      title: 'The bigger lever',
      body: (
        <>
          <p>Most kickouts are not leaks. These are things packers can influence:</p>
          {CAUSES.map(([name, share]) => <Bar key={name} label={name} pct={share * 2} note={`${share}%`} />)}
          <p><small>The split is my guess. Real numbers would replace it.</small></p>
        </>
      ),
    },
    {
      title: 'What could help',
      body: (
        <>
          <p><strong>Upstream:</strong> add Smart Pack capacity early, or hold orders, instead of diverting them to AFE.</p>
          <p><strong>Early warning:</strong> the Predict page shows how soon a backup starts sending leaks.</p>
          <p><strong>At the station:</strong> check package, weight, label and damage before sealing.</p>
        </>
      ),
    },
    {
      title: 'Our evidence',
      body: (
        <>
          <p>Each leak gets logged in three taps. The report totals them: how many, how much time lost, and how much SLAM rework.</p>
          <p>
            <button className="act" onClick={() => go('log')}>Log a leak</button>
            <button className="act alt" onClick={() => go('report')}>See the report</button>
          </p>
        </>
      ),
    },
    {
      title: 'Try it yourself',
      body: (
        <>
          <p>
            <button className="act choice" onClick={() => go('pack')}>Practice at the pack screen</button>
            <button className="act choice alt" onClick={() => go('sim')}>Run a pretend day</button>
            <button className="act choice alt" onClick={() => go('predict')}>Forecast a lock</button>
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
        <button className="act alt" onClick={() => setI(i - 1)} disabled={i === 0}>Back</button>
        <span>{i + 1} of {slides.length}</span>
        {i < slides.length - 1
          ? <button className="act" onClick={() => setI(i + 1)}>Next</button>
          : <button className="act alt" onClick={() => setI(0)}>Start over</button>}
      </div>
    </>
  )
}

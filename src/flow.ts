// Flow model: how AFE chutes fill and empty over time. One tick = one minute.
// Pace, stations, sorter speed and tote volume come from rough floor estimates. Pick rate,
// sorter headcount and the number of tote stations are still guesses.
// Smart Pack and Pack Singles share one tote queue here, and leaks are split evenly between them.
import { AFE_CHUTES, TOTE_SLOTS, WALLS } from './sim'

export type Flow = {
  t: number
  free: number // empty chutes
  incomplete: number // orders in chutes still waiting for items (sort side)
  ready: number // complete orders waiting to be packed (pack side)
  tote: number // Smart Pack totes waiting at stations
  leaks: number // Smart Pack orders recently diverted onto AFE chutes
  packed: number
  diverted: number // Smart Pack orders sent to AFE chutes in total
  held: number // orders pick wanted to send but could not (MINs 99 or no free chute), in total
}
export type Controls = {
  itemsPerOrder: number // orders are usually several items; sorters and inductors handle one item at a time
  packers: number
  spStations: number
  spArrivals: number
  packerRate: number // items one packer packs per hour (150 is about the AFE average)
  sorters: number // sorters working AFE (two per wall at most)
  sorterRate: number // items one sorter sorts per hour (400 is good, most are lower)
  inductors: number // inductors working AFE
  inductorRate: number // items one inductor scans per hour (800 to 1000)
  floorDown: boolean
  min99: boolean
}
export type Status = { level: 'ok' | 'warn' | 'lock'; text: string }

export const MAX_PACKERS = 112 // AFE stations: 14 walls x 8
export const PPW_LIMIT = 60 // packable per wall that AFE rarely goes above at peak
const READY_LIMIT = PPW_LIMIT * WALLS
const PICK_RATE = 55 // new orders pick sends to AFE per minute (guess)
export const MAX_SORTERS = 28 // two per wall
const SP_RATE = 0.15 // totes one Smart Pack station finishes per minute (about 100 an hour across 12)
const LEAK_STAY = 0.8 // share of diverted orders still sitting on AFE chutes a minute later

export const initial = (): Flow => ({ t: 0, free: AFE_CHUTES - 700, incomplete: 300, ready: 400, tote: 0, leaks: 0, packed: 0, diverted: 0, held: 0 })
export const smartPackCapacity = (c: Controls) => c.spStations * TOTE_SLOTS

export function tick(f: Flow, c: Controls): Flow {
  const packed = Math.min(f.ready, Math.round((c.packers * c.packerRate) / 60 / c.itemsPerOrder))
  const freeNow = f.free + packed
  // Full pack walls slow the rebinners (sorters) down. A floor going down stops them.
  const pressure = f.ready > READY_LIMIT ? 0.5 : 1
  // Inductors and sorters feed the chutes. Whichever is slower caps how many orders finish each minute.
  const sortCapacity = Math.min((c.sorters * c.sorterRate) / 60 / c.itemsPerOrder, (c.inductors * c.inductorRate) / 60 / c.itemsPerOrder)
  const done = c.floorDown ? 0 : Math.min(f.incomplete, sortCapacity * pressure)
  // MINs 99: pick only sends closers, so no new orders take chutes.
  const release = c.min99 ? 0 : Math.min(PICK_RATE, freeNow)

  // Smart Pack: totes queue at stations. Past capacity, orders get diverted to AFE chutes.
  let tote = Math.max(0, f.tote + c.spArrivals - c.spStations * SP_RATE)
  const overflow = Math.max(0, tote - smartPackCapacity(c))
  const diverted = c.min99 ? 0 : Math.min(overflow, freeNow - release)
  tote -= diverted

  return {
    t: f.t + 1,
    free: freeNow - release - diverted,
    incomplete: f.incomplete - done + release + diverted,
    ready: f.ready - packed + done,
    tote,
    leaks: f.leaks * LEAK_STAY + diverted,
    packed: f.packed + packed,
    diverted: f.diverted + diverted,
    held: f.held + (PICK_RATE - release),
  }
}

export function status(f: Flow, c: Controls): Status {
  if (f.free < AFE_CHUTES * 0.02) {
    if (c.floorDown)
      return { level: 'lock', text: 'Sort lock. A floor is down, so nothing can finish and every chute fills with incompletes.' }
    return f.ready >= f.incomplete || f.ready > READY_LIMIT * 0.9
      ? { level: 'lock', text: 'Pack-side lock. Walls are full of orders waiting to be packed, so new orders have nowhere to go.' }
      : { level: 'lock', text: 'Sort lock. Chutes are full of incompletes waiting for their last items.' }
  }
  if (f.free < AFE_CHUTES * 0.1)
    return { level: 'warn', text: 'Chutes are nearly full. A lock is close.' }
  if (f.ready > READY_LIMIT)
    return { level: 'warn', text: `Packable per wall is above ${PPW_LIMIT}. Packers are falling behind.` }
  return { level: 'ok', text: c.min99 ? 'MINs 99 is on. Pick is only sending closers.' : 'Flowing. Chutes are being filled and emptied.' }
}

export type Plan = { at: number; patch: Partial<Controls> } // apply `patch` to the controls at minute `at`
export type Forecast = {
  warnIn: number | null
  lockIn: number | null
  lockText: string
  leaksIn: number | null
  diverted: number // Smart Pack orders sent to AFE chutes over the forecast
  held: number // orders pick had to hold back over the forecast
}

// Runs the model forward from `start` for the whole horizon and reports when things go wrong.
export function forecast(start: Flow, controls: Controls, plan?: Plan, horizon = 240): Forecast {
  let f = start
  let c = controls
  const out: Forecast = { warnIn: null, lockIn: null, lockText: '', leaksIn: null, diverted: 0, held: 0 }
  for (let m = 0; m < horizon; m++) {
    if (plan && m === plan.at) c = { ...c, ...plan.patch }
    f = tick(f, c)
    const s = status(f, c)
    if (out.warnIn === null && s.level !== 'ok') out.warnIn = m + 1
    if (out.leaksIn === null && f.diverted - start.diverted > 0.5) out.leaksIn = m + 1
    if (out.lockIn === null && s.level === 'lock') { out.lockIn = m + 1; out.lockText = s.text }
  }
  out.diverted = Math.round(f.diverted - start.diverted)
  out.held = Math.round(f.held - start.held)
  return out
}

// How many orders per minute each step can handle, given its items-per-hour speed.
export const speeds = (c: Controls) => ({
  pick: PICK_RATE,
  inductors: (c.inductors * c.inductorRate) / 60 / c.itemsPerOrder,
  sorters: (c.sorters * c.sorterRate) / 60 / c.itemsPerOrder,
  packers: (c.packers * c.packerRate) / 60 / c.itemsPerOrder,
})

// Flow model: how AFE chutes fill and empty over time. One tick = one minute.
// Orders are several items. Inductors and sorters handle one item at a time, so their speeds are
// in items per hour and are converted to orders using "items per order".
// Pace, sorter and inductor speed, and tote volume come from rough floor estimates. Pick rate,
// headcounts, walls open and tote stations are guesses.
// Smart Pack and Pack Singles share one tote queue here, and leaks are split evenly between them.
import { TOTE_SLOTS, PACKERS, CHUTES } from './sim'

export type Flow = {
  t: number
  free: number // empty chutes on open AFE walls
  incomplete: number // orders in chutes still waiting for items (sort side)
  ready: number // complete orders waiting to be packed (pack side)
  tote: number // tote orders (Smart Pack and Pack Singles) waiting at stations
  leaks: number // tote orders recently diverted onto AFE chutes
  packed: number
  diverted: number // tote orders that landed on AFE chutes, in total
  elsewhere: number // tote orders that landed on other departments' walls, in total
  held: number // orders pick wanted to send but could not (MINs 99 or no free chute), in total
}
export type Controls = {
  itemsPerOrder: number
  wallsOpen: number // AFE walls open (of 14)
  otherWalls: number // Pack Batch and Problem Solve walls open, which share the diverted orders
  pickRate: number // orders pick sends to AFE per minute
  packers: number
  packerRate: number // items one packer packs per hour
  sorters: number // two per open wall at most
  sorterRate: number // items one sorter sorts per hour (400 is good, most are lower)
  inductors: number
  inductorRate: number // items one inductor scans per hour (800 to 1000)
  spStations: number
  spArrivals: number
  floorDown: boolean
  min99: boolean
}
export type Status = { level: 'ok' | 'warn' | 'lock'; text: string }

export const MAX_PACKERS = 112 // 14 walls x 8
export const MAX_SORTERS = 28 // two per wall
export const PPW_LIMIT = 60 // packable per wall that AFE rarely goes above at peak
const SORTERS_PER_WALL = 2
const SP_RATE = 0.15 // tote orders one station finishes per minute (about 100 an hour across 12)
const LEAK_STAY = 0.8 // share of diverted orders still sitting on AFE chutes a minute later

export const chutesOpen = (c: { wallsOpen: number }) => c.wallsOpen * PACKERS * CHUTES
export const smartPackCapacity = (c: Controls) => c.spStations * TOTE_SLOTS

export const initial = (wallsOpen = 8): Flow => {
  const cap = wallsOpen * PACKERS * CHUTES
  const incomplete = Math.round(cap * 0.15)
  const ready = Math.round(cap * 0.2)
  return { t: 0, free: cap - incomplete - ready, incomplete, ready, tote: 0, leaks: 0, packed: 0, diverted: 0, elsewhere: 0, held: 0 }
}

export function tick(f: Flow, c: Controls): Flow {
  const cap = chutesOpen(c)
  const packers = Math.min(c.packers, c.wallsOpen * PACKERS)
  const sorters = Math.min(c.sorters, c.wallsOpen * SORTERS_PER_WALL)
  const packed = Math.min(f.ready, Math.round((packers * c.packerRate) / 60 / c.itemsPerOrder))
  const freeNow = Math.max(0, cap - f.incomplete - f.ready) + packed
  // Full pack walls slow the rebinners (sorters) down. A floor going down stops them.
  const pressure = f.ready > PPW_LIMIT * c.wallsOpen ? 0.5 : 1
  // Inductors and sorters feed the chutes. Whichever is slower caps how many orders finish each minute.
  const sortCapacity = Math.min(
    (sorters * c.sorterRate) / 60 / c.itemsPerOrder,
    (c.inductors * c.inductorRate) / 60 / c.itemsPerOrder,
  )
  const done = c.floorDown ? 0 : Math.min(f.incomplete, sortCapacity * pressure)
  // MINs 99: pick only sends closers, so no new orders take chutes.
  const release = c.min99 ? 0 : Math.min(c.pickRate, freeNow)

  // Tote orders queue at stations. Past capacity they are diverted to wall departments, so only
  // the share that matches AFE's open walls lands on AFE chutes.
  let tote = Math.max(0, f.tote + c.spArrivals - c.spStations * SP_RATE)
  const overflow = Math.max(0, tote - smartPackCapacity(c))
  const share = c.wallsOpen / Math.max(1, c.wallsOpen + c.otherWalls)
  const toAFE = c.min99 ? 0 : Math.min(overflow * share, freeNow - release)
  const toOthers = c.min99 ? 0 : overflow * (1 - share)
  tote -= toAFE + toOthers

  const incomplete = f.incomplete - done + release + toAFE
  const ready = f.ready - packed + done
  return {
    t: f.t + 1,
    free: Math.max(0, cap - incomplete - ready),
    incomplete,
    ready,
    tote,
    leaks: f.leaks * LEAK_STAY + toAFE,
    packed: f.packed + packed,
    diverted: f.diverted + toAFE,
    elsewhere: f.elsewhere + toOthers,
    held: f.held + (c.pickRate - release),
  }
}

export function status(f: Flow, c: Controls): Status {
  const cap = chutesOpen(c)
  const readyLimit = PPW_LIMIT * c.wallsOpen
  if (f.free < cap * 0.02) {
    if (c.floorDown)
      return { level: 'lock', text: 'Sort lock. A floor is down, so nothing can finish and every chute fills with incompletes.' }
    return f.ready >= f.incomplete || f.ready > readyLimit * 0.9
      ? { level: 'lock', text: 'Pack-side lock. Walls are full of orders waiting to be packed, so new orders have nowhere to go.' }
      : { level: 'lock', text: 'Sort lock. Chutes are full of incompletes waiting for their last items.' }
  }
  if (f.free < cap * 0.1)
    return { level: 'warn', text: 'Chutes are nearly full. A lock is close.' }
  if (f.ready > readyLimit)
    return { level: 'warn', text: `Packable per wall is above ${PPW_LIMIT}. Packers are falling behind.` }
  return { level: 'ok', text: c.min99 ? 'MINs 99 is on. Pick is only sending closers.' : 'Flowing. Chutes are being filled and emptied.' }
}

export type Plan = { at: number; patch: Partial<Controls> } // apply `patch` to the controls at minute `at`
export type Forecast = {
  warnIn: number | null
  lockIn: number | null
  lockText: string
  leaksIn: number | null
  diverted: number // tote orders sent to AFE chutes over the forecast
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
  pick: c.pickRate,
  inductors: (c.inductors * c.inductorRate) / 60 / c.itemsPerOrder,
  sorters: (Math.min(c.sorters, c.wallsOpen * SORTERS_PER_WALL) * c.sorterRate) / 60 / c.itemsPerOrder,
  packers: (Math.min(c.packers, c.wallsOpen * PACKERS) * c.packerRate) / 60 / c.itemsPerOrder,
})

export const DEFAULT_CTL: Controls = {
  itemsPerOrder: 2.5, wallsOpen: 8, otherWalls: 8, pickRate: 26, packers: 40, packerRate: 100,
  spStations: 12, spArrivals: 2.8, sorters: 16, sorterRate: 300, inductors: 6, inductorRate: 900,
  floorDown: false, min99: false,
}

// Flow model: how AFE chutes fill and empty over time. One tick = one minute.
// Pace, stations and Smart Pack volume come from rough floor estimates. Pick rate, sort speed
// and Smart Pack stations are still guesses.
import { AFE_CHUTES, TOTE_SLOTS, WALLS } from './sim'

export type Flow = {
  t: number
  free: number // empty chutes
  incomplete: number // orders in chutes still waiting for items (sort side)
  ready: number // complete orders waiting to be packed (pack side)
  tote: number // Smart Pack totes waiting at stations
  leaks: number // Smart Pack orders recently diverted onto AFE chutes
  packed: number
}
export type Controls = {
  packers: number
  spStations: number
  spArrivals: number
  floorDown: boolean
  min99: boolean
}
export type Status = { level: 'ok' | 'warn' | 'lock'; text: string }

export const MAX_PACKERS = 112 // AFE stations: 14 walls x 8
export const PPW_LIMIT = 60 // packable per wall that AFE rarely goes above at peak
const READY_LIMIT = PPW_LIMIT * WALLS
const PICK_RATE = 95 // new orders pick sends to AFE per minute (guess)
const PACK_RATE = 1.0 // orders one packer finishes per minute (about 150 items an hour)
const SORT_RATE = 0.3 // share of incomplete orders that finish each minute (short waits)
const SP_RATE = 0.15 // totes one Smart Pack station finishes per minute (about 100 an hour across 12)
const LEAK_STAY = 0.8 // share of diverted orders still sitting on AFE chutes a minute later

export const initial = (): Flow => ({ t: 0, free: AFE_CHUTES - 700, incomplete: 300, ready: 400, tote: 0, leaks: 0, packed: 0 })
export const smartPackCapacity = (c: Controls) => c.spStations * TOTE_SLOTS

export function tick(f: Flow, c: Controls): Flow {
  const packed = Math.min(f.ready, Math.round(c.packers * PACK_RATE))
  const freeNow = f.free + packed
  // Full pack walls slow the rebinners (sorters) down. A floor going down stops them.
  const pressure = f.ready > READY_LIMIT ? 0.5 : 1
  const done = Math.round(f.incomplete * (c.floorDown ? 0 : SORT_RATE * pressure))
  // MINs 99: pick only sends closers, so no new orders take chutes.
  const release = c.min99 ? 0 : Math.min(PICK_RATE, freeNow)

  // Smart Pack: totes queue at stations. Past capacity, orders get diverted to AFE chutes.
  let tote = Math.max(0, f.tote + c.spArrivals - c.spStations * SP_RATE)
  const overflow = Math.max(0, tote - smartPackCapacity(c))
  const diverted = Math.min(overflow, freeNow - release)
  tote -= diverted

  return {
    t: f.t + 1,
    free: freeNow - release - diverted,
    incomplete: f.incomplete - done + release + diverted,
    ready: f.ready - packed + done,
    tote,
    leaks: f.leaks * LEAK_STAY + diverted,
    packed: f.packed + packed,
  }
}

export function status(f: Flow, c: Controls): Status {
  if (f.free < AFE_CHUTES * 0.02) {
    if (c.floorDown)
      return { level: 'lock', text: 'Sort lock. A floor is down, so nothing can finish and every chute fills with incompletes.' }
    return f.ready >= f.incomplete
      ? { level: 'lock', text: 'Pack-side lock. Walls are full of orders waiting to be packed, so new orders have nowhere to go.' }
      : { level: 'lock', text: 'Sort lock. Chutes are full of incompletes waiting for their last items.' }
  }
  if (f.free < AFE_CHUTES * 0.1)
    return { level: 'warn', text: 'Chutes are nearly full. A lock is close.' }
  if (f.ready > READY_LIMIT)
    return { level: 'warn', text: `Packable per wall is above ${PPW_LIMIT}. Packers are falling behind.` }
  return { level: 'ok', text: c.min99 ? 'MINs 99 is on. Pick is only sending closers.' : 'Flowing. Chutes are being filled and emptied.' }
}

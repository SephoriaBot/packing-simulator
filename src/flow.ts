
import {
  TOTE_SLOTS,
  PACKERS,
  CHUTES,
  NON_AFE_DEPTS,
} from './sim'

export type Flow = {
  t: number
  free: number
  incomplete: number
  ready: number
  tote: number
  leaks: number
  packed: number
  diverted: number
  elsewhere: number
  held: number
  divertedByDept: Record<string, number>
  elsewhereByDept: Record<string, number>
}

export type Controls = {
  itemsPerOrder: number
  wallsOpen: number
  otherWalls: number
  shipmentsPerHour: number
  packers: number
  packerRate: number
  sorters: number
  sorterRate: number
  inductors: number
  inductorRate: number
  spStations: number
  spArrivals: number
  floorDown: boolean
  min99: boolean
}

export type Status = {
  level: 'ok' | 'warn' | 'lock'
  text: string
}

export const MAX_PACKERS = 112
export const MAX_SORTERS = 28
export const PPW_LIMIT = 60

const SORTERS_PER_WALL = 2
const SP_RATE = 0.15
const LEAK_STAY = 0.8

export const chutesOpen = (c: { wallsOpen: number }) =>
  c.wallsOpen * PACKERS * CHUTES

export const smartPackCapacity = (c: Controls) =>
  c.spStations * TOTE_SLOTS

const emptyDepartmentCounts = () =>
  Object.fromEntries(
    NON_AFE_DEPTS.map((dept) => [dept, 0]),
  ) as Record<string, number>

const distribute = (
  amount: number,
  current: Record<string, number>,
) => {
  const result = { ...current }
  const share = amount / NON_AFE_DEPTS.length

  for (const dept of NON_AFE_DEPTS) {
    result[dept] = (result[dept] ?? 0) + share
  }

  return result
}

export const initial = (wallsOpen = 8): Flow => {
  const cap = wallsOpen * PACKERS * CHUTES
  const incomplete = Math.round(cap * 0.15)
  const ready = Math.round(cap * 0.2)

  return {
    t: 0,
    free: cap - incomplete - ready,
    incomplete,
    ready,
    tote: 0,
    leaks: 0,
    packed: 0,
    diverted: 0,
    elsewhere: 0,
    held: 0,
    divertedByDept: emptyDepartmentCounts(),
    elsewhereByDept: emptyDepartmentCounts(),
  }
}

export function tick(f: Flow, c: Controls): Flow {
  const cap = chutesOpen(c)

  const packers = Math.min(
    c.packers,
    c.wallsOpen * PACKERS,
  )

  const sorters = Math.min(
    c.sorters,
    c.wallsOpen * SORTERS_PER_WALL,
  )

  const packed = Math.min(
    f.ready,
    Math.round(
      (packers * c.packerRate) /
      60 /
      c.itemsPerOrder,
    ),
  )

  const freeNow =
    Math.max(0, cap - f.incomplete - f.ready) + packed

  const pressure =
    f.ready > PPW_LIMIT * c.wallsOpen ? 0.5 : 1

  const sortCapacity = Math.min(
    (sorters * c.sorterRate) /
      60 /
      c.itemsPerOrder,
    (c.inductors * c.inductorRate) /
      60 /
      c.itemsPerOrder,
  )

  const done = c.floorDown
    ? 0
    : Math.min(f.incomplete, sortCapacity * pressure)

  const pickPerMinute = c.shipmentsPerHour / 60

  const release = c.min99
    ? 0
    : Math.min(pickPerMinute, freeNow)

  let tote = Math.max(
    0,
    f.tote + c.spArrivals - c.spStations * SP_RATE,
  )

  const overflow = Math.max(
    0,
    tote - smartPackCapacity(c),
  )

  const share =
    c.wallsOpen /
    Math.max(1, c.wallsOpen + c.otherWalls)

  const toAFE = c.min99
    ? 0
    : Math.min(
        overflow * share,
        Math.max(0, freeNow - release),
      )

  const toOthers = c.min99
    ? 0
    : overflow * (1 - share)

  tote = Math.max(0, tote - toAFE - toOthers)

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
    held: f.held + Math.max(0, pickPerMinute - release),
    divertedByDept: distribute(toAFE, f.divertedByDept),
    elsewhereByDept: distribute(toOthers, f.elsewhereByDept),
  }
}

export function status(f: Flow, c: Controls): Status {
  const cap = chutesOpen(c)
  const readyLimit = PPW_LIMIT * c.wallsOpen

  if (f.free < cap * 0.02) {
    if (c.floorDown) {
      return {
        level: 'lock',
        text: 'Sort lock. A floor is down, so nothing can finish and every chute fills with incompletes.',
      }
    }

    return f.ready >= f.incomplete || f.ready > readyLimit * 0.9
      ? {
          level: 'lock',
          text: 'Pack-side lock. Walls are full of orders waiting to be packed, so new orders have nowhere to go.',
        }
      : {
          level: 'lock',
          text: 'Sort lock. Chutes are full of incompletes waiting for their last items.',
        }
  }

  if (f.free < cap * 0.1) {
    return {
      level: 'warn',
      text: 'Chutes are nearly full. A lock is close.',
    }
  }

  if (f.ready > readyLimit) {
    return {
      level: 'warn',
      text: `Packable per wall is above ${PPW_LIMIT}. Packers are falling behind.`,
    }
  }

  return {
    level: 'ok',
    text: c.min99
      ? 'MINs 99 is on. Pick is only sending closers.'
      : 'Flowing. Chutes are being filled and emptied.',
  }
}

export type Plan = {
  at: number
  patch: Partial<Controls>
}

export type Forecast = {
  warnIn: number | null
  lockIn: number | null
  lockText: string
  leaksIn: number | null
  diverted: number
  held: number
}

export function forecast(
  start: Flow,
  controls: Controls,
  plan?: Plan,
  horizon = 240,
): Forecast {
  let f = start
  let c = controls

  const out: Forecast = {
    warnIn: null,
    lockIn: null,
    lockText: '',
    leaksIn: null,
    diverted: 0,
    held: 0,
  }

  for (let m = 0; m < horizon; m++) {
    if (plan && m === plan.at) {
      c = { ...c, ...plan.patch }
    }

    f = tick(f, c)

    const s = status(f, c)

    if (out.warnIn === null && s.level !== 'ok') {
      out.warnIn = m + 1
    }

    if (
      out.leaksIn === null &&
      f.diverted - start.diverted > 0.5
    ) {
      out.leaksIn = m + 1
    }

    if (out.lockIn === null && s.level === 'lock') {
      out.lockIn = m + 1
      out.lockText = s.text
    }
  }

  out.diverted = Math.round(f.diverted - start.diverted)
  out.held = Math.round(f.held - start.held)

  return out
}

export const speeds = (c: Controls) => ({
  pick: c.shipmentsPerHour / 60,
  inductors:
    (c.inductors * c.inductorRate) /
    60 /
    c.itemsPerOrder,
  sorters:
    (Math.min(
      c.sorters,
      c.wallsOpen * SORTERS_PER_WALL,
    ) *
      c.sorterRate) /
    60 /
    c.itemsPerOrder,
  packers:
    (Math.min(
      c.packers,
      c.wallsOpen * PACKERS,
    ) *
      c.packerRate) /
    60 /
    c.itemsPerOrder,
})

export const DEFAULT_CTL: Controls = {
  itemsPerOrder: 2.5,
  wallsOpen: 8,
  otherWalls: 8,
  shipmentsPerHour: 1560,
  packers: 40,
  packerRate: 100,
  spStations: 12,
  spArrivals: 2.8,
  sorters: 16,
  sorterRate: 300,
  inductors: 6,
  inductorRate: 900,
  floorDown: false,
  min99: false,
}

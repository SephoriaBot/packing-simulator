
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
  departmentQueues?: Record<string, number>

  // Individual packer performance for the current minute.
  packerRates?: number[]
  packerOutput?: number[]

  // MINs 99 operational tracking.
  min99Minutes?: number
  min99Cleared?: number
  min99Deferred?: number
}

export type Controls = {
  itemsPerOrder: number
  wallsOpen: number
  otherWalls: number
  shipmentsPerHour: number
  packers: number
  packerRate: number
  packerVariation?: number
  sorters: number
  sorterRate: number
  inductors: number
  inductorRate: number
  spStations: number
  spArrivals: number
  floorDown: boolean
  min99: boolean
  departmentArrivals?: Partial<Record<string, number>>
  departmentCapacities?: Partial<Record<string, number>>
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
const DEFAULT_PACKER_VARIATION = 0.2

const safe = (n: number) =>
  Number.isFinite(n) ? Math.max(0, n) : 0

const emptyDepartmentCounts = () =>
  Object.fromEntries(
    NON_AFE_DEPTS.map((dept) => [dept, 0]),
  ) as Record<string, number>

const getDepartmentArrivals = (c: Controls) => {
  const arrivals = emptyDepartmentCounts()

  for (const dept of NON_AFE_DEPTS) {
    const configured = c.departmentArrivals?.[dept]

    arrivals[dept] =
      dept === 'SMART_PACK' && configured === undefined
        ? safe(c.spArrivals)
        : safe(configured ?? 0)
  }

  return arrivals
}

const getDepartmentQueues = (f: Flow) => ({
  ...emptyDepartmentCounts(),
  ...f.departmentQueues,
  SMART_PACK:
    f.departmentQueues?.SMART_PACK ?? safe(f.tote),
})

export const chutesOpen = (c: { wallsOpen: number }) =>
  safe(c.wallsOpen) * PACKERS * CHUTES

export const smartPackCapacity = (c: Controls) =>
  safe(c.spStations) * TOTE_SLOTS

export const initial = (wallsOpen = 8): Flow => {
  const cap = chutesOpen({ wallsOpen })
  const incomplete = Math.round(cap * 0.15)
  const ready = Math.round(cap * 0.2)

  return {
    t: 0,
    free: Math.max(0, cap - incomplete - ready),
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
    departmentQueues: emptyDepartmentCounts(),
    packerRates: [],
    packerOutput: [],
    min99Minutes: 0,
    min99Cleared: 0,
    min99Deferred: 0,
  }
}

/**
 * Produces a stable individual productivity multiplier.
 *
 * Each packer has a different rate.
 * Their rate stays consistent during an hour and changes
 * at the next hourly boundary.
 *
 * This is deterministic so forecasts remain reproducible.
 */
const packerHourlyFactor = (
  packerIndex: number,
  hour: number,
  variation: number,
) => {
  const seed = Math.sin(
    (packerIndex + 1) * 127.1 +
    (hour + 1) * 311.7,
  ) * 43758.5453

  const random = seed - Math.floor(seed)

  return 1 - variation + random * variation * 2
}

/**
 * Calculates the actual output of each active packer.
 *
 * Output is limited by the number of ready orders.
 * Packer rates are measured in items per hour.
 * Output is converted to orders per minute.
 */
const calculatePackerOutput = (
  f: Flow,
  c: Controls,
  wallsOpen: number,
  itemsPerOrder: number,
) => {
  const activePackers = Math.min(
    Math.floor(safe(c.packers)),
    wallsOpen * PACKERS,
  )

  const baseRate = safe(c.packerRate)
  const variation = Math.min(
    0.5,
    safe(c.packerVariation ?? DEFAULT_PACKER_VARIATION),
  )

  const hour = Math.floor(f.t / 60)

  const rates: number[] = []
  const output: number[] = []

  let remainingReady = safe(f.ready)
  let totalPacked = 0

  for (let index = 0; index < activePackers; index++) {
    const factor = packerHourlyFactor(
      index,
      hour,
      variation,
    )

    const individualRate = baseRate * factor
    const ordersPerMinute =
      individualRate / 60 / itemsPerOrder

    const actualOutput = Math.min(
      remainingReady,
      ordersPerMinute,
    )

    rates.push(individualRate)
    output.push(actualOutput)

    remainingReady -= actualOutput
    totalPacked += actualOutput
  }

  return {
    rates,
    output,
    packed: totalPacked,
  }
}

export function tick(f: Flow, c: Controls): Flow {
  const cap = chutesOpen(c)
  const wallsOpen = safe(c.wallsOpen)

  const sorters = Math.min(
    Math.floor(safe(c.sorters)),
    wallsOpen * SORTERS_PER_WALL,
  )

  const itemsPerOrder = Math.max(
    1,
    safe(c.itemsPerOrder),
  )

  const packerResult = calculatePackerOutput(
    f,
    c,
    wallsOpen,
    itemsPerOrder,
  )

  const packed = packerResult.packed

  const freeNow = Math.max(
    0,
    cap -
      safe(f.incomplete) -
      safe(f.ready) +
      packed,
  )

  // Sorting slows when pack-side inventory becomes congested.
  const pressure =
    safe(f.ready) > PPW_LIMIT * wallsOpen && wallsOpen > 0
      ? 0.5
      : 1

  const sortCapacity = Math.min(
    (sorters * safe(c.sorterRate)) /
      60 /
      itemsPerOrder,
    (safe(c.inductors) * safe(c.inductorRate)) /
      60 /
      itemsPerOrder,
  )

  // MINs 99 does not stop existing work from moving.
  // Existing incomplete orders can still be sorted.
  const done = c.floorDown
    ? 0
    : Math.min(
        safe(f.incomplete),
        sortCapacity * pressure,
      )

  const pickPerMinute =
    safe(c.shipmentsPerHour) / 60

  // During MINs 99, no new AFE orders are released.
  // Existing AFE inventory must clear through normal processing.
  const release = c.min99
    ? 0
    : Math.min(pickPerMinute, freeNow)

  const arrivals = getDepartmentArrivals(c)
  const queues = getDepartmentQueues(f)
  const nextQueues = { ...queues }

  for (const dept of NON_AFE_DEPTS) {
    nextQueues[dept] += arrivals[dept] ?? 0
  }

  const smartPackProcessed = Math.min(
    nextQueues.SMART_PACK ?? 0,
    safe(c.spStations) * SP_RATE,
  )

  nextQueues.SMART_PACK = Math.max(
    0,
    (nextQueues.SMART_PACK ?? 0) - smartPackProcessed,
  )

  const overflowByDept = emptyDepartmentCounts()

  for (const dept of NON_AFE_DEPTS) {
    const configuredCapacity =
      c.departmentCapacities?.[dept]

    const capacity =
      dept === 'SMART_PACK'
        ? smartPackCapacity(c)
        : configuredCapacity === undefined
          ? Infinity
          : safe(configuredCapacity)

    overflowByDept[dept] = Math.max(
      0,
      nextQueues[dept] - capacity,
    )
  }

  const divertedByDept = {
    ...emptyDepartmentCounts(),
    ...f.divertedByDept,
  }

  const elsewhereByDept = {
    ...emptyDepartmentCounts(),
    ...f.elsewhereByDept,
  }

  let toAFE = 0

  // Non-AFE overflow can enter AFE only during normal operation.
  // MINs 99 protects existing AFE work from additional overflow.
  if (!c.min99) {
    for (const dept of NON_AFE_DEPTS) {
      const overflow = overflowByDept[dept]

      if (overflow <= 0) continue

      const afeRoom = Math.max(
        0,
        freeNow - release - toAFE,
      )

      const deptToAFE = Math.min(
        overflow,
        afeRoom,
      )

      toAFE += deptToAFE

      nextQueues[dept] = Math.max(
        0,
        nextQueues[dept] - deptToAFE,
      )

      divertedByDept[dept] += deptToAFE
    }
  }

  const incomplete = Math.max(
    0,
    safe(f.incomplete) - done + release + toAFE,
  )

  const ready = Math.max(
    0,
    safe(f.ready) - packed + done,
  )

  const min99Minutes =
    safe(f.min99Minutes) + (c.min99 ? 1 : 0)

  const min99Cleared =
    safe(f.min99Cleared) + (c.min99 ? packed : 0)

  const min99Deferred =
    safe(f.min99Deferred) +
    (c.min99 ? pickPerMinute : 0)

  return {
    t: f.t + 1,
    free: Math.max(
      0,
      cap - incomplete - ready,
    ),
    incomplete,
    ready,
    tote: nextQueues.SMART_PACK ?? 0,
    leaks: safe(f.leaks) + toAFE,
    packed: safe(f.packed) + packed,
    diverted: safe(f.diverted) + toAFE,
    elsewhere: safe(f.elsewhere),
    held:
      safe(f.held) +
      Math.max(0, pickPerMinute - release),
    divertedByDept,
    elsewhereByDept,
    departmentQueues: nextQueues,

    packerRates: packerResult.rates,
    packerOutput: packerResult.output,

    min99Minutes,
    min99Cleared,
    min99Deferred,
  }
}

export function status(f: Flow, c: Controls): Status {
  const cap = chutesOpen(c)
  const readyLimit = PPW_LIMIT * safe(c.wallsOpen)

  if (f.free < cap * 0.02) {
    if (c.floorDown) {
      return {
        level: 'lock',
        text: 'Sort lock. A floor is down, so incomplete orders cannot finish sorting and chute space cannot recover normally.',
      }
    }

    return f.ready >= f.incomplete ||
      f.ready > readyLimit * 0.9
      ? {
          level: 'lock',
          text: 'Pack-side lock. Too many orders are waiting to be packed. New orders have nowhere to go.',
        }
      : {
          level: 'lock',
          text: 'Sort lock. Chutes are full of incomplete orders waiting for their last items.',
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
      text: `Packable inventory is above ${PPW_LIMIT} orders per wall. Packing is falling behind.`,
    }
  }

  return {
    level: 'ok',
    text: c.min99
      ? 'MINs 99 is active. New AFE releases are held while existing AFE orders continue through sorting and packing.'
      : 'Flowing. New work is released as chute capacity becomes available.',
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

  for (let minute = 0; minute < horizon; minute++) {
    if (plan && minute === plan.at) {
      c = { ...c, ...plan.patch }
    }

    f = tick(f, c)

    const currentStatus = status(f, c)

    if (
      out.warnIn === null &&
      currentStatus.level !== 'ok'
    ) {
      out.warnIn = minute + 1
    }

    if (
      out.leaksIn === null &&
      f.diverted - start.diverted > 0.5
    ) {
      out.leaksIn = minute + 1
    }

    if (
      out.lockIn === null &&
      currentStatus.level === 'lock'
    ) {
      out.lockIn = minute + 1
      out.lockText = currentStatus.text
    }
  }

  out.diverted = Math.round(
    f.diverted - start.diverted,
  )

  out.held = Math.round(
    f.held - start.held,
  )

  return out
}

export const speeds = (c: Controls) => {
  const wallsOpen = safe(c.wallsOpen)
  const itemsPerOrder = Math.max(
    1,
    safe(c.itemsPerOrder),
  )

  const activePackers = Math.min(
    Math.floor(safe(c.packers)),
    wallsOpen * PACKERS,
  )

  const hour = 0
  const variation = Math.min(
    0.5,
    safe(c.packerVariation ?? DEFAULT_PACKER_VARIATION),
  )

  let packerItemsPerHour = 0

  for (let index = 0; index < activePackers; index++) {
    packerItemsPerHour +=
      safe(c.packerRate) *
      packerHourlyFactor(index, hour, variation)
  }

  return {
    pick: safe(c.shipmentsPerHour) / 60,

    inductors:
      (safe(c.inductors) * safe(c.inductorRate)) /
      60 /
      itemsPerOrder,

    sorters:
      (Math.min(
        Math.floor(safe(c.sorters)),
        wallsOpen * SORTERS_PER_WALL,
      ) *
        safe(c.sorterRate)) /
      60 /
      itemsPerOrder,

    packers:
      packerItemsPerHour /
      60 /
      itemsPerOrder,
  }
}

export const DEFAULT_CTL: Controls = {
  itemsPerOrder: 2.5,
  wallsOpen: 8,
  otherWalls: 8,
  shipmentsPerHour: 1560,
  packers: 40,
  packerRate: 100,
  packerVariation: DEFAULT_PACKER_VARIATION,
  spStations: 12,
  spArrivals: 2.8,
  sorters: 16,
  sorterRate: 300,
  inductors: 6,
  inductorRate: 900,
  floorDown: false,
  min99: false,
}

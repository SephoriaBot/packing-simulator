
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

  // Independent queue for each non-AFE department.
  departmentQueues?: Record<string, number>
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

  // Arrival rates are shipments per minute.
  departmentArrivals?: Partial<Record<string, number>>

  // Optional real capacity limits for departments.
  // Smart Pack uses its known station capacity automatically.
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
const LEAK_STAY = 0.8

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
  }
}

export function tick(f: Flow, c: Controls): Flow {
  const cap = chutesOpen(c)
  const wallsOpen = safe(c.wallsOpen)
  const otherWalls = safe(c.otherWalls)

  const packers = Math.min(
    safe(c.packers),
    wallsOpen * PACKERS,
  )

  const sorters = Math.min(
    safe(c.sorters),
    wallsOpen * SORTERS_PER_WALL,
  )

  const itemsPerOrder = Math.max(1, safe(c.itemsPerOrder))
  const packerRate = safe(c.packerRate)
  const sorterRate = safe(c.sorterRate)
  const inductorRate = safe(c.inductorRate)

  const packed = Math.min(
    safe(f.ready),
    (packers * packerRate) / 60 / itemsPerOrder,
  )

  const freeNow = Math.max(
    0,
    cap - safe(f.incomplete) - safe(f.ready) + packed,
  )

  const pressure =
    safe(f.ready) > PPW_LIMIT * wallsOpen && wallsOpen > 0
      ? 0.5
      : 1

  const sortCapacity = Math.min(
    (sorters * sorterRate) / 60 / itemsPerOrder,
    (safe(c.inductors) * inductorRate) / 60 / itemsPerOrder,
  )

  const done = c.floorDown
    ? 0
    : Math.min(
        safe(f.incomplete),
        sortCapacity * pressure,
      )

  const pickPerMinute = safe(c.shipmentsPerHour) / 60

  const release = c.min99
    ? 0
    : Math.min(pickPerMinute, freeNow)

  // Track arrivals and queues independently by department.
  const arrivals = getDepartmentArrivals(c)
  const queues = getDepartmentQueues(f)

  const nextQueues = { ...queues }

  for (const dept of NON_AFE_DEPTS) {
    nextQueues[dept] += arrivals[dept] ?? 0
  }

  // Smart Pack has a known processing rate and station capacity.
  const smartPackProcessed = Math.min(
    nextQueues.SMART_PACK ?? 0,
    safe(c.spStations) * SP_RATE,
  )

  nextQueues.SMART_PACK = Math.max(
    0,
    (nextQueues.SMART_PACK ?? 0) - smartPackProcessed,
  )

  // Determine overflow separately for every department.
  const overflowByDept = emptyDepartmentCounts()

  for (const dept of NON_AFE_DEPTS) {
    const configuredCapacity = c.departmentCapacities?.[dept]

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

  const totalWalls = wallsOpen + otherWalls

  const afeShare =
    totalWalls > 0 ? wallsOpen / totalWalls : 0

  const otherShare =
    totalWalls > 0 ? otherWalls / totalWalls : 0

  const divertedByDept = {
    ...emptyDepartmentCounts(),
    ...f.divertedByDept,
  }

  const elsewhereByDept = {
    ...emptyDepartmentCounts(),
    ...f.elsewhereByDept,
  }

  let toAFE = 0
  let toOthers = 0

  // Each department's overflow is routed and counted independently.
  for (const dept of NON_AFE_DEPTS) {
    const overflow = overflowByDept[dept]

    if (overflow <= 0 || c.min99) continue

    const afeRoom = Math.max(
      0,
      freeNow - release - toAFE,
    )

    const deptToAFE = Math.min(
      overflow * afeShare,
      afeRoom,
    )

    const deptToOthers = overflow * otherShare

    toAFE += deptToAFE
    toOthers += deptToOthers

    nextQueues[dept] = Math.max(
      0,
      nextQueues[dept] - deptToAFE - deptToOthers,
    )

    divertedByDept[dept] += deptToAFE
    elsewhereByDept[dept] += deptToOthers
  }

  const incomplete = Math.max(
    0,
    safe(f.incomplete) - done + release + toAFE,
  )

  const ready = Math.max(
    0,
    safe(f.ready) - packed + done,
  )

  return {
    t: f.t + 1,
    free: Math.max(0, cap - incomplete - ready),
    incomplete,
    ready,
    tote: nextQueues.SMART_PACK ?? 0,
    leaks: safe(f.leaks) * LEAK_STAY + toAFE,
    packed: safe(f.packed) + packed,
    diverted: safe(f.diverted) + toAFE,
    elsewhere: safe(f.elsewhere) + toOthers,
    held: safe(f.held) + Math.max(0, pickPerMinute - release),
    divertedByDept,
    elsewhereByDept,
    departmentQueues: nextQueues,
  }
}

export function status(f: Flow, c: Controls): Status {
  const cap = chutesOpen(c)
  const readyLimit = PPW_LIMIT * safe(c.wallsOpen)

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

  for (let minute = 0; minute < horizon; minute++) {
    if (plan && minute === plan.at) {
      c = { ...c, ...plan.patch }
    }

    f = tick(f, c)

    const currentStatus = status(f, c)

    if (out.warnIn === null && currentStatus.level !== 'ok') {
      out.warnIn = minute + 1
    }

    if (
      out.leaksIn === null &&
      f.diverted - start.diverted > 0.5
    ) {
      out.leaksIn = minute + 1
    }

    if (out.lockIn === null && currentStatus.level === 'lock') {
      out.lockIn = minute + 1
      out.lockText = currentStatus.text
    }
  }

  out.diverted = Math.round(f.diverted - start.diverted)
  out.held = Math.round(f.held - start.held)

  return out
}

export const speeds = (c: Controls) => ({
  pick: safe(c.shipmentsPerHour) / 60,

  inductors:
    (safe(c.inductors) * safe(c.inductorRate)) /
    60 /
    Math.max(1, safe(c.itemsPerOrder)),

  sorters:
    (Math.min(
      safe(c.sorters),
      safe(c.wallsOpen) * SORTERS_PER_WALL,
    ) *
      safe(c.sorterRate)) /
    60 /
    Math.max(1, safe(c.itemsPerOrder)),

  packers:
    (Math.min(
      safe(c.packers),
      safe(c.wallsOpen) * PACKERS,
    ) *
      safe(c.packerRate)) /
    60 /
    Math.max(1, safe(c.itemsPerOrder)),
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

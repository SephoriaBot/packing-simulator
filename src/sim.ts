
export type Dept = string

export const NON_AFE_DEPTS = [
  'SMART_PACK',
  'PACK_SINGLES',
  'PACK_BATCH',
  'PROBLEM_SOLVE',
  'OTHER',
] as const

export const DEPT_NAME: Record<string, string> = {
  AFE: 'AFE',
  SMART_PACK: 'Smart Pack',
  PACK_SINGLES: 'Pack Singles',
  PACK_BATCH: 'Pack Batch',
  PROBLEM_SOLVE: 'Problem Solve',
  OTHER: 'Other department',
}

export const REPLACE_SECONDS = 45

export type Item = {
  id: string
  orderId: string
  sku: string
  w: number
  size: number
}

export type Order = {
  id: string
  dept: Dept
  wall: number
  packer: number
  chute: number
  pkg: string
  items: Item[]
  overflow: boolean
}

export type Spot = {
  wall: number
  packer: number
  chute: number
  items: Item[]
}

export type Scenario = {
  orders: Order[]
  spots: Spot[]
}

export type Opts = {
  ready: number
  leaks: number
  sorterErr: number
  wallsOpen: number
  departments?: string[]
}

export const WALLS = 14
export const PACKERS = 8
export const CHUTES = 20
export const AFE_CHUTES = WALLS * PACKERS * CHUTES
export const TOTE_SLOTS = 3
export const DUNNAGE = 15
export const TOLERANCE = 25

export type Pkg = {
  id: string
  label: string
  weight: number
  cap: number
  dept: Dept
}

const BOX_NAMES = [10, 28, 56, 93, 110, 118, 128, 153, 160, 170, 176, 179, 220]

export const PKGS: Pkg[] = [
  { id: 'RUM2', label: 'RUM2', weight: 10, cap: 2, dept: 'AFE' },
  { id: 'RUM3', label: 'RUM3', weight: 15, cap: 3, dept: 'AFE' },
  { id: 'RUM7', label: 'RUM7', weight: 30, cap: 5, dept: 'AFE' },
  ...BOX_NAMES.map((n, i) => ({
    id: `BOX${n}`,
    label: `Box ${n}`,
    weight: 40 + i * 18,
    cap: 6 + i,
    dept: 'AFE' as Dept,
  })),
  { id: 'JIFFY', label: 'Jiffy bag', weight: 20, cap: 99, dept: 'SMART_PACK' },
  { id: 'SINGLES', label: 'Singles package', weight: 25, cap: 99, dept: 'PACK_SINGLES' },
]

export const pkgOf = (id: string) =>
  PKGS.find((pkg) => pkg.id === id)

export const fitting = (size: number) =>
  PKGS.filter((pkg) => pkg.dept === 'AFE' && pkg.cap >= size)

export const spotIdx = (wall: number, packer: number, chute: number) =>
  ((wall - 1) * PACKERS + (packer - 1)) * CHUTES + (chute - 1)

const rnd = (n: number) => Math.floor(Math.random() * n)

const SKUS = [
  'Phone case',
  'Charger',
  'Mug',
  'Notebook',
  'Headphones',
  'Water bottle',
  'Desk lamp',
  'Puzzle',
]

function shuffle<T>(items: T[]): T[] {
  const result = [...items]

  for (let i = result.length - 1; i > 0; i--) {
    const j = rnd(i + 1)
    ;[result[i], result[j]] = [result[j], result[i]]
  }

  return result
}

const clampInt = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.floor(Number.isFinite(value) ? value : 0)))

/**
 * Builds a station-level layout for the legacy pack-screen view.
 *
 * `leaks` is the number of non-AFE-origin shipments incorrectly routed
 * onto AFE chutes. These shipments are still rejected later at SLAM.
 */
export function build(options: Opts): Scenario {
  const spots: Spot[] = []

  for (let wall = 1; wall <= WALLS; wall++) {
    for (let packer = 1; packer <= PACKERS; packer++) {
      for (let chute = 1; chute <= CHUTES; chute++) {
        spots.push({ wall, packer, chute, items: [] })
      }
    }
  }

  const wallsOpen = clampInt(options.wallsOpen, 0, WALLS)
  const available = shuffle(
    spots.filter((spot) => spot.wall <= wallsOpen),
  )

  const orderCount = clampInt(options.ready, 0, available.length)
  const leakCount = clampInt(options.leaks, 0, orderCount)

  const departments = (
    options.departments?.length
      ? options.departments
      : [...NON_AFE_DEPTS]
  ).filter((dept) => dept && dept !== 'AFE')

  const orders: Order[] = []

  for (let index = 0; index < orderCount; index++) {
    const dept: Dept =
      index < leakCount
        ? departments[index % Math.max(1, departments.length)] ?? 'OTHER'
        : 'AFE'

    const spot = available.pop()
    if (!spot) break

    const id = `ORD-${1000 + index}`

    const items: Item[] = Array.from(
      { length: 1 + rnd(4) },
      (_, itemIndex) => {
        const size = 1 + rnd(3)

        return {
          id: `${id}-${itemIndex + 1}`,
          orderId: id,
          sku: SKUS[rnd(SKUS.length)],
          size,
          w: size * 60 + rnd(60),
        }
      },
    )

    const totalSize = items.reduce((total, item) => total + item.size, 0)
    const suitablePackages = fitting(totalSize)

    const pkg =
      dept === 'AFE'
        ? suitablePackages[0]?.id ?? 'BOX220'
        : dept === 'SMART_PACK'
          ? 'JIFFY'
          : 'SINGLES'

    const order: Order = {
      id,
      dept,
      wall: spot.wall,
      packer: spot.packer,
      chute: spot.chute,
      pkg,
      items,
      overflow: dept !== 'AFE',
    }

    orders.push(order)

    const stationStart = spotIdx(spot.wall, spot.packer, 1)
    const assignedChute = spot.chute - 1

    for (const item of items) {
      let targetChute = assignedChute

      if (Math.random() < Math.max(0, Math.min(1, options.sorterErr))) {
        targetChute =
          (assignedChute + 1 + rnd(CHUTES - 1)) % CHUTES
      }

      spots[stationStart + targetChute].items.push(item)
    }
  }

  return { orders, spots }
}

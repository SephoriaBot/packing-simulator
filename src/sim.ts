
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

export const pkgOf = (id: string) => PKGS.find((p) => p.id === id)

export const fitting = (size: number) =>
  PKGS.filter((p) => p.dept === 'AFE' && p.cap >= size)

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

export function build(o: Opts): Scenario {
  const spots: Spot[] = []

  for (let w = 1; w <= WALLS; w++) {
    for (let p = 1; p <= PACKERS; p++) {
      for (let c = 1; c <= CHUTES; c++) {
        spots.push({ wall: w, packer: p, chute: c, items: [] })
      }
    }
  }

  const free = shuffle(spots.filter((s) => s.wall <= o.wallsOpen))
  const n = Math.min(Math.max(0, Math.floor(o.ready)), free.length)
  const leaks = Math.min(Math.max(0, Math.floor(o.leaks)), n)

  const departments = (o.departments?.length
    ? o.departments
    : [...NON_AFE_DEPTS]
  ).filter((d) => d !== 'AFE')

  const orders: Order[] = []

  for (let k = 0; k < n; k++) {
    const dept: Dept =
      k < leaks
        ? departments[k % departments.length] ?? 'OTHER'
        : 'AFE'

    const spot = free.pop()!
    const id = `ORD-${1000 + k}`

    const items: Item[] = Array.from(
      { length: 1 + rnd(4) },
      (_, i) => {
        const size = 1 + rnd(3)
        return {
          id: `${id}-${i + 1}`,
          orderId: id,
          sku: SKUS[rnd(SKUS.length)],
          size,
          w: size * 60 + rnd(60),
        }
      },
    )

    const total = items.reduce((a, i) => a + i.size, 0)
    const suitable = fitting(total)

    const pkg =
      dept === 'AFE'
        ? suitable[0]?.id ?? 'BOX220'
        : dept === 'SMART_PACK'
          ? 'JIFFY'
          : 'SINGLES'

    orders.push({
      id,
      dept,
      wall: spot.wall,
      packer: spot.packer,
      chute: spot.chute,
      pkg,
      items,
      overflow: dept !== 'AFE',
    })

    const base = spotIdx(spot.wall, spot.packer, 1)

    items.forEach((it) => {
      let chute = spot.chute - 1

      if (Math.random() < o.sorterErr) {
        chute = (chute + 1 + rnd(CHUTES - 1)) % CHUTES
      }

      spots[base + chute].items.push(it)
    })
  }

  return { orders, spots }
}

// Kept for the existing package-weight experiment.
// Cross-department SLAM rejections are tracked separately.
export function leakKickoutRate(tolerance: number, trials = 3000): number {
  let bad = 0

  for (let i = 0; i < trials; i++) {
    let total = 0
    let items = 0

    for (let k = 0, n = 1 + rnd(4); k < n; k++) {
      const size = 1 + rnd(3)
      total += size
      items += size * 60 + rnd(60)
    }

    const assigned = pkgOf(
      Math.random() < 0.5 ? 'JIFFY' : 'SINGLES',
    )!.weight

    const expected = items + assigned + DUNNAGE
    let best = Infinity

    for (const p of fitting(total).slice(0, 6)) {
      for (const d of [0, 8, DUNNAGE]) {
        best = Math.min(best, Math.abs(items + p.weight + d - expected))
      }
    }

    if (best > tolerance) bad++
  }

  return bad / trials
}

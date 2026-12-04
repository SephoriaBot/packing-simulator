// Model: 14 AFE walls, 8 packers per wall (112 stations), 20 chutes behind each packer.
// Smart Pack has no walls: its totes go straight to stations. Working theory: when
// Smart Pack stations are full, orders are diverted onto AFE chutes (the leak).
export type Dept = 'AFE' | 'SMART_PACK' | 'PACK_SINGLES'
export const DEPT_NAME: Record<Dept, string> = { AFE: 'AFE', SMART_PACK: 'Smart Pack', PACK_SINGLES: 'Pack Singles' }
export const REPLACE_SECONDS = 45 // guess: time lost finding a replacement for a package AFE doesn't stock
export type Item = { id: string; orderId: string; sku: string; w: number; size: number }
export type Order = {
  id: string; dept: Dept; wall: number; packer: number; chute: number
  pkg: string; items: Item[]; overflow: boolean
}
export type Spot = { wall: number; packer: number; chute: number; items: Item[] }
export type Scenario = { orders: Order[]; spots: Spot[] }
// A snapshot of orders ready to pack right now: `leaks` of them are Smart Pack orders on AFE chutes.
export type Opts = { ready: number; leaks: number; sorterErr: number }

export const WALLS = 14
export const PACKERS = 8
export const CHUTES = 20
export const AFE_CHUTES = WALLS * PACKERS * CHUTES
export const TOTE_SLOTS = 3 // orders one Smart Pack station holds at a time
export const DUNNAGE = 15
export const TOLERANCE = 25

// Names are real. Weights and capacities are placeholder guesses (grams, size units).
export type Pkg = { id: string; label: string; weight: number; cap: number; dept: Dept }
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
  { id: 'SINGLES', label: 'Singles package (not stocked)', weight: 25, cap: 99, dept: 'PACK_SINGLES' },
]
export const pkgOf = (id: string) => PKGS.find((p) => p.id === id)
export const fitting = (size: number) => PKGS.filter((p) => p.dept === 'AFE' && p.cap >= size)
export const spotIdx = (wall: number, packer: number, chute: number) =>
  ((wall - 1) * PACKERS + (packer - 1)) * CHUTES + (chute - 1)

const rnd = (n: number) => Math.floor(Math.random() * n)
const SKUS = ['Phone case', 'Charger', 'Mug', 'Notebook', 'Headphones', 'Water bottle', 'Desk lamp', 'Puzzle']

export function build(o: Opts): Scenario {
  const spots: Spot[] = []
  for (let w = 1; w <= WALLS; w++)
    for (let p = 1; p <= PACKERS; p++)
      for (let c = 1; c <= CHUTES; c++) spots.push({ wall: w, packer: p, chute: c, items: [] })

  const free = [...spots].sort(() => Math.random() - 0.5)
  const n = Math.min(o.ready, free.length)
  const leaks = Math.min(o.leaks, n)
  const orders: Order[] = []
  for (let k = 0; k < n; k++) {
    const dept: Dept = k < leaks ? (k % 2 === 0 ? 'SMART_PACK' : 'PACK_SINGLES') : 'AFE'
    const spot = free.pop()!
    const id = `ORD-${1000 + k}`
    const items: Item[] = Array.from({ length: 1 + rnd(4) }, (_, i) => {
      const size = 1 + rnd(3)
      return { id: `${id}-${i + 1}`, orderId: id, sku: SKUS[rnd(SKUS.length)], size, w: size * 60 + rnd(60) }
    })
    const total = items.reduce((a, i) => a + i.size, 0)
    const pkg = dept === 'AFE' ? fitting(total)[0].id : dept === 'SMART_PACK' ? 'JIFFY' : 'SINGLES'
    orders.push({ id, dept, wall: spot.wall, packer: spot.packer, chute: spot.chute, pkg, items, overflow: dept !== 'AFE' })
    // The sorter sometimes drops an item in a different chute behind the same packer.
    const base = spotIdx(spot.wall, spot.packer, 1)
    items.forEach((it) => {
      let c = spot.chute - 1
      if (Math.random() < o.sorterErr) c = (c + 1 + rnd(CHUTES - 1)) % CHUTES
      spots[base + c].items.push(it)
    })
  }
  return { orders, spots }
}

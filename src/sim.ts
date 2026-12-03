// Overflow model: walls are chosen when an order is picked. If a department has
// no free chute, the order overflows to another department's wall (the leak).
export type Dept = 'AFE' | 'SMART_PACK'
export type Item = { id: string; orderId: string; sku: string; w: number }
export type Order = { id: string; dept: Dept; wall: number; chute: number; pkg: string; items: Item[]; overflow: boolean }
export type Spot = { wall: number; chute: number; items: Item[] }
export type Stat = { orders: number; chutes: number; overflow: number; held: number }
export type Scenario = {
  walls: { id: number; dept: Dept }[]
  orders: Order[]
  spots: Spot[]
  stats: Record<Dept, Stat>
}
export type Opts = { afeOrders: number; spOrders: number; afeWalls: number; spWalls: number; sorterErr: number }

export const CHUTES = 4
export const DUNNAGE = 15
export const TOLERANCE = 25
export const BOXES = [
  { id: 'AFE-S', weight: 120, dept: 'AFE' as Dept },
  { id: 'AFE-M', weight: 220, dept: 'AFE' as Dept },
  { id: 'SP-POLY', weight: 40, dept: 'SMART_PACK' as Dept },
]

const rnd = (n: number) => Math.floor(Math.random() * n)
const SKUS = ['Phone case', 'Charger', 'Mug', 'Notebook', 'Headphones', 'Water bottle', 'Desk lamp', 'Puzzle']

export function build(o: Opts): Scenario {
  const walls = [
    ...Array.from({ length: o.afeWalls }, (_, i) => ({ id: i + 1, dept: 'AFE' as Dept })),
    ...Array.from({ length: o.spWalls }, (_, i) => ({ id: 101 + i, dept: 'SMART_PACK' as Dept })),
  ]
  const spots: Spot[] = walls.flatMap((w) =>
    Array.from({ length: CHUTES }, (_, c) => ({ wall: w.id, chute: c + 1, items: [] as Item[] })),
  )
  const free: Record<Dept, Spot[]> = { AFE: [], SMART_PACK: [] }
  walls.forEach((w) => spots.filter((s) => s.wall === w.id).forEach((s) => free[w.dept].push(s)))
  const stats: Record<Dept, Stat> = {
    AFE: { orders: 0, chutes: free.AFE.length, overflow: 0, held: 0 },
    SMART_PACK: { orders: 0, chutes: free.SMART_PACK.length, overflow: 0, held: 0 },
  }

  const queue: Dept[] = [
    ...Array<Dept>(o.afeOrders).fill('AFE'),
    ...Array<Dept>(o.spOrders).fill('SMART_PACK'),
  ].sort(() => Math.random() - 0.5)

  const orders: Order[] = []
  queue.forEach((dept, n) => {
    stats[dept].orders++
    const other: Dept = dept === 'AFE' ? 'SMART_PACK' : 'AFE'
    const own = free[dept].shift()
    const spot = own ?? free[other].splice(rnd(free[other].length), 1)[0]
    if (!spot) { stats[dept].held++; return }
    const overflow = !own
    if (overflow) stats[dept].overflow++
    const id = `ORD-${1000 + n}`
    const items: Item[] = Array.from({ length: 1 + rnd(3) }, (_, k) => ({
      id: `${id}-${k + 1}`,
      orderId: id,
      sku: SKUS[rnd(SKUS.length)],
      w: 80 + rnd(320),
    }))
    const pkg = dept === 'AFE' ? (items.length > 2 ? 'AFE-M' : 'AFE-S') : 'SP-POLY'
    orders.push({ id, dept, wall: spot.wall, chute: spot.chute, pkg, items, overflow })
    // The sorter sometimes drops an item in a different chute on the same wall.
    items.forEach((it) => {
      const wrong = Math.random() < o.sorterErr
      const target = wrong
        ? spots.filter((s) => s.wall === spot.wall && s.chute !== spot.chute)[rnd(CHUTES - 1)]
        : spot
      target.items.push(it)
    })
  })
  return { walls, orders, spots, stats }
}

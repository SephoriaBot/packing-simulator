// Model: AFE uses walls and chutes. Smart Pack has no walls: totes go straight to its
// stations. Working theory: when Smart Pack's stations are full, its orders get
// diverted to a wall department, which is how they end up on AFE walls.
export type Dept = 'AFE' | 'SMART_PACK'
export type Item = { id: string; orderId: string; sku: string; w: number }
export type Order = { id: string; dept: Dept; wall: number; chute: number; pkg: string; items: Item[]; overflow: boolean }
export type Spot = { wall: number; chute: number; items: Item[] }
export type Stat = { orders: number; capacity: number; overflow: number; held: number }
export type Scenario = {
  walls: { id: number; dept: Dept }[]
  orders: Order[]
  spots: Spot[]
  stats: Record<Dept, Stat>
}
export type Opts = { afeOrders: number; spOrders: number; afeWalls: number; spStations: number; sorterErr: number }

export const CHUTES = 4
export const TOTE_SLOTS = 3 // orders one Smart Pack station can hold at a time
export const DUNNAGE = 15
export const TOLERANCE = 25
// Weights are placeholder guesses in grams. Replace with real bag weights.
export const BOXES = [
  { id: 'RUM-S', label: 'Rum bag S', weight: 35, dept: 'AFE' as Dept },
  { id: 'RUM-M', label: 'Rum bag M', weight: 60, dept: 'AFE' as Dept },
  { id: 'JIFFY', label: 'Jiffy bag', weight: 20, dept: 'SMART_PACK' as Dept },
]

const rnd = (n: number) => Math.floor(Math.random() * n)
const SKUS = ['Phone case', 'Charger', 'Mug', 'Notebook', 'Headphones', 'Water bottle', 'Desk lamp', 'Puzzle']

export function build(o: Opts): Scenario {
  const walls = Array.from({ length: o.afeWalls }, (_, i) => ({ id: i + 1, dept: 'AFE' as Dept }))
  const spots: Spot[] = walls.flatMap((w) =>
    Array.from({ length: CHUTES }, (_, c) => ({ wall: w.id, chute: c + 1, items: [] as Item[] })),
  )
  const free = [...spots]
  const spCapacity = o.spStations * TOTE_SLOTS
  const stats: Record<Dept, Stat> = {
    AFE: { orders: 0, capacity: free.length, overflow: 0, held: 0 },
    SMART_PACK: { orders: 0, capacity: spCapacity, overflow: 0, held: 0 },
  }

  const queue: Dept[] = [
    ...Array<Dept>(o.afeOrders).fill('AFE'),
    ...Array<Dept>(o.spOrders).fill('SMART_PACK'),
  ].sort(() => Math.random() - 0.5)

  const orders: Order[] = []
  let spUsed = 0
  queue.forEach((dept, n) => {
    stats[dept].orders++
    let spot: Spot | undefined
    if (dept === 'AFE') {
      spot = free.shift()
      if (!spot) { stats.AFE.overflow++; return } // spills to another wall department
    } else {
      if (spUsed < spCapacity) { spUsed++; return } // packed from a tote at a Smart Pack station
      stats.SMART_PACK.overflow++
      spot = free.splice(rnd(free.length), 1)[0] // diverted onto an AFE wall
      if (!spot) { stats.SMART_PACK.held++; return }
    }
    const id = `ORD-${1000 + n}`
    const items: Item[] = Array.from({ length: 1 + rnd(3) }, (_, k) => ({
      id: `${id}-${k + 1}`,
      orderId: id,
      sku: SKUS[rnd(SKUS.length)],
      w: 80 + rnd(320),
    }))
    const pkg = dept === 'AFE' ? (items.length > 2 ? 'RUM-M' : 'RUM-S') : 'JIFFY'
    orders.push({ id, dept, wall: spot.wall, chute: spot.chute, pkg, items, overflow: dept !== 'AFE' })
    // The sorter sometimes drops an item in a different chute on the same wall.
    const here = spot
    items.forEach((it) => {
      const wrong = Math.random() < o.sorterErr
      const target = wrong
        ? spots.filter((s) => s.wall === here.wall && s.chute !== here.chute)[rnd(CHUTES - 1)]
        : here
      target.items.push(it)
    })
  })
  return { walls, orders, spots, stats }
}

// Simulated sort/induct routing for one AFE wall with 4 chutes.
// `rate` is the misroute rate: the chance an order is from another department,
// and the chance each item lands in the wrong chute.
export type Dept = 'AFE' | 'SMART_PACK'
export type Item = { id: string; orderId: string; w: number }
export type Order = { id: string; dept: Dept; pkg: string; chute: number; items: Item[] }
export type Scenario = { orders: Order[]; chutes: Item[][] }

export const WALL = 1
export const DUNNAGE = 15
export const TOLERANCE = 25
export const PKG: Record<string, number> = { 'AFE-S': 120, 'AFE-M': 220, 'SP-POLY': 40 }

const rnd = (n: number) => Math.floor(Math.random() * n)

export function build(rate: number): Scenario {
  const chutes: Item[][] = [[], [], [], []]
  const orders = chutes.map((_, c): Order => {
    const id = `ORD-${c + 1}${100 + rnd(900)}`
    const dept: Dept = Math.random() < rate ? 'SMART_PACK' : 'AFE'
    const items = Array.from({ length: 1 + rnd(3) }, (_, n) => ({
      id: `${id}-${n + 1}`,
      orderId: id,
      w: 80 + rnd(320),
    }))
    const pkg = dept === 'AFE' ? (items.length > 2 ? 'AFE-M' : 'AFE-S') : 'SP-POLY'
    return { id, dept, pkg, chute: c + 1, items }
  })
  orders.forEach((o) =>
    o.items.forEach((i) => {
      const c = Math.random() < rate ? rnd(4) : o.chute - 1
      chutes[c].push(i)
    }),
  )
  return { orders, chutes }
}

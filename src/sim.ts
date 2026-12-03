
export type Dept = 'AFE' | 'SMART_PACK'

export type FailureType =
  | 'item_misroute'
  | 'missing_item'
  | 'extra_item'
  | 'wrong_department'
  | 'wrong_package'
  | 'duplicate_scan'
  | 'weight_discrepancy'
  | 'mixed_order'
  | 'wrong_wall'

export type Item = {
  id: string
  orderId: string
  w: number
  wall?: number
  chute?: number
  failure?: FailureType
  duplicateOf?: string
}

export type Order = {
  id: string
  dept: Dept
  pkg: string
  chute: number
  wall: number
  items: Item[]
  failures: FailureType[]
}

export type Chute = {
  wall: number
  chute: number
  items: Item[]
}

export type Wall = {
  id: number
  chutes: Chute[]
}

export type Scenario = {
  orders: Order[]
  chutes: Item[][]
  locations: Chute[]
  walls: Wall[]
}

export type SimulationSettings = {
  walls?: number
  chutesPerWall?: number
  failures?: FailureType[]
  enabledFailures?: FailureType[]
}

export const WALL = 1
export const DUNNAGE = 15
export const TOLERANCE = 25

export const PKG: Record<string, number> = {
  'AFE-S': 120,
  'AFE-M': 220,
  'SP-POLY': 40,
}

export const FAILURE_TYPES: {
  id: FailureType
  label: string
  description: string
}[] = [
  {
    id: 'item_misroute',
    label: 'Item misroute',
    description: 'An item is sent to the wrong chute.',
  },
  {
    id: 'missing_item',
    label: 'Missing item',
    description: 'An expected item never reaches its chute.',
  },
  {
    id: 'extra_item',
    label: 'Extra item',
    description: 'An unexpected item appears in an order.',
  },
  {
    id: 'wrong_department',
    label: 'Wrong department',
    description: 'A package from another department enters AFE.',
  },
  {
    id: 'wrong_package',
    label: 'Wrong packaging',
    description: 'An order receives the incorrect package type.',
  },
  {
    id: 'duplicate_scan',
    label: 'Duplicate scan',
    description: 'An item is scanned more than once.',
  },
  {
    id: 'weight_discrepancy',
    label: 'Weight discrepancy',
    description: "An item's recorded weight is inaccurate.",
  },
  {
    id: 'mixed_order',
    label: 'Mixed order',
    description: 'An item from another order enters the chute.',
  },
  {
    id: 'wrong_wall',
    label: 'Wrong wall',
    description: 'An item is routed to a different wall.',
  },
]

const rnd = (n: number) => Math.floor(Math.random() * n)
const chance = (rate: number) => Math.random() < rate

function differentNumber(current: number, max: number): number {
  if (max <= 1) return current
  let result = current
  while (result === current) result = 1 + rnd(max)
  return result
}

export function build(
  rate = 0.25,
  overrides: SimulationSettings = {},
): Scenario {
  const wallCount = Math.max(1, Math.min(20, overrides.walls ?? 2))
  const chutesPerWall = Math.max(
    1,
    Math.min(20, overrides.chutesPerWall ?? 4),
  )

  const enabled = new Set<FailureType>(
    overrides.enabledFailures ??
      overrides.failures ?? [
        'item_misroute',
        'wrong_department',
        'missing_item',
        'extra_item',
        'wrong_wall',
      ],
  )

  const orders: Order[] = []
  const locations: Chute[] = []

  // Create every wall and its chutes.
  for (let wall = 1; wall <= wallCount; wall++) {
    for (let chute = 1; chute <= chutesPerWall; chute++) {
      locations.push({ wall, chute, items: [] })
    }
  }

  const getChute = (wall: number, chute: number) =>
    locations.find((c) => c.wall === wall && c.chute === chute)!

  // Create one order for each chute.
  for (const location of locations) {
    const id = `ORD-${location.wall}${location.chute}-${100 + rnd(900)}`
    const failures: FailureType[] = []

    const wrongDepartment =
      enabled.has('wrong_department') && chance(rate)

    const dept: Dept = wrongDepartment ? 'SMART_PACK' : 'AFE'

    if (wrongDepartment) failures.push('wrong_department')

    const itemCount = 1 + rnd(3)

    const items: Item[] = Array.from({ length: itemCount }, (_, index) => ({
      id: `${id}-${index + 1}`,
      orderId: id,
      w: 80 + rnd(320),
      wall: location.wall,
      chute: location.chute,
    }))

    let pkg =
      dept === 'AFE'
        ? itemCount > 2
          ? 'AFE-M'
          : 'AFE-S'
        : 'SP-POLY'

    if (enabled.has('wrong_package') && chance(rate)) {
      pkg = pkg === 'AFE-S' ? 'AFE-M' : 'AFE-S'
      failures.push('wrong_package')
    }

    const order: Order = {
      id,
      dept,
      pkg,
      wall: location.wall,
      chute: location.chute,
      items,
      failures,
    }

    orders.push(order)

    for (const original of items) {
      let targetWall = location.wall
      let targetChute = location.chute

      if (enabled.has('wrong_wall') && wallCount > 1 && chance(rate)) {
        targetWall = differentNumber(location.wall, wallCount)
        failures.push('wrong_wall')
        original.failure = 'wrong_wall'
      }

      if (enabled.has('item_misroute') && chance(rate)) {
        targetChute = differentNumber(location.chute, chutesPerWall)
        failures.push('item_misroute')
        original.failure = 'item_misroute'
      }

      if (
        enabled.has('missing_item') &&
        chance(rate * 0.5)
      ) {
        failures.push('missing_item')
        continue
      }

      let item = { ...original }

      if (
        enabled.has('weight_discrepancy') &&
        chance(rate)
      ) {
        item.w += chance(0.5) ? 60 : -60
        item.failure = 'weight_discrepancy'
        failures.push('weight_discrepancy')
      }

      const destination = getChute(targetWall, targetChute)
      destination.items.push(item)

      if (
        enabled.has('duplicate_scan') &&
        chance(rate * 0.5)
      ) {
        destination.items.push({
          ...item,
          id: `${item.id}-DUP`,
          duplicateOf: item.id,
          failure: 'duplicate_scan',
        })
        failures.push('duplicate_scan')
      }

      if (
        enabled.has('extra_item') &&
        chance(rate * 0.35)
      ) {
        destination.items.push({
          id: `${id}-EXTRA-${rnd(9999)}`,
          orderId: id,
          w: 80 + rnd(320),
          wall: targetWall,
          chute: targetChute,
          failure: 'extra_item',
        })
        failures.push('extra_item')
      }
    }
  }

  // Occasionally place an item from another order in a chute.
  if (enabled.has('mixed_order') && orders.length > 1) {
    for (const order of orders) {
      if (!chance(rate * 0.5)) continue

      const otherOrder = orders.find((o) => o.id !== order.id)!
      const foreignItem = otherOrder.items[0]

      if (!foreignItem) continue

      const destination = getChute(order.wall, order.chute)

      destination.items.push({
        ...foreignItem,
        id: `${foreignItem.id}-MIXED`,
        wall: order.wall,
        chute: order.chute,
        failure: 'mixed_order',
      })

      order.failures.push('mixed_order')
    }
  }

  const walls: Wall[] = Array.from(
    { length: wallCount },
    (_, index) => ({
      id: index + 1,
      chutes: locations.filter((c) => c.wall === index + 1),
    }),
  )

  return {
    orders,
    locations,
    walls,
    // Kept for compatibility with the current App.tsx.
    chutes: locations.map((location) => location.items),
  }
}

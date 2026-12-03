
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
}

export type Order = {
  id: string
  dept: Dept
  pkg: string
  chute: number
  items: Item[]
  wall?: number
  failures?: FailureType[]
}

export type Scenario = {
  orders: Order[]
  chutes: Item[][]
}

export type SimulationSettings = {
  rate: number
  walls: number
  chutesPerWall: number
  minItems: number
  maxItems: number
  enabledFailures: FailureType[]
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
    description: 'An item arrives in the wrong chute.',
  },
  {
    id: 'missing_item',
    label: 'Missing item',
    description: 'An expected item never arrives.',
  },
  {
    id: 'extra_item',
    label: 'Extra item',
    description: 'An unexpected item arrives in the chute.',
  },
  {
    id: 'wrong_department',
    label: 'Wrong department',
    description: 'A non-AFE order arrives at an AFE station.',
  },
  {
    id: 'wrong_package',
    label: 'Wrong package',
    description: 'An incorrect package type is used.',
  },
  {
    id: 'duplicate_scan',
    label: 'Duplicate scan',
    description: 'An item is scanned more than once.',
  },
  {
    id: 'weight_discrepancy',
    label: 'Weight discrepancy',
    description: 'Package weight differs from expected weight.',
  },
  {
    id: 'mixed_order',
    label: 'Mixed order',
    description: 'Items from different orders are mixed together.',
  },
  {
    id: 'wrong_wall',
    label: 'Wrong wall',
    description: 'An order is routed to the wrong wall.',
  },
]

const rnd = (n: number) => Math.floor(Math.random() * n)

const chance = (rate: number) => Math.random() < rate

const randomId = () => `ORD-${1000 + rnd(9000)}`

const defaultSettings: SimulationSettings = {
  rate: 0.25,
  walls: 1,
  chutesPerWall: 4,
  minItems: 1,
  maxItems: 3,
  enabledFailures: [
    'item_misroute',
    'wrong_department',
  ],
}

export function build(
  rate = 0.25,
  overrides: Partial<SimulationSettings> = {},
): Scenario {
  const settings = {
    ...defaultSettings,
    ...overrides,
    rate: Math.max(0, Math.min(1, overrides.rate ?? rate)),
  }

  const chuteCount = Math.max(1, settings.chutesPerWall)
  const chutes: Item[][] = Array.from(
    { length: chuteCount },
    () => [],
  )

  const orders: Order[] = chutes.map((_, index) => {
    const id = randomId()

    const wrongDepartment =
      settings.enabledFailures.includes('wrong_department') &&
      chance(settings.rate)

    const dept: Dept = wrongDepartment
      ? 'SMART_PACK'
      : 'AFE'

    const itemCount =
      settings.minItems +
      rnd(Math.max(1, settings.maxItems - settings.minItems + 1))

    const items: Item[] = Array.from(
      { length: itemCount },
      (_, n) => ({
        id: `${id}-${n + 1}`,
        orderId: id,
        w: 80 + rnd(320),
      }),
    )

    const pkg =
      dept === 'AFE'
        ? items.length > 2
          ? 'AFE-M'
          : 'AFE-S'
        : 'SP-POLY'

    return {
      id,
      dept,
      pkg,
      chute: index + 1,
      wall: WALL,
      items,
      failures: wrongDepartment
        ? ['wrong_department']
        : [],
    }
  })

  orders.forEach((order) => {
    order.items.forEach((item) => {
      const misroute =
        settings.enabledFailures.includes('item_misroute') &&
        chance(settings.rate)

      const destination = misroute
        ? rnd(chuteCount)
        : order.chute - 1

      chutes[destination].push(item)
    })
  })

  // Extra items: duplicate a physical item into another order's chute.
  if (settings.enabledFailures.includes('extra_item')) {
    orders.forEach((order) => {
      if (!chance(settings.rate) || !order.items.length) return

      const item = order.items[rnd(order.items.length)]
      const destination = rnd(chuteCount)

      chutes[destination].push({
        ...item,
        id: `${item.id}-EXTRA`,
      })

      order.failures?.push('extra_item')
    })
  }

  // Missing items: remove an item from the physical sort stream.
  if (settings.enabledFailures.includes('missing_item')) {
    orders.forEach((order) => {
      if (!chance(settings.rate) || order.items.length < 2) return

      const item = order.items[rnd(order.items.length)]
      const chute = chutes.findIndex((items) =>
        items.some((candidate) => candidate.id === item.id),
      )

      if (chute !== -1) {
        chutes[chute] = chutes[chute].filter(
          (candidate) => candidate.id !== item.id,
        )
        order.failures?.push('missing_item')
      }
    })
  }

  // Wrong wall: represented by a wall assignment for future multi-wall UI.
  if (settings.enabledFailures.includes('wrong_wall')) {
    orders.forEach((order) => {
      if (!chance(settings.rate)) return

      order.wall = WALL + 1
      order.failures?.push('wrong_wall')
    })
  }

  return { orders, chutes }
}

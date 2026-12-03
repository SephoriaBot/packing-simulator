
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

export type Dimensions = {
  length: number
  width: number
  height: number
}

export type Product = {
  sku: string
  name: string
  weight: number
  dimensions: Dimensions
}

export type PackageType = {
  id: string
  name: string
  weight: number
  dimensions: Dimensions
  departments: Dept[]
}

export type Item = {
  id: string
  orderId: string
  w: number
  sku?: string
  dimensions?: Dimensions
  wall?: number
  chute?: number
  failure?: FailureType
  duplicateOf?: string
}

export type Order = {
  id: string
  dept: Dept
  expectedDept?: Dept
  stationId?: string
  pkg: string
  chute: number
  wall: number
  items: Item[]
  failures: FailureType[]
  expectedWeight?: number
  actualWeight?: number
  weightRange?: {
    min: number
    max: number
  }
  packageDimensions?: Dimensions
}

export type Chute = {
  wall: number
  chute: number
  items: Item[]
  dept?: Dept
  dimensions?: Dimensions
}

export type Wall = {
  id: number
  dept?: Dept
  stationId?: string
  chutes: Chute[]
}

export type InductionStation = {
  id: string
  name: string
  dept: Dept
  wall: number
}

export type Scenario = {
  orders: Order[]
  chutes: Item[][]
  locations: Chute[]
  walls: Wall[]
  stations: InductionStation[]
}

export type SimulationSettings = {
  // Legacy setting retained for compatibility.
  // Use afeWalls and smartPackWalls for the new routing model.
  walls?: number
  afeWalls?: number
  smartPackWalls?: number
  chutesPerWall?: number
  failures?: FailureType[]
  enabledFailures?: FailureType[]
}

export const PRODUCTS: Product[] = [
  {
    sku: 'SKU-1001',
    name: 'Small accessory',
    weight: 85,
    dimensions: { length: 8, width: 6, height: 3 },
  },
  {
    sku: 'SKU-1002',
    name: 'Phone case',
    weight: 120,
    dimensions: { length: 18, width: 10, height: 2 },
  },
  {
    sku: 'SKU-1003',
    name: 'Small electronics',
    weight: 340,
    dimensions: { length: 22, width: 16, height: 8 },
  },
  {
    sku: 'SKU-1004',
    name: 'Clothing item',
    weight: 260,
    dimensions: { length: 28, width: 20, height: 5 },
  },
  {
    sku: 'SKU-1005',
    name: 'Large household item',
    weight: 850,
    dimensions: { length: 38, width: 28, height: 18 },
  },
  {
    sku: 'SKU-1006',
    name: 'Book',
    weight: 420,
    dimensions: { length: 24, width: 17, height: 4 },
  },
  {
    sku: 'SKU-1007',
    name: 'Compact item',
    weight: 150,
    dimensions: { length: 12, width: 9, height: 5 },
  },
]

export const BOXES: PackageType[] = [
  {
    id: 'AFE-S',
    name: 'AFE Small',
    weight: 120,
    dimensions: { length: 30, width: 22, height: 12 },
    departments: ['AFE'],
  },
  {
    id: 'AFE-M',
    name: 'AFE Medium',
    weight: 220,
    dimensions: { length: 45, width: 35, height: 25 },
    departments: ['AFE'],
  },
  {
    id: 'SHARED-M',
    name: 'Shared Medium',
    weight: 190,
    dimensions: { length: 42, width: 32, height: 22 },
    departments: ['AFE', 'SMART_PACK'],
  },
  {
    id: 'SP-POLY',
    name: 'Smart Pack Poly',
    weight: 40,
    dimensions: { length: 40, width: 30, height: 8 },
    departments: ['SMART_PACK'],
  },
  {
    id: 'SP-LARGE',
    name: 'Smart Pack Large',
    weight: 90,
    dimensions: { length: 50, width: 40, height: 25 },
    departments: ['SMART_PACK'],
  },
]

export const DUNNAGE = 15

export function getWeightTolerance(itemCount: number): number {
  return 10 + Math.max(0, itemCount - 1) * 5
}

export const TOLERANCE = 25

export const PKG: Record<string, number> = Object.fromEntries(
  BOXES.map((box) => [box.id, box.weight]),
)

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
    description: 'An order is assigned to the wrong department.',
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
    description: 'An order is routed to a wall belonging to another department.',
  },
]

const rnd = (n: number) => Math.floor(Math.random() * n)
const chance = (rate: number) => Math.random() < rate

function permutations(d: Dimensions): Dimensions[] {
  const { length: l, width: w, height: h } = d

  return [
    { length: l, width: w, height: h },
    { length: l, width: h, height: w },
    { length: w, width: l, height: h },
    { length: w, width: h, height: l },
    { length: h, width: l, height: w },
    { length: h, width: w, height: l },
  ]
}

function fits(
  itemDimensions: Dimensions,
  containerDimensions: Dimensions,
): boolean {
  return permutations(itemDimensions).some(
    (d) =>
      d.length <= containerDimensions.length &&
      d.width <= containerDimensions.width &&
      d.height <= containerDimensions.height,
  )
}

export function getCombinedDimensions(items: Item[]): Dimensions {
  return items.reduce(
    (total, item) => ({
      length: total.length + (item.dimensions?.length ?? 0),
      width: total.width + (item.dimensions?.width ?? 0),
      height: total.height + (item.dimensions?.height ?? 0),
    }),
    { length: 0, width: 0, height: 0 },
  )
}

export function selectPackage(
  dept: Dept,
  items: Item[],
): PackageType | undefined {
  const combined = getCombinedDimensions(items)

  return BOXES
    .filter((box) => box.departments.includes(dept))
    .filter((box) => fits(combined, box.dimensions))
    .sort(
      (a, b) =>
        a.dimensions.length * a.dimensions.width * a.dimensions.height -
        b.dimensions.length * b.dimensions.width * b.dimensions.height,
    )[0]
}

export function calculateExpectedWeight(
  items: Item[],
  packageId: string,
): number {
  const box = BOXES.find((candidate) => candidate.id === packageId)
  if (!box) return 0

  const itemWeight = items.reduce((total, item) => total + item.w, 0)
  return itemWeight + box.weight + DUNNAGE
}

export function getWeightRange(
  expectedWeight: number,
  itemCount: number,
): { min: number; max: number } {
  const tolerance = getWeightTolerance(itemCount)

  return {
    min: expectedWeight - tolerance,
    max: expectedWeight + tolerance,
  }
}

function differentNumber(current: number, max: number): number {
  if (max <= 1) return current

  let result = current
  while (result === current) result = 1 + rnd(max)

  return result
}

function createStations(
  afeWalls: number,
  smartPackWalls: number,
  chutesPerWall: number,
): { stations: InductionStation[]; walls: Wall[] } {
  const stations: InductionStation[] = []
  const walls: Wall[] = []
  let wallId = 1

  const addDepartmentStations = (
    dept: Dept,
    count: number,
    prefix: string,
  ) => {
    for (let index = 1; index <= count; index++) {
      const stationId = `${prefix}-${String(index).padStart(2, '0')}`

      const station: InductionStation = {
        id: stationId,
        name: `${prefix} Station ${index}`,
        dept,
        wall: wallId,
      }

      const chutes: Chute[] = Array.from(
        { length: chutesPerWall },
        (_, chuteIndex) => {
          const chute = chuteIndex + 1

          return {
            wall: wallId,
            chute,
            dept,
            items: [],
            dimensions:
              chute % 3 === 1
                ? { length: 30, width: 22, height: 12 }
                : chute % 3 === 2
                  ? { length: 45, width: 35, height: 25 }
                  : { length: 60, width: 45, height: 35 },
          }
        },
      )

      stations.push(station)
      walls.push({
        id: wallId,
        dept,
        stationId,
        chutes,
      })

      wallId++
    }
  }

  addDepartmentStations('AFE', afeWalls, 'AFE')
  addDepartmentStations('SMART_PACK', smartPackWalls, 'SP')

  return { stations, walls }
}

function chooseChute(
  wall: Wall,
  packageDimensions: Dimensions,
): Chute | undefined {
  return wall.chutes
    .filter((chute) =>
      chute.dimensions
        ? fits(packageDimensions, chute.dimensions)
        : true,
    )
    .sort((a, b) => {
      const volume = (d: Dimensions) =>
        d.length * d.width * d.height

      return volume(a.dimensions!) - volume(b.dimensions!)
    })[0]
}

export function build(
  rate = 0.25,
  overrides: SimulationSettings = {},
): Scenario {
  // These defaults reflect the current station layout described.
  const afeWalls = Math.max(
    1,
    Math.min(30, overrides.afeWalls ?? 14),
  )

  const smartPackWalls = Math.max(
    1,
    Math.min(30, overrides.smartPackWalls ?? 1),
  )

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

  const { stations, walls } = createStations(
    afeWalls,
    smartPackWalls,
    chutesPerWall,
  )

  const locations = walls.flatMap((wall) => wall.chutes)
  const orders: Order[] = []

  const getLocation = (wall: number, chute: number) =>
    locations.find(
      (location) =>
        location.wall === wall && location.chute === chute,
    )

  const getStationsForDept = (dept: Dept) =>
    stations.filter((station) => station.dept === dept)

  // Generate orders across the available induction stations.
  const orderCount = stations.reduce(
    (total, station) => total + chutesPerWall,
    0,
  )

  for (let index = 0; index < orderCount; index++) {
    const id = `ORD-${1000 + index}-${100 + rnd(900)}`
    const expectedDept: Dept = chance(0.5) ? 'AFE' : 'SMART_PACK'
    const failures: FailureType[] = []

    let dept = expectedDept

    if (enabled.has('wrong_department') && chance(rate)) {
      dept = expectedDept === 'AFE' ? 'SMART_PACK' : 'AFE'
      failures.push('wrong_department')
    }

    const productCount = 1 + rnd(3)

    const items: Item[] = Array.from(
      { length: productCount },
      (_, itemIndex) => {
        const product = PRODUCTS[rnd(PRODUCTS.length)]

        return {
          id: `${id}-${itemIndex + 1}`,
          orderId: id,
          sku: product.sku,
          w: product.weight,
          dimensions: { ...product.dimensions },
        }
      },
    )

    const selectedBox = selectPackage(dept, items)

    const eligibleBoxes = BOXES.filter((box) =>
      box.departments.includes(dept),
    )

    let pkg =
      selectedBox?.id ??
      [...eligibleBoxes].sort(
        (a, b) =>
          b.dimensions.length * b.dimensions.width * b.dimensions.height -
          a.dimensions.length * a.dimensions.width * a.dimensions.height,
      )[0]?.id ??
      ''

    if (enabled.has('wrong_package') && chance(rate)) {
      const alternatives = eligibleBoxes.filter((box) => box.id !== pkg)

      if (alternatives.length > 0) {
        pkg = alternatives[rnd(alternatives.length)].id
        failures.push('wrong_package')
      }
    }

    const packageData = BOXES.find((box) => box.id === pkg)
    const packageDimensions =
      packageData?.dimensions ?? { length: 0, width: 0, height: 0 }

    const expectedWeight = calculateExpectedWeight(items, pkg)
    const weightRange = getWeightRange(expectedWeight, items.length)

    let actualWeight = expectedWeight

    // The department selects the eligible induction stations.
    // Each station is permanently associated with one wall.
    const eligibleStations = getStationsForDept(dept)
    const selectedStation =
      eligibleStations[rnd(eligibleStations.length)] ?? stations[0]

    if (!selectedStation) continue

    const selectedWall = walls.find(
      (wall) => wall.id === selectedStation.wall,
    )

    if (!selectedWall) continue

    let destinationWall = selectedWall
    let destinationChute = chooseChute(
      selectedWall,
      packageDimensions,
    )

    // Deliberate wrong-wall failure.
    if (enabled.has('wrong_wall') && chance(rate)) {
      const otherWalls = walls.filter((wall) => wall.dept !== dept)

      if (otherWalls.length > 0) {
        destinationWall = otherWalls[rnd(otherWalls.length)]
        failures.push('wrong_wall')
      }
    }

    if (
      !destinationChute ||
      destinationChute.wall !== destinationWall.id
    ) {
      destinationChute = chooseChute(
        destinationWall,
        packageDimensions,
      )
    }

    if (!destinationChute) {
      destinationChute = [...destinationWall.chutes].sort((a, b) => {
        const volume = (d: Dimensions) =>
          (d?.length ?? 0) * (d?.width ?? 0) * (d?.height ?? 0)

        return volume(b.dimensions!) - volume(a.dimensions!)
      })[0]
    }

    if (!destinationChute) continue

    const order: Order = {
      id,
      dept,
      expectedDept,
      stationId: selectedStation.id,
      pkg,
      wall: destinationWall.id,
      chute: destinationChute.chute,
      items,
      failures,
      expectedWeight,
      actualWeight,
      weightRange,
      packageDimensions,
    }

    orders.push(order)

    for (const original of items) {
      if (enabled.has('missing_item') && chance(rate * 0.5)) {
        failures.push('missing_item')
        order.failures = [...new Set(failures)]
        continue
      }

      const item = { ...original }

      if (enabled.has('weight_discrepancy') && chance(rate)) {
        item.w += chance(0.5) ? 60 : -60
        item.failure = 'weight_discrepancy'
        failures.push('weight_discrepancy')
        actualWeight += item.w - original.w
      }

      const targetWall = destinationWall.id
      let targetChute = destinationChute.chute

      if (enabled.has('item_misroute') && chance(rate)) {
        targetChute = differentNumber(targetChute, chutesPerWall)
        item.failure = 'item_misroute'
        failures.push('item_misroute')
      }

      item.wall = targetWall
      item.chute = targetChute

      const destination = getLocation(targetWall, targetChute)

      if (destination) destination.items.push(item)

      if (enabled.has('duplicate_scan') && chance(rate * 0.5)) {
        const duplicate: Item = {
          ...item,
          id: `${item.id}-DUP`,
          duplicateOf: item.id,
          failure: 'duplicate_scan',
        }

        destination?.items.push(duplicate)
        failures.push('duplicate_scan')
      }

      if (enabled.has('extra_item') && chance(rate * 0.35)) {
        const extra: Item = {
          id: `${id}-EXTRA-${rnd(9999)}`,
          orderId: id,
          w: 80 + rnd(320),
          wall: targetWall,
          chute: targetChute,
          failure: 'extra_item',
        }

        destination?.items.push(extra)
        failures.push('extra_item')
      }
    }

    order.actualWeight = actualWeight
    order.failures = [...new Set(failures)]
  }

  // Deliberately put an item from another order into this order's chute.
  if (enabled.has('mixed_order') && orders.length > 1) {
    for (const order of orders) {
      if (!chance(rate * 0.5)) continue

      const otherOrder = orders.find(
        (candidate) => candidate.id !== order.id,
      )

      const foreignItem = otherOrder?.items[0]
      if (!foreignItem) continue

      const destination = getLocation(order.wall, order.chute)

      destination?.items.push({
        ...foreignItem,
        id: `${foreignItem.id}-MIXED`,
        wall: order.wall,
        chute: order.chute,
        failure: 'mixed_order',
      })

      order.failures = [...new Set<FailureType>([...order.failures, 'mixed_order'])]
    }
  }

  return {
    orders,
    locations,
    walls,
    stations,
    chutes: locations.map((location) => location.items),
  }
}

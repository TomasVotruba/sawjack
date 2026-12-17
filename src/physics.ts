// Units: metres, kilograms, newtons, radians.
// World frame: x points to the stake, z to the right of it, origin in the trunk centre.
// Wood holds along the grain, so a column of fibres is gone once any cut crosses it.

export interface Tree {
  diameter: number
  height: number
  lean: number
  /** World heading of the lean, positive to the right */
  leanHeading: number
}

/** One pass of the chainsaw: a flat kerf going straight in from one side */
export interface Cut {
  /** World heading of the side where the saw enters, 0 is the stake side */
  side: number
  /** Where the saw enters the bark, above the ground */
  height: number
  /** Positive when the saw goes up into the tree */
  tilt: number
  /** Horizontal distance from the bark */
  depth: number
  /** Set when the bar goes through the trunk sideways and leaves wood at the bark */
  bore?: Bore
}

export interface Bore {
  /** Wood left between the bark and the kerf */
  start: number
  /** How far the tip got through the trunk */
  across: number
  /** Which way the bar goes in: 1 or -1 along the kerf */
  from: 1 | -1
}

export interface Work {
  cuts: Cut[]
  /** Cut the saw is in */
  active: number
  /** Cut the wedge is in */
  wedgeCut: number | null
  wedgeLift: number
}

/** Two cuts that met, so the wood between them fell out */
export interface Notch {
  upper: number
  lower: number
  opening: number
  /** Height where the cuts meet */
  apex: number
}

export type Status = 'standing' | 'pinched' | 'falling'
export type Cause = 'hinge' | 'torn' | 'noNotch' | 'noHinge' | 'split'

export interface Result {
  status: Status
  cause: Cause | null
  /** World heading of the fall */
  heading: number
  hingeThickness: number
  /** Share of the hinge strength used by the weight in the weakest direction, 1 falls */
  load: number
  /** The same towards the saw, PINCH_LOAD closes the cut on the bar */
  closing: number
  /** The trunk sits on a closed cut that has no notch */
  blocked: boolean
  notches: Notch[]
  /** Opening of the notch on the falling side, 0 without any */
  opening: number
  /** Front edge of the hinge along the heading */
  pivot: number
}

export const KERF = 0.01
export const PINCH_LOAD = 0.35
export const MAX_WEDGE_LIFT = 0.06
export const MAX_CUTS = 8
export const BAR_WIDTH = 0.09
/** Depth at which the wood guides the whole tip, so it cannot kick back */
export const TIP_BURIED = 0.05
/** From this angle only the lower half of the tip touches the wood */
export const SAFE_ENTRY = Math.PI / 12
const STRAIGHT = 0.06

const GRAVITY = 9.81
const GREEN_WOOD_DENSITY = 900
const BENDING_STRENGTH = 40e6
const SPLIT_HINGE_SHARE = 0.125
const GRID = 90
const DIRECTIONS = 120
/** Last bit of wood in the notch corner breaks off on its own */
const NOTCH_TOLERANCE = 0.02

interface Cell {
  x: number
  z: number
  /** Holding area */
  hold: number
  open: boolean
}

export const massCentreHeight = (tree: Tree): number => tree.height * 0.4

export function weight(tree: Tree): number {
  const trunk = Math.PI * (tree.diameter / 2) ** 2 * tree.height * 0.45
  return trunk * 1.25 * GREEN_WOOD_DENSITY * GRAVITY
}

/** Horizontal distance from the bark where the saw enters */
export const inward = (tree: Tree, cut: Cut, x: number, z: number): number =>
  tree.diameter / 2 - x * Math.cos(cut.side) - z * Math.sin(cut.side)

/** Distance along the kerf from the trunk centre, positive on the side where a bore starts */
const sideways = (cut: Cut, x: number, z: number): number =>
  (z * Math.cos(cut.side) - x * Math.sin(cut.side)) * (cut.bore?.from ?? 1)

/** How far inside the kerf a point is, negative outside of it */
function insideCut(tree: Tree, cut: Cut, x: number, z: number): number {
  const distance = inward(tree, cut, x, z)
  if (!cut.bore) return cut.depth - distance
  const { start, across } = cut.bore
  return Math.min(cut.depth - distance, distance - start, sideways(cut, x, z) - (tree.diameter / 2 - across))
}

export const isSevered = (tree: Tree, cut: Cut, x: number, z: number): boolean =>
  cut.depth > 0 && insideCut(tree, cut, x, z) > 0

/** Where a plunge cut ends, so the wanted hinge stays in front of it and the strap behind */
export function planBore(tree: Tree, cuts: Cut[], side: number, hinge: number, strap: number) {
  const facing = cuts.filter((cut) => !cut.bore && Math.abs(turn(cut.side, side + Math.PI)) < Math.PI / 4)
  const front = Math.max(0.08, tree.diameter - Math.max(0, ...facing.map(({ depth }) => depth)) - hinge)
  return { front, strap: Math.min(strap, front - 0.03) }
}

export const isBored = (tree: Tree, cut: Cut, strap: number): boolean =>
  cut.bore !== undefined && cut.bore.across >= tree.diameter && cut.bore.start <= strap + 1e-6

export type BoreStep = 'sawing' | 'kickback' | 'straighten'

/**
 * Push the bar through first, then saw back towards the strap.
 * Entry is the angle of the bar: the upper half of the tip must not touch the wood before it is buried.
 */
export function sawBore(
  tree: Tree, cut: Cut, plan: { front: number; strap: number }, step: number, entry: number,
): BoreStep {
  if (!cut.bore) return 'sawing'
  const buried = cut.bore.across >= TIP_BURIED
  if (!buried && entry < SAFE_ENTRY) return 'kickback'
  if (buried && cut.bore.across < tree.diameter && entry > STRAIGHT) return 'straighten'

  if (cut.depth === 0) {
    cut.depth = plan.front
    cut.bore.start = Math.max(plan.strap, plan.front - BAR_WIDTH)
  }
  const limit = buried ? tree.diameter : TIP_BURIED
  if (cut.bore.across < tree.diameter) cut.bore.across = Math.min(limit, cut.bore.across + step)
  else cut.bore.start = Math.max(plan.strap, cut.bore.start - step)
  return 'sawing'
}

export const planeHeight = (tree: Tree, cut: Cut, x: number, z: number): number =>
  cut.height + inward(tree, cut, x, z) * Math.tan(cut.tilt)

/** Cut that parts the tree from the stump */
export const mainCut = (work: Work): number => work.wedgeCut ?? work.active

/** Cut that made the back of the hinge: the plunge cut, if there is one */
export const hingeCut = (work: Work): Cut =>
  work.cuts.find(({ bore, depth }) => bore && depth > 0) ?? work.cuts[mainCut(work)]

/** Height at which the hinge breaks */
export function hingeHeight(work: Work): number {
  const cut = hingeCut(work)
  return cut.height + cut.depth * Math.tan(cut.tilt)
}

/** A wedge fits only behind the bar, in a roughly flat cut that is not a notch. */
export function canWedge(tree: Tree, work: Work, notches: Notch[]): boolean {
  const index = mainCut(work)
  const cut = work.cuts[index]
  return !cut.bore
    && cut.depth >= tree.diameter * 0.25
    && Math.abs(cut.tilt) < 0.2
    && !notches.some(({ upper, lower }) => upper === index || lower === index)
}

const turn = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from))

function disc(tree: Tree): { x: number; z: number }[] {
  const size = tree.diameter / GRID
  const points: { x: number; z: number }[] = []
  for (let i = 0; i < GRID; i++) {
    for (let j = 0; j < GRID; j++) {
      const x = (i + 0.5) * size - tree.diameter / 2
      const z = (j + 0.5) * size - tree.diameter / 2
      if (Math.hypot(x, z) <= tree.diameter / 2) points.push({ x, z })
    }
  }
  return points
}

export function findNotches(tree: Tree, cuts: Cut[]): Notch[] {
  const points = disc(tree)
  const notches: Notch[] = []
  cuts.forEach((a, i) => cuts.forEach((b, j) => {
    if (j <= i || a.bore || b.bore || a.depth === 0 || b.depth === 0 || Math.abs(turn(a.side, b.side)) > Math.PI / 4) return

    const side = a.side + turn(a.side, b.side) / 2
    const mouth = [Math.cos(side) * tree.diameter / 2, Math.sin(side) * tree.diameter / 2] as const
    const aOnTop = planeHeight(tree, a, ...mouth) > planeHeight(tree, b, ...mouth)
    const [upper, lower] = aOnTop ? [i, j] : [j, i]
    const opening = cuts[lower].tilt - cuts[upper].tilt
    if (opening < 0.17) return

    let smallest = Infinity
    let apex = 0
    let size = 0
    for (const { x, z } of points) {
      const bottom = planeHeight(tree, cuts[lower], x, z)
      const gap = planeHeight(tree, cuts[upper], x, z) - bottom
      if (gap < NOTCH_TOLERANCE) continue
      if (inward(tree, a, x, z) > a.depth || inward(tree, b, x, z) > b.depth) return
      size++
      if (gap < smallest) {
        smallest = gap
        apex = bottom
      }
    }
    if (size > 0) notches.push({ upper, lower, opening, apex })
  }))
  return notches
}

function readCells(tree: Tree, cuts: Cut[], notches: Notch[]): Cell[] {
  const size = tree.diameter / GRID
  return disc(tree).map(({ x, z }) => {
    let hold = size * size
    for (const cut of cuts) {
      if (cut.depth === 0) continue
      // cells on the edge of a cut count partly, so a thin hinge is measured well
      hold *= Math.min(1, Math.max(0, 0.5 - insideCut(tree, cut, x, z) / size))
    }
    const open = notches.some(({ upper, lower }) =>
      inward(tree, cuts[upper], x, z) < cuts[upper].depth && inward(tree, cuts[lower], x, z) < cuts[lower].depth)
    return { x, z, hold, open }
  })
}

/** Angle by which the wedge tips the tree over the hinge */
export function wedgeTilt(tree: Tree, work: Work, lift = work.wedgeLift): number {
  if (work.wedgeCut === null) return 0
  return lift / Math.max(tree.diameter / 4, work.cuts[work.wedgeCut].depth)
}

export function evaluate(tree: Tree, work: Work): Result {
  const radius = tree.diameter / 2
  const { cuts } = work
  const active = cuts[work.active]
  const notches = findNotches(tree, cuts)
  const cells = readCells(tree, cuts, notches)
  const holding = cells.filter(({ hold }) => hold > 0)
  const severed = cells.filter(({ hold }) => hold === 0)
  const area = holding.reduce((sum, { hold }) => sum + hold, 0)

  const reach = massCentreHeight(tree) * Math.sin(tree.lean)
  const mass = { x: reach * Math.cos(tree.leanHeading), z: reach * Math.sin(tree.leanHeading) }
  if (work.wedgeCut !== null) {
    const push = massCentreHeight(tree) * Math.sin(wedgeTilt(tree, work))
    mass.x -= push * Math.cos(cuts[work.wedgeCut].side)
    mass.z -= push * Math.sin(cuts[work.wedgeCut].side)
  }

  const result: Result = {
    status: 'standing', cause: null, heading: Math.atan2(mass.z, mass.x), hingeThickness: 0,
    load: 0, closing: 0, blocked: false, notches, opening: 0, pivot: 0,
  }

  // nothing holds the tree: it goes wherever its weight is
  if (area < Math.PI * radius ** 2 * 0.005) {
    return { ...result, status: 'falling', cause: 'noHinge', load: 1, pivot: radius }
  }

  const centre = {
    x: holding.reduce((sum, { x, hold }) => sum + x * hold, 0) / area,
    z: holding.reduce((sum, { z, hold }) => sum + z * hold, 0) / area,
  }
  const lever = { x: mass.x - centre.x, z: mass.z - centre.z }

  /** Weight against the bending strength of the hinge in one direction */
  const loadTowards = (heading: number): number => {
    const cos = Math.cos(heading)
    const sin = Math.sin(heading)
    if (lever.x * cos + lever.z * sin <= 0) return 0
    const strength = holding.reduce((sum, { x, z, hold }) =>
      sum + Math.abs((x - centre.x) * cos + (z - centre.z) * sin) * hold, 0) * BENDING_STRENGTH
    return (weight(tree) * (lever.x * cos + lever.z * sin)) / strength
  }
  const farthest = (list: Cell[], heading: number): number => list.reduce((most, { x, z }) =>
    Math.max(most, x * Math.cos(heading) + z * Math.sin(heading)), -Infinity)
  const shut = severed.filter(({ open }) => !open)
  const opened = severed.filter(({ open }) => open)
  /** The kerf on that side closes after a few millimetres and carries the trunk */
  const isBlocked = (heading: number): boolean => {
    const closed = farthest(shut, heading)
    return closed > farthest(holding, heading) + 0.02 && closed > farthest(opened, heading)
  }

  let best = { heading: 0, load: 0 }
  let stopped = 0
  for (let i = 0; i < DIRECTIONS; i++) {
    const heading = (i / DIRECTIONS) * Math.PI * 2
    const load = loadTowards(heading)
    if (load <= best.load) continue
    // a light load bends nothing, so the kerfs stay open
    if (load > PINCH_LOAD / 2 && isBlocked(heading)) stopped = Math.max(stopped, load)
    else best = { heading, load }
  }
  // the grid of directions is coarse, finish around the best one
  for (let span = Math.PI / DIRECTIONS; best.load > 0 && span > 0.002; span /= 2) {
    for (const heading of [best.heading - span, best.heading + span]) {
      const load = loadTowards(heading)
      if (load > best.load) best = { heading, load }
    }
  }

  const across = holding.map(({ x, z }) => z * Math.cos(best.heading) - x * Math.sin(best.heading))
  const width = Math.max(...across) - Math.min(...across) + tree.diameter / GRID
  result.hingeThickness = area / width
  result.load = best.load
  result.pivot = farthest(holding, best.heading)
  result.blocked = stopped > PINCH_LOAD && stopped > best.load

  const inNotch = notches.some(({ upper, lower }) => upper === work.active || lower === work.active)
  if (active.depth > 0 && !inNotch) result.closing = loadTowards(active.side)

  if (best.load < 1) {
    return { ...result, status: result.closing >= PINCH_LOAD ? 'pinched' : 'standing' }
  }

  const notch = notches.find(({ lower }) => Math.abs(turn(cuts[lower].side, best.heading)) < Math.PI / 3)
  const main = cuts[mainCut(work)]
  const fromBehind = Math.abs(turn(main.side, best.heading)) > Math.PI / 2 && Math.abs(main.tilt) < 0.35
  const weightHeading = Math.atan2(lever.z, lever.x)

  let control = notch ? Math.min(1, Math.max(0.3, notch.opening / (Math.PI / 3))) : 0.2
  if (notch) {
    const step = hingeHeight(work) - notch.apex
    if (step < -0.01 || step > tree.diameter * 0.2) control *= 0.6
  }

  const torn = Math.abs(turn(best.heading, weightHeading)) > 0.35 && loadTowards(weightHeading) >= 1
  let cause: Cause = notch ? 'hinge' : 'noNotch'
  if (fromBehind && result.hingeThickness > tree.diameter * SPLIT_HINGE_SHARE) cause = 'split'
  else if (notch && torn) cause = 'torn'

  // a poor hinge lets go early and the weight takes over
  const heading = torn
    ? weightHeading
    : best.heading + turn(best.heading, weightHeading) * 0.5 * (1 - control)
  return {
    ...result,
    status: 'falling',
    cause,
    heading: turn(0, heading),
    opening: notch?.opening ?? 0,
    pivot: farthest(holding, heading),
  }
}

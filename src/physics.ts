// Units: metres, kilograms, newtons, radians.
// Cut frame: x points where the notch faces, z to the right, origin in the trunk centre.

export interface Tree {
  diameter: number
  height: number
  lean: number
  /** World heading of the lean, positive to the right */
  leanHeading: number
}

export interface Cut {
  /** World heading the notch faces */
  aim: number
  /** Share of the diameter, 0-1 */
  notchDepth: number
  notchAngle: number
  /** Height of the back cut above the notch corner */
  backHeight: number
  /** How far the saw got from the back */
  backDepth: number
  /** Angle between the back cut and the notch line */
  backSkew: number
  wedgeLift: number
}

export type Status = 'standing' | 'pinched' | 'falling'
export type Cause = 'hinge' | 'torn' | 'noHinge' | 'split'

export interface Result {
  status: Status
  cause: Cause | null
  /** World heading of the fall */
  heading: number
  hingeThickness: number
  /** Tipping moment / hinge strength: 1 falls, PINCH_LOAD pinches */
  load: number
}

export const PINCH_LOAD = -0.35
export const MAX_WEDGE_LIFT = 0.06

const GRAVITY = 9.81
const GREEN_WOOD_DENSITY = 900
const BENDING_STRENGTH = 40e6
const SPLIT_HINGE_SHARE = 0.15
const STRIPS = 200

export const massCentreHeight = (tree: Tree): number => tree.height * 0.4

export function weight(tree: Tree): number {
  const trunk = Math.PI * (tree.diameter / 2) ** 2 * tree.height * 0.45
  return trunk * 1.25 * GREEN_WOOD_DENSITY * GRAVITY
}

export const notchLine = (tree: Tree, cut: Cut): number =>
  tree.diameter / 2 - cut.notchDepth * tree.diameter

export const backLine = (tree: Tree, cut: Cut, z: number): number =>
  -tree.diameter / 2 + cut.backDepth + z * Math.tan(cut.backSkew)

/** A wedge fits only behind the bar. */
export const canWedge = (tree: Tree, cut: Cut): boolean => cut.backDepth >= tree.diameter * 0.25

function measureHinge(tree: Tree, cut: Cut) {
  const radius = tree.diameter / 2
  const dz = tree.diameter / STRIPS
  let area = 0
  let right = 0
  let forward = 0
  let side = 0

  for (let i = 0; i < STRIPS; i++) {
    const z = -radius + (i + 0.5) * dz
    const edge = Math.sqrt(radius ** 2 - z ** 2)
    const width = Math.min(notchLine(tree, cut), edge) - Math.max(backLine(tree, cut, z), -edge)
    if (width <= 0) continue

    area += width * dz
    if (z > 0) right += width * dz
    forward += (width ** 2 / 4) * dz
    side += width * Math.abs(z) * dz
  }

  return {
    area,
    /** -1 all wood on the left, 1 all on the right */
    asymmetry: area > 0 ? (2 * right - area) / area : 0,
    forwardStrength: forward * BENDING_STRENGTH,
    sideStrength: side * BENDING_STRENGTH,
  }
}

/** How well the hinge steers: a narrow notch closes early, a misplaced back cut leaves poor fibres. */
function control(tree: Tree, cut: Cut): number {
  const notch = Math.min(1, Math.max(0.3, cut.notchAngle / (Math.PI / 3)))
  if (cut.backHeight < 0) return notch * 0.4
  return cut.backHeight > tree.diameter * 0.2 ? notch * 0.6 : notch
}

/** Angle by which the wedge tips the tree over the hinge */
export function wedgeTilt(tree: Tree, cut: Cut): number {
  const hingeX = (notchLine(tree, cut) + Math.min(notchLine(tree, cut), backLine(tree, cut, 0))) / 2
  return cut.wedgeLift / Math.max(tree.diameter / 4, hingeX + tree.diameter / 2)
}

export function evaluate(tree: Tree, cut: Cut): Result {
  const radius = tree.diameter / 2
  const hinge = measureHinge(tree, cut)
  const hingeThickness = Math.max(0, notchLine(tree, cut) - backLine(tree, cut, 0))
  const hingeX = notchLine(tree, cut) - hingeThickness / 2

  const leanReach = massCentreHeight(tree) * Math.sin(tree.lean)
  const leanAngle = tree.leanHeading - cut.aim
  const massX = leanReach * Math.cos(leanAngle) + massCentreHeight(tree) * Math.sin(wedgeTilt(tree, cut))
  const massZ = leanReach * Math.sin(leanAngle)

  const standing = { cause: null, heading: cut.aim, hingeThickness }

  // nothing holds the tree: it goes wherever its weight is
  if (hinge.area < Math.PI * radius ** 2 * 0.005) {
    const heading = cut.aim + Math.atan2(massZ, massX)
    return { status: 'falling', cause: 'noHinge', heading, hingeThickness, load: 1 }
  }

  const load = (weight(tree) * (massX - hingeX)) / hinge.forwardStrength
  if (load <= PINCH_LOAD) return { ...standing, status: 'pinched', load }
  if (load < 1) return { ...standing, status: 'standing', load }

  const sideLoad = (weight(tree) * massZ) / (hinge.sideStrength * control(tree, cut))
  if (Math.abs(sideLoad) >= 1) {
    const heading = cut.aim + Math.atan2(massZ, massX)
    return { status: 'falling', cause: 'torn', heading, hingeThickness, load }
  }

  // the thicker side of the hinge breaks last and pulls the tree to it
  const pull = hinge.asymmetry * (Math.PI / 5)
  const drift = sideLoad * (Math.PI / 7)
  const cause = hingeThickness > tree.diameter * SPLIT_HINGE_SHARE ? 'split' : 'hinge'
  return { status: 'falling', cause, heading: cut.aim + pull + drift, hingeThickness, load }
}

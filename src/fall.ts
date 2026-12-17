// Rigid trunk falling in the vertical plane of its heading: s is the distance along it, y is up.
import { type Cut, type Result, type Tree, massCentreHeight, notchLine, weight } from './physics'

export const CUT_HEIGHT = 0.6
/** Cuts and the barber chair split stay below this height */
export const SECTION_TOP = 2.4

const GRAVITY = 9.81
const STEP = 1 / 1000
const AIR = 0.5 * 1.2 * 0.6

interface Vec {
  s: number
  y: number
}

interface ContactPoint extends Vec {
  /** Half width of the branches around it, 0 for bare trunk */
  branches: number
  touched: boolean
}

export interface Fall {
  heading: number
  startAngle: number
  angle: number
  spin: number
  massStart: Vec
  mass: Vec
  velocity: Vec
  /** Null once the hinge broke */
  pivot: Vec | null
  resting: boolean
  /** Distances along the heading where the tree just hit the ground */
  impacts: number[]
  points: ContactPoint[]
  kilograms: number
  inertia: number
  releaseAngle: number
  hingeMoment: number
  stumpRadius: number
  stumpTop: number
  calm: number
  time: number
}

export const crownStart = (tree: Tree): number => tree.height * 0.28

export function branchLength(tree: Tree, y: number): number {
  const share = (y - crownStart(tree)) / (tree.height - crownStart(tree))
  return share < 0 ? 0 : tree.height * 0.15 * Math.max(0, 1 - share) ** 0.8 + 0.15
}

export function createFall(tree: Tree, cut: Cut, result: Result, startAngle = 0): Fall {
  const radius = tree.diameter / 2
  const split = result.cause === 'split'
  const lean = tree.lean * Math.cos(tree.leanHeading - result.heading)
  const leanShift = (y: number) => Math.max(0, y - SECTION_TOP) * Math.tan(lean)
  const massY = CUT_HEIGHT + massCentreHeight(tree)
  const massStart = { s: leanShift(massY), y: massY }
  const pivot = {
    s: notchLine(tree, cut) * Math.cos(cut.aim - result.heading),
    y: split ? SECTION_TOP : CUT_HEIGHT,
  }

  const point = (s: number, y: number, branches = 0): ContactPoint => ({ s, y, branches, touched: false })
  const points = [point(-radius, CUT_HEIGHT)]
  if (!split) {
    const lip = CUT_HEIGHT + cut.notchDepth * tree.diameter * Math.tan(cut.notchAngle)
    points.push(point(pivot.s, CUT_HEIGHT), point(radius, Math.min(lip, SECTION_TOP)))
  }
  for (let y = SECTION_TOP; y <= tree.height; y += 0.5) {
    points.push(point(radius * (1 - y / tree.height) + leanShift(y), y, branchLength(tree, y)))
  }

  const kilograms = weight(tree) / GRAVITY
  return {
    heading: result.heading,
    startAngle,
    angle: startAngle,
    spin: 0,
    massStart,
    mass: { ...massStart },
    velocity: { s: 0, y: 0 },
    pivot,
    resting: false,
    impacts: [],
    points,
    kilograms,
    inertia: kilograms * (tree.height * 0.25) ** 2,
    releaseAngle: { hinge: cut.notchAngle, split: 1.3, torn: 0.15, noHinge: 0.05 }[result.cause!],
    hingeMoment: Math.max(0, kilograms * GRAVITY * (massStart.s - pivot.s)) * 0.9,
    stumpRadius: radius,
    stumpTop: split ? SECTION_TOP : CUT_HEIGHT,
    calm: 0,
    time: 0,
  }
}

/** Offset from the centre of mass, rotated by the current angle */
function arm(fall: Fall, point: Vec): Vec {
  const s = point.s - fall.massStart.s
  const y = point.y - fall.massStart.y
  const sin = Math.sin(fall.angle)
  const cos = Math.cos(fall.angle)
  return { s: s * cos + y * sin, y: y * cos - s * sin }
}

function forces(fall: Fall): Vec & { torque: number } {
  const load = fall.kilograms * GRAVITY
  const total = { s: 0, y: -load, torque: 0 }
  const push = (at: Vec, s: number, y: number) => {
    total.s += s
    total.y += y
    total.torque += s * at.y - y * at.s
  }

  for (const point of fall.points) {
    const at = arm(fall, point)
    const s = fall.mass.s + at.s
    const y = fall.mass.y + at.y
    const vs = fall.velocity.s + fall.spin * at.y
    const vy = fall.velocity.y - fall.spin * at.s

    const drag = AIR * point.branches * 0.5 * Math.hypot(vs, vy)
    push(at, -drag * vs, -drag * vy)

    // trunk is hard, branches are a soft cushion that does not spring back
    const trunk = (depth: number) => {
      if (depth <= 0) return
      const normal = Math.max(0, (load / 0.012) * Math.min(depth, 0.3) - fall.kilograms * 14 * vy)
      push(at, -0.6 * normal * Math.max(-1, Math.min(1, vs / 0.2)), normal)
    }
    const onStump = Math.abs(s) < fall.stumpRadius && fall.stumpTop - y < 0.25
    trunk((onStump ? fall.stumpTop : 0) - y)

    const cushion = point.branches * 0.4 - y
    if (cushion > 0 && point.branches > 0) {
      const normal = Math.max(0, (load / 12) * cushion - fall.kilograms * 0.5 * vy)
      push(at, -0.5 * normal * Math.max(-1, Math.min(1, vs / 0.2)), normal)
      if (!point.touched) fall.impacts.push(s)
      point.touched = true
    }
  }
  return total
}

function step(fall: Fall): void {
  fall.time += STEP
  const force = forces(fall)

  if (fall.pivot) {
    const toMass = { s: fall.mass.s - fall.pivot.s, y: fall.mass.y - fall.pivot.y }
    const inertia = fall.inertia + fall.kilograms * (toMass.s ** 2 + toMass.y ** 2)
    // fibres give up gradually, so the tree creeps first and then goes
    let moment = force.torque + force.s * toMass.y - force.y * toMass.s
    moment -= fall.hingeMoment * Math.exp(-(fall.angle - fall.startAngle) / 0.08)
    if (fall.angle < fall.startAngle + 0.15) moment = Math.max(moment, fall.kilograms * GRAVITY * toMass.y * 0.03)
    fall.spin += (moment / inertia) * STEP
    fall.angle += fall.spin * STEP

    const start = arm(fall, fall.pivot)
    fall.mass = { s: fall.pivot.s - start.s, y: fall.pivot.y - start.y }
    fall.velocity = { s: -fall.spin * start.y, y: fall.spin * start.s }
    if (fall.angle >= fall.releaseAngle) fall.pivot = null
    return
  }

  fall.spin += (force.torque / fall.inertia) * STEP
  fall.velocity.s += (force.s / fall.kilograms) * STEP
  fall.velocity.y += (force.y / fall.kilograms) * STEP
  fall.angle += fall.spin * STEP
  fall.mass.s += fall.velocity.s * STEP
  fall.mass.y += fall.velocity.y * STEP

  const moving = Math.hypot(fall.velocity.s, fall.velocity.y) > 0.08 || Math.abs(fall.spin) > 0.02
  fall.calm = moving ? 0 : fall.calm + STEP
  fall.resting = fall.calm > 0.4 || fall.time > 25
}

export function advance(fall: Fall, seconds: number): void {
  fall.impacts = []
  for (let left = seconds; left > 0 && !fall.resting; left -= STEP) step(fall)
}

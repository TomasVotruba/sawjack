import * as THREE from 'three'

export const WEDGE_LENGTH = 0.24
const WEDGE_HEIGHT = 0.075
const HANDLE = 0.72
const ARM = 0.45

/** Seconds: lift the axe, swing it down, rest on the wedge, put it away */
const RAISE = 0.42
const SWING = 0.16
const REST = 0.12
const AWAY = 0.4
const HIT = RAISE + SWING

const RAISED = { arm: 0.7, wrist: 1.15 }

interface Pose {
  arm: number
  wrist: number
  /** 0 gone, 1 fully in place */
  shown: number
}

/** Golf swing: both angles are zero when the head meets the wedge, the wrist comes last. */
export function swingPose(time: number): Pose {
  if (time < RAISE) {
    const share = 1 - (1 - time / RAISE) ** 3
    return { arm: RAISED.arm * share, wrist: RAISED.wrist * share, shown: Math.min(1, time / 0.15) }
  }
  if (time < HIT) {
    const share = (time - RAISE) / SWING
    return { arm: RAISED.arm * (1 - share ** 1.7), wrist: RAISED.wrist * (1 - share ** 3), shown: 1 }
  }
  if (time < HIT + REST) {
    // steel bounces off the plastic
    const bounce = Math.sin(((time - HIT) / REST) * Math.PI)
    return { arm: 0.05 * bounce, wrist: 0.1 * bounce, shown: 1 }
  }
  const share = Math.min(1, (time - HIT - REST) / AWAY)
  const eased = share * share * (3 - 2 * share)
  return { arm: 0.4 * eased, wrist: 0.5 * eased, shown: 1 - Math.max(0, share - 0.5) * 2 }
}

function wedgeMesh(): THREE.Mesh {
  // thin end at x = 0, thick end behind it
  const side = new THREE.Shape()
  side.moveTo(0, 0)
  side.lineTo(-WEDGE_LENGTH, 0)
  side.lineTo(-WEDGE_LENGTH, WEDGE_HEIGHT)
  // ribs on the top keep it from sliding out
  for (let x = -WEDGE_LENGTH + 0.03; x < -0.03; x += 0.015) {
    const y = (-x / WEDGE_LENGTH) * WEDGE_HEIGHT
    side.lineTo(x, y)
    side.lineTo(x, y - 0.003)
  }
  side.lineTo(0, 0.002)
  const geometry = new THREE.ExtrudeGeometry(side, { depth: 0.07, bevelEnabled: false }).translate(0, 0, -0.035)
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xff7a12, roughness: 0.45 }))
}

/** Blunt side faces x, its middle is the origin; the handle goes up. */
function axeMesh(): THREE.Group {
  const outline = new THREE.Shape()
  outline.moveTo(0, -0.034)
  outline.lineTo(0, 0.034)
  outline.lineTo(-0.065, 0.03)
  outline.quadraticCurveTo(-0.12, 0.035, -0.175, 0.066)
  outline.quadraticCurveTo(-0.205, 0, -0.175, -0.075)
  outline.quadraticCurveTo(-0.12, -0.036, -0.065, -0.032)
  const geometry = new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -0.5)
  const position = geometry.getAttribute('position')
  const colors: number[] = []
  const paint = new THREE.Color(0xa3211b)
  const steel = new THREE.Color(0xd0d4d6)
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i)
    // thick at the eye, sharp at the edge
    const thickness = x > -0.07 ? 0.034 : Math.max(0.002, 0.034 * (1 - (-0.07 - x) / 0.115))
    position.setZ(i, position.getZ(i) * thickness)
    const color = x > -0.01 || x < -0.13 ? steel : paint
    colors.push(color.r, color.g, color.b)
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  const head = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: 0.45, roughness: 0.4, side: THREE.DoubleSide,
  }))

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.035, -0.045, 0),
    new THREE.Vector3(-0.035, 0.12, 0),
    new THREE.Vector3(-0.022, 0.36, 0),
    new THREE.Vector3(-0.045, 0.6, 0),
    new THREE.Vector3(-0.025, HANDLE, 0),
  ])
  const handle = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 40, 0.016, 10).scale(1, 1, 0.75),
    new THREE.MeshStandardMaterial({ color: 0xc9924f, roughness: 0.6 }),
  )
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.023, 14, 10), handle.material)
  knob.position.set(-0.025, HANDLE, 0)
  knob.scale.z = 0.8

  const axe = new THREE.Group()
  axe.add(head, handle, knob)
  return axe
}

/** Wedge in the back cut and the axe that drives it; x points where the notch faces. */
export class WedgeTool {
  readonly group = new THREE.Group()
  private readonly wedge = wedgeMesh()
  private readonly shoulder = new THREE.Group()
  private readonly wrist = new THREE.Group()
  private time: number | null = null
  private onHit: (() => void) | null = null
  private depth = 0
  private placed = 0

  constructor() {
    const axe = axeMesh()
    axe.position.y = -HANDLE
    this.wrist.position.y = -ARM
    this.wrist.add(axe)
    this.shoulder.add(this.wrist)
    this.group.add(this.wedge, this.shoulder)
    this.group.traverse((child) => {
      child.castShadow = true
    })
    this.reset()
  }

  reset(): void {
    this.time = null
    this.onHit = null
    this.depth = 0
    this.placed = 0
    this.wedge.visible = this.shoulder.visible = false
  }

  get striking(): boolean {
    return this.onHit !== null
  }

  strike(onHit: () => void): void {
    this.time = 0
    this.onHit = onHit
    this.wedge.visible = true
  }

  /** Mouth of the back cut in the notch frame, and how wide it is open there. */
  update(mouth: THREE.Vector3, opening: number, seconds: number): void {
    if (!this.wedge.visible) return
    // pushed in by hand first, then driven by the axe
    this.placed = Math.min(1, this.placed + seconds / 0.35)
    this.depth = Math.min(WEDGE_LENGTH * 0.96, (opening / WEDGE_HEIGHT) * WEDGE_LENGTH)
    const outside = 0.25 * (1 - this.placed) ** 3
    this.wedge.position.set(mouth.x + this.depth - outside, mouth.y, 0)

    if (this.time === null) return
    this.time += seconds
    if (this.time >= HIT && this.onHit) {
      // show the exact moment of contact, however long the frame was
      this.time = HIT
      const hit = this.onHit
      this.onHit = null
      hit()
    }

    const pose = swingPose(this.time)
    this.shoulder.visible = pose.shown > 0
    this.shoulder.position.set(
      this.wedge.position.x - WEDGE_LENGTH,
      mouth.y + WEDGE_HEIGHT / 2 + HANDLE + ARM,
      0,
    )
    // comes in and leaves from behind the tree feller
    this.shoulder.position.x -= (1 - pose.shown) * 0.5
    this.shoulder.scale.setScalar(Math.max(0.001, pose.shown))
    this.shoulder.rotation.z = -pose.arm
    this.wrist.rotation.z = -pose.wrist
    if (pose.shown === 0) this.time = null
  }
}

// Battery chainsaw in its natural pose: x to the bar tip, y up, z to the right. The bar lies at z = 0.
import * as THREE from 'three'
import { BAR_WIDTH } from './physics'

const CHAIN_HEIGHT = 0.009
const BAR_HALF = BAR_WIDTH / 2 - CHAIN_HEIGHT
const PITCH = 0.0125
const CHAIN_SPEED = 2.4

const plastic = (color: number, roughness = 0.55) => new THREE.MeshStandardMaterial({ color, roughness })
const orange = plastic(0xf06a12, 0.42)
const grey = plastic(0xd9d8d2)
const black = plastic(0x1d1e20, 0.75)
const dark = plastic(0x3a3c3f, 0.6)
const steel = new THREE.MeshStandardMaterial({ color: 0xd3d7da, metalness: 0.4, roughness: 0.35 })
const chainSteel = new THREE.MeshStandardMaterial({ color: 0x7d8286, metalness: 0.45, roughness: 0.4 })
const light = new THREE.MeshStandardMaterial({ color: 0x57e06a, emissive: 0x2fbf45, emissiveIntensity: 0.9 })

type Point = [x: number, y: number]

/** Side view with rounded corners */
function outline(points: Point[], radius: number): THREE.Shape {
  const shape = new THREE.Shape()
  points.forEach((corner, i) => {
    const before = points[(i + points.length - 1) % points.length]
    const after = points[(i + 1) % points.length]
    const towards = (to: Point): Point => {
      const length = Math.hypot(to[0] - corner[0], to[1] - corner[1])
      const share = Math.min(radius, length / 2) / length
      return [corner[0] + (to[0] - corner[0]) * share, corner[1] + (to[1] - corner[1]) * share]
    }
    const start = towards(before)
    if (i === 0) shape.moveTo(...start)
    else shape.lineTo(...start)
    shape.quadraticCurveTo(...corner, ...towards(after))
  })
  shape.closePath()
  return shape
}

/** Moulded part between two depths, with soft edges */
function moulded(
  points: Point[], from: number, to: number, material: THREE.Material, radius = 0.014, bevel = 0.006,
): THREE.Mesh {
  const geometry = new THREE.ExtrudeGeometry(outline(points, radius), {
    depth: to - from - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 6,
  }).translate(0, 0, from + bevel)
  return new THREE.Mesh(geometry, material)
}

function tube(points: [number, number, number][], radius: number, material: THREE.Material): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)), false, 'centripetal')
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 48, radius, 12), material)
}

function box(size: [number, number, number], at: [number, number, number], material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material)
  mesh.position.set(...at)
  return mesh
}

function disc(radius: number, height: number, at: [number, number, number], material: THREE.Material, sides = 24): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, sides).rotateX(Math.PI / 2), material)
  mesh.position.set(...at)
  return mesh
}

function label(text: string, width: number, height: number, color: string): THREE.Mesh {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = Math.round((512 * height) / width)
  const context = canvas.getContext('2d')!
  context.fillStyle = color
  context.font = `italic 800 ${canvas.height * 0.85}px system-ui, sans-serif`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(text, 256, canvas.height / 2, 500)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }),
  )
}

function powerhead(): THREE.Group {
  const group = new THREE.Group()

  // light base with the motor, orange cover above it
  group.add(
    moulded([[-0.3, -0.058], [-0.03, -0.058], [-0.004, -0.035], [-0.004, 0.03], [-0.3, 0.03]], -0.112, -0.006, grey),
    moulded([[-0.305, 0.022], [-0.006, 0.022], [-0.016, 0.052], [-0.07, 0.085], [-0.28, 0.092], [-0.305, 0.07]], -0.108, -0.002, orange),
    // seam between both shells
    box([0.285, 0.004, 0.1], [-0.155, 0.026, -0.058], dark),
  )

  // battery sits in the cover, with its latch and charge lights
  group.add(
    moulded([[-0.265, 0.06], [-0.105, 0.06], [-0.105, 0.112], [-0.122, 0.122], [-0.25, 0.122], [-0.265, 0.112]], -0.095, -0.018, dark, 0.008, 0.004),
    moulded([[-0.215, 0.118], [-0.155, 0.118], [-0.155, 0.128], [-0.215, 0.128]], -0.08, -0.033, orange, 0.004, 0.002),
  )
  for (let i = 0; i < 4; i++) group.add(box([0.007, 0.003, 0.005], [-0.14 + i * 0.011, 0.1225, -0.026], light))

  // cooling slots on the left
  for (let i = 0; i < 7; i++) {
    const slot = box([0.006, 0.042, 0.004], [-0.235 + i * 0.015, -0.014, -0.1115], black)
    slot.rotation.z = -0.3
    group.add(slot)
  }

  // sprocket cover on the right with its wing nut
  group.add(
    moulded([[-0.2, -0.05], [-0.02, -0.05], [-0.002, -0.03], [-0.002, 0.03], [-0.03, 0.046], [-0.17, 0.05], [-0.2, 0.03]], 0.006, 0.036, grey, 0.02, 0.005),
    disc(0.026, 0.008, [-0.085, 0, 0.039], dark),
    box([0.044, 0.01, 0.011], [-0.085, 0, 0.046], orange),
  )
  for (let i = 0; i < 4; i++) group.add(box([0.005, 0.034, 0.003], [-0.18 + i * 0.011, 0, 0.036], black))
  for (const x of [-0.275, -0.06]) group.add(disc(0.006, 0.004, [x, 0.052, -0.001], steel, 6))

  // rear handle with the trigger and its lock
  group.add(
    tube([[-0.285, 0.066, -0.056], [-0.345, 0.07, -0.056], [-0.425, 0.052, -0.056], [-0.458, 0.012, -0.056], [-0.445, -0.038, -0.056], [-0.385, -0.054, -0.056], [-0.285, -0.046, -0.056]], 0.0165, black),
    moulded([[-0.3, 0.052], [-0.36, 0.052], [-0.36, 0.09], [-0.3, 0.094]], -0.076, -0.036, orange, 0.01, 0.004),
    moulded([[-0.375, 0.052], [-0.345, 0.054], [-0.35, 0.026], [-0.362, 0.026]], -0.062, -0.05, dark, 0.006, 0.002),
    moulded([[-0.4, 0.07], [-0.365, 0.078], [-0.37, 0.088], [-0.398, 0.08]], -0.063, -0.049, dark, 0.005, 0.002),
  )

  // front handle goes around from the base on the left over the top
  group.add(
    tube([[-0.1, -0.048, -0.11], [-0.1, -0.03, -0.142], [-0.095, 0.06, -0.15], [-0.088, 0.135, -0.138], [-0.085, 0.158, -0.1], [-0.085, 0.16, -0.03], [-0.088, 0.145, 0.012], [-0.092, 0.07, 0.022], [-0.092, 0.035, 0.02]], 0.0125, black),
    box([0.03, 0.02, 0.024], [-0.1, -0.046, -0.11], dark),
  )

  // hand guard releases the chain brake
  const guard = moulded([[-0.115, 0], [0.018, 0], [0.028, 0.05], [0.012, 0.115], [-0.11, 0.115], [-0.128, 0.05]], -0.005, 0.005, black, 0.022, 0.002)
  guard.rotation.set(0, Math.PI / 2, 0)
  const tilted = new THREE.Group()
  tilted.add(guard)
  tilted.position.set(-0.032, 0.056, -0.098)
  tilted.rotation.z = -0.22
  group.add(tilted)

  // steel spikes bite into the bark
  const teeth = new THREE.Shape()
  teeth.moveTo(-0.012, -0.044)
  for (let i = 0; i < 5; i++) {
    const y = -0.044 + i * 0.0165
    teeth.lineTo(0.002, y)
    teeth.lineTo(0.021, y + 0.0105)
    teeth.lineTo(0.002, y + 0.0165)
  }
  teeth.lineTo(-0.012, 0.0385)
  const spikes = new THREE.ExtrudeGeometry(teeth, { depth: 0.003, bevelEnabled: false })
  for (const z of [-0.014, -0.04]) group.add(new THREE.Mesh(spikes.clone().translate(0, 0, z), steel))

  const right = label('SJ 220', 0.085, 0.022, '#1d1e20')
  right.position.set(-0.15, 0.056, -0.0015)
  const left = label('SAWJACK', 0.15, 0.028, '#ffffff')
  left.position.set(-0.17, 0.052, -0.1085)
  left.rotation.y = Math.PI
  group.add(right, left)
  return group
}

/** Edge of the bar: parallel rails that swell a little and end in a round nose */
export function barEdge(length: number, half: number): Point[] {
  const nose = half * 1.15
  const points: Point[] = []
  const rail = 24
  const belly = (share: number) => half * (0.93 + 0.07 * Math.sin(share * Math.PI))
  for (let i = 0; i <= rail; i++) {
    const share = i / rail
    points.push([share * (length - nose), -belly(share)])
  }
  for (let i = 1; i < 24; i++) {
    const angle = -Math.PI / 2 + (i / 24) * Math.PI
    points.push([length - nose + Math.cos(angle) * nose, Math.sin(angle) * belly(1)])
  }
  for (let i = rail; i >= 0; i--) points.push([(i / rail) * (length - nose), belly(i / rail)])
  return points
}

/** Guide bar with the chain, rebuilt when the trunk needs another length */
class GuideBar {
  readonly group = new THREE.Group()
  private links: THREE.InstancedMesh[] = []
  private path: { x: number; y: number; angle: number; at: number }[] = []
  private total = 0
  private moved = 0

  setLength(length: number): void {
    for (const child of this.group.children) if (child instanceof THREE.Mesh) child.geometry.dispose()
    for (const link of this.links) link.dispose()
    this.group.clear()

    const edge = barEdge(length, BAR_HALF)
    const shape = new THREE.Shape(edge.map(([x, y]) => new THREE.Vector2(x, y)))
    for (const x of [0.16, 0.27]) {
      if (x + 0.1 > length * 0.6) continue
      const hole = new THREE.Path()
      hole.absellipse(x, 0, 0.028, 0.008, 0, Math.PI * 2)
      shape.holes.push(hole)
    }
    const plate = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.0045, bevelEnabled: false }).translate(0, 0, -0.00225), steel,
    )
    const noseX = length - BAR_HALF * 1.15
    this.group.add(plate)
    for (const z of [-0.0026, 0.0026]) this.group.add(disc(0.011, 0.0008, [noseX, 0, z], chainSteel))
    for (const turned of [false, true]) {
      const name = label('SAWJACK', 0.13, 0.026, '#d9480f')
      name.position.set(length * 0.62, 0, turned ? -0.0024 : 0.0024)
      if (turned) name.rotation.y = Math.PI
      this.group.add(name)
    }

    this.path = []
    this.total = 0
    edge.forEach(([x, y], i) => {
      const next = edge[Math.min(i + 1, edge.length - 1)]
      const last = edge[Math.max(i - 1, 0)]
      if (i > 0) this.total += Math.hypot(x - last[0], y - last[1])
      this.path.push({ x, y, angle: Math.atan2(next[1] - last[1], next[0] - last[0]), at: this.total })
    })

    // a plain link between every two cutters
    const count = Math.floor(this.total / PITCH)
    const cutter = new THREE.Shape()
    cutter.moveTo(-0.0055, 0)
    cutter.lineTo(0.0055, 0)
    cutter.lineTo(0.0058, -0.0062)
    cutter.lineTo(0.003, -0.003)
    cutter.lineTo(0.0008, -CHAIN_HEIGHT + 0.0002)
    cutter.lineTo(-0.0055, -CHAIN_HEIGHT + 0.0016)
    const tooth = new THREE.ExtrudeGeometry(cutter, { depth: 0.0076, bevelEnabled: false }).translate(0, 0, -0.0038)
    const plain = new THREE.BoxGeometry(0.0115, 0.0048, 0.0062).translate(0, -0.0026, 0)
    this.links = [
      new THREE.InstancedMesh(tooth, steel, Math.ceil(count / 2)),
      new THREE.InstancedMesh(plain, chainSteel, Math.floor(count / 2)),
    ]
    for (const link of this.links) {
      link.frustumCulled = false
      this.group.add(link)
    }
    this.run(0)
  }

  /** Chain goes out along the top and comes back along the bottom, where it pulls into the wood. */
  run(seconds: number): void {
    const count = Math.floor(this.total / PITCH)
    const gap = this.total / count
    this.moved = (this.moved + seconds * CHAIN_SPEED) % this.total
    const matrix = new THREE.Matrix4()
    let segment = 0
    const placed = Array.from({ length: count }, (_, i) => (this.total * 2 - this.moved + i * gap) % this.total)
    placed.forEach((at, i) => {
      if (this.path[segment].at > at) segment = 0
      while (segment < this.path.length - 2 && this.path[segment + 1].at < at) segment++
      const a = this.path[segment]
      const b = this.path[segment + 1]
      const share = (at - a.at) / (b.at - a.at || 1)
      matrix.makeRotationZ(a.angle + (b.angle - a.angle) * share)
      matrix.setPosition(a.x + (b.x - a.x) * share, a.y + (b.y - a.y) * share, 0)
      this.links[i % 2].setMatrixAt(Math.floor(i / 2), matrix)
    })
    for (const link of this.links) link.instanceMatrix.needsUpdate = true
  }
}

export class Chainsaw {
  readonly group = new THREE.Group()
  running = false
  private readonly head = powerhead()
  private readonly bar = new GuideBar()
  private length = 0

  constructor() {
    this.group.add(this.head, this.bar.group)
  }

  /** Distance from the spikes to the tip of the chain */
  setLength(length: number): void {
    if (Math.abs(length - this.length) < 1e-6) return
    this.length = length
    this.bar.setLength(length - CHAIN_HEIGHT)
    this.group.traverse((child) => {
      child.castShadow = true
    })
  }

  update(seconds: number): void {
    if (this.running) this.bar.run(seconds)
    const shiver = this.running ? 0.0012 : 0
    this.head.position.set(0, Math.sin(performance.now() * 0.31) * shiver, Math.cos(performance.now() * 0.37) * shiver)
  }
}

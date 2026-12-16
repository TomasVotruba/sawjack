import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Dust } from './dust'
import { CUT_HEIGHT, type Fall, SECTION_TOP } from './fall'
import { type Cut, type Tree, backLine, notchLine, wedgeTilt } from './physics'
import { Splinters } from './splinters'
import { bark, wood } from './textures'
import { BARK_REPEAT, BARK_TILE, Crown, forest, rootFlare, upperTrunk } from './tree'
import { WedgeTool } from './wedge'

const KERF = 0.01
const SEGMENTS = 72
export const STAKE_DISTANCE = 14
const PANEL_WIDTH = 294

type Point = [x: number, z: number]
type Surface = (x: number) => number

const renderer = new THREE.WebGLRenderer({
  canvas: document.querySelector<HTMLCanvasElement>('#view')!, antialias: true,
})
renderer.shadowMap.enabled = true
const scene = new THREE.Scene()
scene.background = new THREE.Color(0xb9d3de)
scene.fog = new THREE.Fog(0xb9d3de, 40, 110)
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200)
const controls = new OrbitControls(camera, renderer.domElement)
controls.maxPolarAngle = Math.PI / 2 - 0.02
controls.maxDistance = 50

scene.add(new THREE.HemisphereLight(0xe6f2ff, 0x68704a, 1.8))
const sun = new THREE.DirectionalLight(0xfff0d0, 2.6)
sun.position.set(-15, 28, 18)
sun.shadow.mapSize.set(2048, 2048)
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, far: 90 })
sun.shadow.bias = -0.0005
sun.castShadow = true
scene.add(sun)

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(120, 48),
  new THREE.MeshStandardMaterial({ color: 0x74864c, roughness: 1 }),
)
ground.rotation.x = -Math.PI / 2
ground.receiveShadow = true
scene.add(ground)

const stake = new THREE.Mesh(
  new THREE.CylinderGeometry(0.08, 0.08, 2.4),
  new THREE.MeshStandardMaterial({ color: 0xe0401c }),
)
stake.position.set(STAKE_DISTANCE, 1.2, 0)
stake.castShadow = true
scene.add(stake)

scene.add(forest())

/** Rotated so that local x is the notch direction */
const stump = new THREE.Group()
const trunk = new THREE.Group()
const section = new THREE.Group()
const upper = new THREE.Group()
const saw = new THREE.Group()
const roots = new THREE.Group()
const splinters = new Splinters()
const dust = new Dust()
const wedge = new WedgeTool()
let crown: Crown | null = null
/** Wedge lift as shown: springs to the real one after each hit, so the tree shivers */
let lift = 0
let liftSpeed = 0
let shake = 0
trunk.add(section, upper)
scene.add(stump, trunk, roots, splinters.mesh, dust.points, wedge.group)

const bar = new THREE.Mesh(
  new THREE.BoxGeometry(0.09, 0.007, 1),
  new THREE.MeshStandardMaterial({ color: 0x9aa0a3, metalness: 0.6, roughness: 0.4 }),
)
const body = new THREE.Mesh(
  new THREE.BoxGeometry(0.2, 0.2, 0.36), new THREE.MeshStandardMaterial({ color: 0xe4571b }),
)
const handle = new THREE.Mesh(
  new THREE.TorusGeometry(0.12, 0.014, 8, 20), new THREE.MeshStandardMaterial({ color: 0x222222 }),
)
saw.add(bar, body, handle)

/** Keep the part of the polygon where distance() is not negative. */
function clip(polygon: Point[], distance: (point: Point) => number): Point[] {
  return polygon.flatMap((point, i) => {
    const next = polygon[(i + 1) % polygon.length]
    const a = distance(point)
    const b = distance(next)
    const kept: Point[] = a >= 0 ? [point] : []
    if (a >= 0 !== b >= 0) {
      const t = a / (a - b)
      kept.push([point[0] + (next[0] - point[0]) * t, point[1] + (next[1] - point[1]) * t])
    }
    return kept
  })
}

/** Vertical block of wood; turn keeps its bark in place when the notch direction changes */
function prism(polygon: Point[], radius: number, turn: number, bottom: Surface, top: Surface): THREE.Group {
  const group = new THREE.Group()
  if (polygon.length < 3) return group

  const outside = { positions: [] as number[], uvs: [] as number[], normals: [] as number[] }
  const inside = { positions: [] as number[], uvs: [] as number[], normals: null }
  const cutFace = (surface: Surface, ...points: Point[]) => {
    for (const [x, z] of points) {
      inside.positions.push(x, surface(x), z)
      inside.uvs.push(0.5 + x / radius / 2, 0.5 + z / radius / 2)
    }
  }
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]
    const corners = [[a, bottom], [a, top], [b, bottom], [b, bottom], [a, top], [b, top]] as const
    // both ends of a straight cut lie on the bark too, its middle does not
    if (Math.hypot(a[0] + b[0], a[1] + b[1]) / 2 > radius * 0.998) {
      const start = Math.atan2(a[1], a[0])
      const step = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])
      for (const [point, surface] of corners) {
        const y = surface(point[0])
        const angle = start + turn + (point === b ? step : 0)
        outside.positions.push(point[0], y, point[1])
        outside.uvs.push((angle / Math.PI / 2) * BARK_REPEAT, y / BARK_TILE)
        outside.normals.push(point[0] / radius, 0, point[1] / radius)
      }
    } else {
      for (const [point, surface] of corners) cutFace(surface, point)
    }
    if (i === 0 || i === polygon.length - 1) return
    cutFace(top, polygon[0], b, a)
    cutFace(bottom, polygon[0], a, b)
  })

  for (const [{ positions, uvs, normals }, material] of [[outside, bark], [inside, wood]] as const) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    if (normals) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    else geometry.computeVertexNormals()
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  return group
}

function clear(group: THREE.Group): void {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) child.geometry.dispose()
  })
  group.clear()
}

export function drawTree(tree: Tree): void {
  clear(upper)
  clear(roots)
  splinters.clear()
  dust.clear()
  wedge.reset()
  lift = liftSpeed = shake = 0
  if (crown) {
    scene.remove(crown.mesh)
    crown.mesh.dispose()
  }
  crown = new Crown(tree)
  scene.add(crown.mesh)
  roots.add(rootFlare(tree))
  upper.add(upperTrunk(tree))

  upper.position.y = SECTION_TOP
  const axis = new THREE.Vector3(Math.sin(tree.leanHeading), 0, -Math.cos(tree.leanHeading))
  upper.quaternion.setFromAxisAngle(axis, tree.lean)
  trunk.position.set(0, 0, 0)
  trunk.quaternion.identity()
  trunk.updateMatrixWorld()
  crown.follow(upper.matrixWorld, 0)
}

export function drawCuts(tree: Tree, cut: Cut, notched: boolean, sawing: boolean, split = false): void {
  clear(stump)
  clear(section)
  stump.rotation.y = section.rotation.y = -cut.aim

  const radius = tree.diameter / 2
  const circle = Array.from({ length: SEGMENTS }, (_, i): Point => {
    const angle = (i / SEGMENTS) * Math.PI * 2
    return [Math.cos(angle) * radius, Math.sin(angle) * radius]
  })
  const notchX = notched ? notchLine(tree, cut) : radius * 2
  const slope = Math.tan(cut.notchAngle)
  const backY = CUT_HEIGHT + cut.backHeight
  const hingeY = Math.max(CUT_HEIGHT, backY) + KERF / 2
  const flat = (y: number): Surface => () => y

  const front = clip(circle, ([x]) => x - notchX)
  const rest = clip(circle, ([x]) => notchX - x)
  const back = clip(rest, ([x, z]) => backLine(tree, cut, z) - x)
  const hinge = clip(rest, ([x, z]) => x - backLine(tree, cut, z))

  const block = (polygon: Point[], bottom: Surface, top: Surface) => prism(polygon, radius, cut.aim, bottom, top)
  stump.add(
    block(front, flat(0), flat(CUT_HEIGHT)),
    block(hinge, flat(0), flat(hingeY)),
    block(back, flat(0), flat(backY)),
  )
  section.add(block(back, flat(backY + KERF), flat(SECTION_TOP)))
  // a split trunk leaves the wood in front of the back cut standing on the stump
  const slab = split ? stump : section
  slab.add(
    block(front, (x) => CUT_HEIGHT + (x - notchX) * slope, flat(SECTION_TOP)),
    block(hinge, flat(hingeY), flat(SECTION_TOP)),
  )

  // aim arrow on the ground
  const arrow = new THREE.ArrowHelper(
    new THREE.Vector3(1, 0, 0), new THREE.Vector3(radius + 0.2, 0.05, 0), 3, 0xffd23f, 0.5, 0.3,
  )
  stump.add(arrow)

  if (!sawing) return
  const barLength = tree.diameter + 0.15
  bar.scale.z = barLength
  bar.position.x = -0.045
  body.position.set(-0.045, 0.03, -barLength / 2 - 0.18)
  handle.position.set(-0.045, 0.14, -barLength / 2 - 0.14)
  saw.position.set(backLine(tree, cut, 0), backY + KERF / 2, 0)
  saw.rotation.y = cut.backSkew
  stump.add(saw)
}

/** Fibres over the hinge, or along the whole split */
export function startTearing(tree: Tree, cut: Cut, split: boolean): void {
  const radius = tree.diameter / 2
  const top = Math.max(CUT_HEIGHT, CUT_HEIGHT + cut.backHeight)
  splinters.start(() => {
    let x = 0
    let z = 0
    // hinge may be gone, so do not search forever
    for (let i = 0; i < 200; i++) {
      z = (Math.random() * 2 - 1) * radius
      const from = backLine(tree, cut, z)
      x = split ? from : from + Math.random() * (notchLine(tree, cut) - from)
      if (Math.hypot(x, z) < radius * 0.97) break
    }
    const y = split ? top + Math.random() * (SECTION_TOP - top) : top
    return new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), -cut.aim)
  }, split ? 0.5 : 0.3)
}

export const isStriking = (): boolean => wedge.striking

export function strikeWedge(onHit: () => void): void {
  wedge.strike(() => {
    shake = 1
    onHit()
  })
}

/** Angle the trunk has right now, the fall continues from it */
export const shownTilt = (tree: Tree, cut: Cut): number => Math.max(0, wedgeTilt(tree, { ...cut, wedgeLift: lift }))

export function showWedge(tree: Tree, cut: Cut, standing: boolean, seconds: number): void {
  wedge.group.rotation.y = -cut.aim
  const mouth = new THREE.Vector3(-tree.diameter / 2, CUT_HEIGHT + cut.backHeight, 0)
  wedge.update(mouth, KERF + lift, seconds)

  const settled = Math.abs(cut.wedgeLift - lift) < 1e-5 && Math.abs(liftSpeed) < 1e-4
  if (!standing || cut.wedgeLift === 0 || seconds === 0) return
  if (settled) {
    lift = cut.wedgeLift
    liftSpeed = 0
  }
  for (let i = 0; i < 10; i++) {
    liftSpeed += ((cut.wedgeLift - lift) * 900 - liftSpeed * 14) * (seconds / 10)
    lift += liftSpeed * (seconds / 10)
  }

  const x = notchLine(tree, cut)
  const pivot = new THREE.Vector3(Math.cos(cut.aim) * x, CUT_HEIGHT, Math.sin(cut.aim) * x)
  trunk.quaternion.setFromAxisAngle(new THREE.Vector3(Math.sin(cut.aim), 0, -Math.cos(cut.aim)), shownTilt(tree, cut))
  trunk.position.copy(pivot).sub(pivot.clone().applyQuaternion(trunk.quaternion))
  trunk.updateMatrixWorld()
  if (!settled) crown?.follow(upper.matrixWorld, seconds)
}

export function showFall(fall: Fall, aim: number, seconds: number): void {
  // the wedge tipped the trunk towards the notch, so turn to the fall heading gradually
  const turn = Math.atan2(Math.sin(fall.heading - aim), Math.cos(fall.heading - aim))
  const heading = aim + turn * THREE.MathUtils.smoothstep(fall.angle, fall.startAngle, fall.startAngle + 0.35)
  const along = new THREE.Vector3(Math.cos(heading), 0, Math.sin(heading))
  trunk.quaternion.setFromAxisAngle(new THREE.Vector3(along.z, 0, -along.x), fall.angle)
  const start = along.clone().multiplyScalar(fall.massStart.s).setY(fall.massStart.y).applyQuaternion(trunk.quaternion)
  trunk.position.copy(along).multiplyScalar(fall.mass.s).setY(fall.mass.y).sub(start)
  trunk.updateMatrixWorld()
  crown?.follow(upper.matrixWorld, seconds)
  splinters.pull(trunk)
  for (const s of fall.impacts) dust.puff(along.x * s, along.z * s, 14)
}

/** From the right side of the cut, so both the notch and the back cut are visible */
export function viewCut(aim: number): void {
  camera.position.set(0.5, 1.5, 3.2).applyAxisAngle(new THREE.Vector3(0, 1, 0), -aim)
  controls.target.set(0, 0.8, 0)
  controls.enabled = true
  flight = null
}

/** Close on the hinge first, so the tearing is visible */
export function viewHinge(aim: number): void {
  flyTo(new THREE.Vector3(-1.5, 1.45, 1.3), new THREE.Vector3(0.1, 0.8, 0), aim, 1.2)
}

export function viewFall(heading: number): void {
  flyTo(new THREE.Vector3(-9, 6.5, 21), new THREE.Vector3(6, 3.5, 0), heading, 2)
}

let flight: { from: THREE.Vector3[]; to: THREE.Vector3[]; seconds: number; done: number } | null = null

function flyTo(position: THREE.Vector3, target: THREE.Vector3, heading: number, seconds: number): void {
  const up = new THREE.Vector3(0, 1, 0)
  flight = {
    from: [camera.position.clone(), controls.target.clone()],
    to: [position.applyAxisAngle(up, -heading), target.applyAxisAngle(up, -heading)],
    seconds,
    done: 0,
  }
  controls.enabled = false
}

function fly(seconds: number): void {
  if (!flight) return
  flight.done = Math.min(1, flight.done + seconds / flight.seconds)
  const share = THREE.MathUtils.smoothstep(flight.done, 0, 1)
  camera.position.lerpVectors(flight.from[0], flight.to[0], share)
  controls.target.lerpVectors(flight.from[1], flight.to[1], share)
  if (flight.done < 1) return
  flight = null
  controls.enabled = true
}

export function render(seconds: number): void {
  fly(seconds)
  dust.update(seconds)
  const { clientWidth: width, clientHeight: height } = renderer.domElement
  const ratio = Math.min(devicePixelRatio, 2)
  if (renderer.domElement.width !== Math.floor(width * ratio) || renderer.domElement.height !== Math.floor(height * ratio)) {
    renderer.setPixelRatio(ratio)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    // centre the tree in the part the panel does not cover
    if (width > 700) camera.setViewOffset(width, height, -PANEL_WIDTH / 2, 0, width, height)
    else camera.clearViewOffset()
    camera.updateProjectionMatrix()
  }
  controls.update()
  const still = camera.position.clone()
  if (shake > 0.01) {
    shake *= Math.exp(-12 * seconds)
    camera.position.y += Math.sin(performance.now() / 9) * 0.012 * shake
  }
  renderer.render(scene, camera)
  camera.position.copy(still)
}

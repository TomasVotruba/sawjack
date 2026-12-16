import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { type Cut, type Tree, backLine, notchLine } from './physics'

const CUT_HEIGHT = 0.6
const SECTION_TOP = CUT_HEIGHT + 1.4
const KERF = 0.01
const SEGMENTS = 72
export const STAKE_DISTANCE = 14

type Point = [x: number, z: number]
type Surface = (x: number) => number

const bark = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 1, side: THREE.DoubleSide })
const wood = new THREE.MeshStandardMaterial({ color: 0xe2bd80, roughness: 0.9, side: THREE.DoubleSide })
const needles = new THREE.MeshStandardMaterial({ color: 0x2f5d34, roughness: 1, flatShading: true })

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

for (let i = 0; i < 70; i++) {
  const angle = i * 2.4
  const distance = 34 + (i % 9) * 5
  const height = 11 + (i % 5) * 2
  const tree = new THREE.Mesh(new THREE.ConeGeometry(2.6, height, 7), needles)
  tree.position.set(Math.cos(angle) * distance, height / 2, Math.sin(angle) * distance)
  scene.add(tree)
}

/** Rotated so that local x is the notch direction */
const stump = new THREE.Group()
const trunk = new THREE.Group()
const section = new THREE.Group()
const crown = new THREE.Group()
const saw = new THREE.Group()
trunk.add(section, crown)
scene.add(stump, trunk)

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

function prism(polygon: Point[], radius: number, bottom: Surface, top: Surface): THREE.Group {
  const group = new THREE.Group()
  if (polygon.length < 3) return group

  const outside: number[] = []
  const inside: number[] = []
  const at = ([x, z]: Point, surface: Surface) => [x, surface(x), z]
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]
    const onBark = [a, b].every(([x, z]) => Math.hypot(x, z) > radius * 0.998)
    ;(onBark ? outside : inside).push(
      ...at(a, bottom), ...at(a, top), ...at(b, bottom),
      ...at(b, bottom), ...at(a, top), ...at(b, top),
    )
    if (i === 0 || i === polygon.length - 1) return
    inside.push(...at(polygon[0], top), ...at(b, top), ...at(a, top))
    inside.push(...at(polygon[0], bottom), ...at(a, bottom), ...at(b, bottom))
  })

  for (const [positions, material] of [[outside, bark], [inside, wood]] as const) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.computeVertexNormals()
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
  clear(crown)
  const radius = tree.diameter / 2
  const length = tree.height - SECTION_TOP
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, y: number) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.y = y
    mesh.castShadow = true
    crown.add(mesh)
  }

  // sunk a bit, so the lean does not open a gap
  add(new THREE.CylinderGeometry(0.03, radius, length + 0.15, 40), bark, length / 2 - 0.075)
  for (let i = 0; i < 6; i++) {
    const share = i / 6
    const size = tree.height * 0.13 * (1 - share * 0.75)
    add(new THREE.ConeGeometry(size, tree.height * 0.2, 11), needles, length * (0.38 + share * 0.56))
  }

  crown.position.y = SECTION_TOP
  const axis = new THREE.Vector3(Math.sin(tree.leanHeading), 0, -Math.cos(tree.leanHeading))
  crown.quaternion.setFromAxisAngle(axis, tree.lean)
}

export function drawCuts(tree: Tree, cut: Cut, notched: boolean, sawing: boolean): void {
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

  stump.add(
    prism(front, radius, flat(0), flat(CUT_HEIGHT)),
    prism(hinge, radius, flat(0), flat(hingeY)),
    prism(back, radius, flat(0), flat(backY)),
  )
  section.add(
    prism(front, radius, (x) => CUT_HEIGHT + (x - notchX) * slope, flat(SECTION_TOP)),
    prism(hinge, radius, flat(hingeY), flat(SECTION_TOP)),
    prism(back, radius, flat(backY + KERF), flat(SECTION_TOP)),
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

/** Tip the trunk over the hinge. */
export function tipTrunk(tree: Tree, cut: Cut, heading: number, angle: number): void {
  const x = Math.min(notchLine(tree, cut), tree.diameter / 2)
  const pivot = new THREE.Vector3(Math.cos(cut.aim) * x, CUT_HEIGHT, Math.sin(cut.aim) * x)
  const axis = new THREE.Vector3(Math.sin(heading), 0, -Math.cos(heading))
  trunk.quaternion.setFromAxisAngle(axis, angle)
  trunk.position.copy(pivot).sub(pivot.clone().applyQuaternion(trunk.quaternion))
}

/** Tip angle at which the trunk rests on the ground */
export const restAngle = (tree: Tree): number =>
  Math.PI / 2 + Math.asin(CUT_HEIGHT / tree.height) - tree.lean * 0.5

/** From the right side of the cut, so both the notch and the back cut are visible */
export function viewCut(aim: number): void {
  camera.position.set(0.5, 1.5, 3.2).applyAxisAngle(new THREE.Vector3(0, 1, 0), -aim)
  controls.target.set(0, 0.8, 0)
}

export function viewFall(): void {
  camera.position.set(-15, 10, 20)
  controls.target.set(4, 4, 0)
}

export function render(): void {
  const { clientWidth: width, clientHeight: height } = renderer.domElement
  const ratio = Math.min(devicePixelRatio, 2)
  if (renderer.domElement.width !== Math.floor(width * ratio) || renderer.domElement.height !== Math.floor(height * ratio)) {
    renderer.setPixelRatio(ratio)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  controls.update()
  renderer.render(scene, camera)
}

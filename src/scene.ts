import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Dust } from './dust'
import { type Fall, SECTION_TOP } from './fall'
import { type Cut, type Notch, type Tree, type Work,
  BAR_WIDTH, KERF, hingeCut, hingeHeight, inward, isSevered, planeHeight, wedgeTilt,
} from './physics'
import { Chainsaw } from './saw'
import { Sawdust } from './sawdust'
import { Section } from './section'
import { Splinters } from './splinters'
import { Crown, forest, rootFlare, upperTrunk } from './tree'
import { WedgeTool } from './wedge'

export const STAKE_DISTANCE = 14
const PANEL_WIDTH = 294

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

const trunk = new THREE.Group()
const section = new Section()
const upper = new THREE.Group()
const saw = new THREE.Group()
const roots = new THREE.Group()
const splinters = new Splinters()
const dust = new Dust()
const sawdust = new Sawdust()
const wedge = new WedgeTool()
let crown: Crown | null = null
/** Wedge lift as shown: springs to the real one after each hit, so the tree shivers */
let lift = 0
let liftSpeed = 0
let shake = 0
trunk.add(section.groups.trunk, upper)
scene.add(section.groups.stump, section.groups.piece, saw, trunk, roots, splinters.mesh, dust.points, sawdust.mesh, wedge.group)

const chainsaw = new Chainsaw()
saw.add(chainsaw.group)

/** Where the saw will go at the chosen depth */
const plan = new THREE.Mesh(
  new THREE.BufferGeometry(),
  new THREE.MeshBasicMaterial({
    color: 0xff5a1f, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false,
  }),
)
scene.add(plan)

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
  sawdust.clear()
  wedge.reset()
  lift = liftSpeed = shake = 0
  kick = Infinity
  if (crown) {
    scene.remove(crown.mesh)
    crown.mesh.dispose()
  }
  crown = new Crown(tree)
  scene.add(crown.mesh)
  section.setTree(tree)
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

export function drawWork(tree: Tree, work: Work, notches: Notch[], planned: Cut, entry: number, sawing: boolean, split = false): void {
  section.draw(work, notches, split)
  saw.visible = plan.visible = sawing
  if (sawing) drawSaw(tree, work.cuts[work.active], planned, entry)
}

export function dropNotch(index: number, cut: Cut): void {
  section.dropPiece(index, cut)
}

const vertical = new THREE.Vector3(0, 1, 0)
const sawHome = { position: new THREE.Vector3(), yaw: 0, out: new THREE.Vector3(), turn: 1 }
const kerf = { exit: new THREE.Vector3(), out: sawHome.out, mouth: () => new THREE.Vector3() }
let kick = Infinity
const KICK_SECONDS = 1.3

/** Throw the saw out of the trunk, back at the operator. */
export function kickBack(): void {
  kick = 0
  shake = 4
}

export const isKicking = (): boolean => kick < KICK_SECONDS

function moveKick(seconds: number): void {
  if (!isKicking()) return
  kick += seconds
  // out in a blink, then the operator brings it back
  const back = THREE.MathUtils.smoothstep(kick, 0.35, KICK_SECONDS)
  const thrown = Math.min(1, kick / 0.1) * (1 - back)
  saw.position.copy(sawHome.position).addScaledVector(sawHome.out, 0.45 * thrown)
  saw.position.y += 0.28 * thrown
  saw.rotation.y = sawHome.yaw + sawHome.turn * 0.8 * thrown
  saw.rotation.x = sawHome.turn * -0.5 * thrown
}

function drawSaw(tree: Tree, cut: Cut, planned: Cut, entry: number): void {
  const radius = tree.diameter / 2
  const barLength = tree.diameter + 0.15
  let forward = cut.depth
  let along = 0
  if (cut.bore) {
    // tip first through the trunk, then back towards the strap
    const started = cut.depth > 0
    forward = started ? Math.min(cut.depth, cut.bore.start + BAR_WIDTH) : planned.depth
    along = (radius - cut.bore.across + barLength / 2) * cut.bore.from
    engineSide = -cut.bore.from
  }
  // engine on the near side, where the chips come out
  if (cut.depth === 0 && !cut.bore) {
    const along = -Math.sin(cut.side + Math.PI) * camera.position.x + Math.cos(cut.side + Math.PI) * camera.position.z
    engineSide = along > 0 ? 1 : -1
  }
  const reach = radius - forward
  const x = Math.cos(cut.side) * reach - Math.sin(cut.side) * along
  const z = Math.sin(cut.side) * reach + Math.cos(cut.side) * along
  saw.position.set(x, planeHeight(tree, cut, x, z), z)
  // local x goes into the tree along the bar plane
  saw.rotation.set(0, -(cut.side + Math.PI), cut.tilt, 'YZX')
  sawHome.out.set(Math.sin(cut.side), 0, -Math.cos(cut.side)).multiplyScalar(engineSide)
  if (cut.bore) {
    // swing the engine to the strap side around the tip
    const angle = entry * cut.bore.from
    const arm = sawHome.out.clone().multiplyScalar(barLength / 2)
    saw.position.sub(arm).add(arm.clone().applyAxisAngle(vertical, angle))
    saw.rotation.y += angle
    sawHome.turn = cut.bore.from
  }
  sawHome.position.copy(saw.position)

  // the chain runs back along the bottom of the bar and drops the chips where it leaves the bark
  const onBark = (distance: number, towardsEngine: number): THREE.Vector3 => {
    const inside = radius - distance
    const point = new THREE.Vector3(Math.cos(cut.side) * inside, 0, Math.sin(cut.side) * inside)
      .addScaledVector(sawHome.out, towardsEngine * Math.sqrt(Math.max(0, radius ** 2 - inside ** 2)) * 1.02)
    return point.setY(planeHeight(tree, cut, point.x, point.z))
  }
  const opened = cut.bore?.start ?? 0
  kerf.exit.copy(onBark(forward - 0.01, 1))
  kerf.mouth = () => onBark(opened + Math.random() * Math.max(0, forward - opened), cut.bore || Math.random() < 0.6 ? 1 : -1)
  sawHome.yaw = saw.rotation.y

  chainsaw.setLength(barLength)
  // lies on its side: bottom of the bar goes into the wood, the handle is away from it
  chainsaw.group.position.set(-BAR_WIDTH / 2, 0, (engineSide * barLength) / 2)
  chainsaw.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 0, -engineSide), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, engineSide, 0),
  ))

  // planned kerf sticks out of the bark a bit, so it is visible all around
  const wide = radius * 1.18
  const positions: number[] = []
  const rim = Array.from({ length: 73 }, (_, i) => {
    const angle = (i / 72) * Math.PI * 2
    const across = Math.sin(angle) * wide
    const forward = Math.max(
      planned.bore ? planned.bore.start - radius : -wide,
      Math.min(Math.cos(angle) * wide, planned.depth - radius),
    )
    const px = -Math.cos(cut.side) * forward - Math.sin(cut.side) * across
    const pz = -Math.sin(cut.side) * forward + Math.cos(cut.side) * across
    return [px, cut.height + inward(tree, cut, px, pz) * Math.tan(cut.tilt), pz]
  })
  for (let i = 1; i < 72; i++) positions.push(...rim[0], ...rim[i], ...rim[i + 1])
  plan.geometry.dispose()
  plan.geometry = new THREE.BufferGeometry()
  plan.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
}

let engineSide = 1

/** Fibres over the hinge, or along the whole split */
export function startTearing(tree: Tree, work: Work, split: boolean): void {
  const radius = tree.diameter / 2
  const height = hingeHeight(work)
  const main = hingeCut(work)
  splinters.start(() => {
    let x = 0
    let z = 0
    // hinge may be gone, so do not search forever
    for (let i = 0; i < 400; i++) {
      x = (Math.random() * 2 - 1) * radius
      z = (Math.random() * 2 - 1) * radius
      if (split) {
        const step = inward(tree, main, x, z) - main.depth
        x += Math.cos(main.side) * step
        z += Math.sin(main.side) * step
      }
      if (Math.hypot(x, z) > radius * 0.97) continue
      if (split || !work.cuts.some((cut) => isSevered(tree, cut, x, z))) break
    }
    return new THREE.Vector3(x, split ? height + Math.random() * (SECTION_TOP - height) : height, z)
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
export const shownTilt = (tree: Tree, work: Work): number => Math.max(0, wedgeTilt(tree, work, lift))

export function showWedge(tree: Tree, work: Work, standing: boolean, seconds: number): void {
  const cut = work.cuts[work.wedgeCut ?? work.active]
  wedge.group.rotation.y = -(cut.side + Math.PI)
  wedge.update(new THREE.Vector3(-tree.diameter / 2, cut.height - KERF / 2, 0), KERF + lift, seconds)

  if (!standing || work.wedgeCut === null || seconds === 0) return
  const settled = Math.abs(work.wedgeLift - lift) < 1e-5 && Math.abs(liftSpeed) < 1e-4
  if (settled) {
    lift = work.wedgeLift
    liftSpeed = 0
  }
  for (let i = 0; i < 10; i++) {
    liftSpeed += ((work.wedgeLift - lift) * 900 - liftSpeed * 14) * (seconds / 10)
    lift += liftSpeed * (seconds / 10)
  }

  const along = new THREE.Vector3(-Math.cos(cut.side), 0, -Math.sin(cut.side))
  const pivot = along.clone().multiplyScalar(cut.depth - tree.diameter / 2).setY(hingeHeight(work))
  trunk.quaternion.setFromAxisAngle(new THREE.Vector3(along.z, 0, -along.x), shownTilt(tree, work))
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

/** From the right of the stake direction */
export function viewCut(): void {
  camera.position.set(0.5, 1.5, 3.2)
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

export function runSaw(running: boolean): void {
  chainsaw.running = running
}

export function render(seconds: number): void {
  fly(seconds)
  chainsaw.update(seconds)
  if (chainsaw.running) sawdust.emit(kerf, seconds)
  sawdust.update(seconds)
  dust.update(seconds)
  section.update(seconds)
  moveKick(seconds)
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

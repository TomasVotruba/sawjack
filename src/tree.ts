import * as THREE from 'three'
import { CUT_HEIGHT, SECTION_TOP, branchLength, crownStart } from './fall'
import type { Tree } from './physics'
import { bark, foliage, seeded, wood } from './textures'

/** Metres of trunk covered by one bark tile */
export const BARK_TILE = 1.5
export const BARK_REPEAT = 2

/** Closed skin around the y axis, radius depends on the height and the angle */
function skin(radius: (y: number, angle: number) => number, from: number, to: number, rows: number): THREE.BufferGeometry {
  const columns = 72
  const positions: number[] = []
  const uvs: number[] = []
  const index: number[] = []
  for (let row = 0; row <= rows; row++) {
    const y = from + ((to - from) * row) / rows
    for (let column = 0; column <= columns; column++) {
      const angle = (column / columns) * Math.PI * 2
      const r = radius(y, angle)
      positions.push(Math.cos(angle) * r, y, Math.sin(angle) * r)
      uvs.push((column / columns) * BARK_REPEAT, y / BARK_TILE)
      if (row === rows || column === columns) continue
      const a = row * (columns + 1) + column
      const up = a + columns + 1
      index.push(a, up, a + 1, a + 1, up, up + 1)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

function shadowed(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

export function rootFlare(tree: Tree): THREE.Mesh {
  const radius = tree.diameter / 2
  const top = CUT_HEIGHT * 0.75
  const random = seeded(tree.height)
  const roots = Array.from({ length: 6 }, (_, i) => ({ angle: ((i + random() * 0.6) / 6) * Math.PI * 2, size: 0.5 + random() * 0.7 }))
  return shadowed(skin((y, angle) => {
    const rise = Math.max(0, 1 - y / top) ** 2.4
    const root = roots.reduce((sum, { angle: at, size }) => sum + size * Math.exp(-((Math.sin((angle - at) / 2) * 5.5) ** 2)), 0)
    return radius * (1.002 + rise * (0.18 + root))
  }, -0.05, top, 16), bark)
}

/** Trunk above the cut section, origin at the section top */
export function upperTrunk(tree: Tree): THREE.Group {
  const group = new THREE.Group()
  const radius = tree.diameter / 2
  const length = tree.height - SECTION_TOP
  const random = seeded(tree.height)
  const phase = random() * 6
  const geometry = skin((y, angle) => {
    const share = Math.max(0, y) / length
    const bumps = 1 + Math.min(1, y) * 0.025 * Math.sin(angle * 3 + y * 1.3 + phase) * Math.sign(Math.max(0, y))
    return Math.max(0.012, radius * (1 - share) * bumps)
  }, -0.12, length, 90)
  // line the bark up with the cut section below
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) + SECTION_TOP / BARK_TILE)
  group.add(shadowed(geometry, bark))

  const cap = new THREE.CircleGeometry(radius * 0.98, 48).rotateX(Math.PI / 2)
  group.add(shadowed(cap, wood))

  // dead branch stubs below the crown
  const stub = new THREE.CylinderGeometry(0.006, 0.022, 1, 6).translate(0, 0.5, 0)
  for (let y = 0.5; y < crownStart(tree) - SECTION_TOP + 1; y += 0.16 + random() * 0.3) {
    const angle = random() * Math.PI * 2
    const direction = new THREE.Vector3(Math.cos(angle), -0.15 + random() * 0.3, Math.sin(angle)).normalize()
    const mesh = shadowed(stub, bark)
    mesh.position.copy(direction).multiplyScalar(radius * (1 - y / length) * 0.9).setY(y)
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction)
    mesh.scale.set(1, radius + 0.1 + random() * 0.7, 1)
    group.add(mesh)
  }
  return group
}

/** One branch along x, one metre long: a drooping roof plus a hanging curtain */
function branchGeometry(): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const index: number[] = []
  const steps = 5
  const bend = (x: number) => -0.2 * x * x + 0.06 * x
  const strip = (edge: (x: number, side: number) => [number, number], sides: [number, number], v: [number, number]) => {
    const first = positions.length / 3
    for (let i = 0; i <= steps; i++) {
      const x = i / steps
      sides.forEach((side, k) => {
        const [y, z] = edge(x, side)
        positions.push(x, y, z)
        normals.push(0.25, 0.9, side * 0.35)
        uvs.push(x, v[k])
      })
      if (i === steps) continue
      const a = first + i * 2
      index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
    }
  }
  const roof = (x: number, side: number): [number, number] => [bend(x) - Math.abs(side) * 0.09, side * 0.3]
  strip(roof, [0, 1], [0.5, 1])
  strip(roof, [-1, 0], [0, 0.5])
  strip((x, side) => [bend(x) + side * 0.16, 0], [-1, 1], [0, 1])

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(index)
  return geometry
}

const branch = branchGeometry()

interface Branch {
  base: THREE.Vector3
  direction: THREE.Vector3
  length: number
  /** World position in the previous frame, to bend against the air */
  last: THREE.Vector3 | null
}

/** Whorls of branches, positions relative to the tree base */
function growBranches(tree: Tree, spacing: number): Branch[] {
  const random = seeded(tree.height + tree.diameter)
  const branches: Branch[] = []
  for (let y = crownStart(tree); y < tree.height - 0.1; y += spacing * (0.7 + random() * 0.5)) {
    const share = (y - crownStart(tree)) / (tree.height - crownStart(tree))
    const count = 6 + Math.floor(random() * 3)
    const turn = random() * 6
    for (let i = 0; i < count; i++) {
      const angle = turn + ((i + random() * 0.5) / count) * Math.PI * 2
      // old branches hang, young ones point up
      const rise = -0.3 + share * 1.1 + (random() - 0.5) * 0.25
      branches.push({
        base: new THREE.Vector3(0, y + (random() - 0.5) * 0.2, 0),
        direction: new THREE.Vector3(Math.cos(angle), rise, Math.sin(angle)).normalize(),
        length: branchLength(tree, y) * (0.75 + random() * 0.35),
        last: null,
      })
    }
  }
  return branches
}

const up = new THREE.Vector3(0, 1, 0)
const matrix = new THREE.Matrix4()
const across = new THREE.Vector3()
const top = new THREE.Vector3()

function place(mesh: THREE.InstancedMesh, i: number, base: THREE.Vector3, direction: THREE.Vector3, length: number): void {
  across.crossVectors(direction, up)
  if (across.lengthSq() < 1e-4) across.set(0, 0, 1)
  across.normalize()
  top.crossVectors(across, direction)
  matrix.makeBasis(direction, top, across).scale(new THREE.Vector3(length, length, length)).setPosition(base)
  mesh.setMatrixAt(i, matrix)
}

function tint(mesh: THREE.InstancedMesh, random: () => number): void {
  const color = new THREE.Color()
  for (let i = 0; i < mesh.count; i++) {
    mesh.setColorAt(i, color.setHSL(0.22 + random() * 0.08, 0.25, 0.72 + random() * 0.28))
  }
}

export class Crown {
  readonly mesh: THREE.InstancedMesh
  private readonly branches: Branch[]

  constructor(tree: Tree) {
    this.branches = growBranches(tree, 0.36)
    this.mesh = new THREE.InstancedMesh(branch, foliage, this.branches.length)
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    tint(this.mesh, seeded(tree.height))
  }

  /** Follow the trunk, bend against the air and lie flat on the ground. */
  follow(trunk: THREE.Matrix4, seconds: number): void {
    const base = new THREE.Vector3()
    const direction = new THREE.Vector3()
    const speed = new THREE.Vector3()
    this.branches.forEach((item, i) => {
      base.copy(item.base).setY(item.base.y - SECTION_TOP).applyMatrix4(trunk)
      direction.copy(item.direction).transformDirection(trunk)
      if (item.last && seconds > 0) {
        speed.copy(base).sub(item.last).divideScalar(seconds).clampLength(0, 14)
        direction.addScaledVector(speed, -0.045).normalize()
      }
      item.last = (item.last ?? new THREE.Vector3()).copy(base)

      const lowest = (0.12 - Math.max(0.12, base.y)) / item.length
      if (direction.y < lowest) {
        const flat = Math.hypot(direction.x, direction.z) || 1
        const stretch = Math.sqrt(Math.max(0, 1 - lowest * lowest)) / flat
        direction.set(direction.x * stretch, lowest, direction.z * stretch)
      }
      place(this.mesh, i, base.setY(Math.max(0.12, base.y)), direction, item.length)
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

/** Forest in the background, never moves */
export function forest(): THREE.Group {
  const random = seeded(0.9)
  const group = new THREE.Group()
  const trees = Array.from({ length: 60 }, (_, i) => {
    const angle = i * 2.4
    const distance = 34 + (i % 9) * 5 + random() * 3
    return {
      tree: { diameter: 0.5, height: 14 + random() * 10, lean: 0, leanHeading: 0 },
      x: Math.cos(angle) * distance,
      z: Math.sin(angle) * distance,
    }
  })
  const grown = trees.flatMap(({ tree, x, z }) => growBranches(tree, 0.8).map((item) => ({ ...item, x, z })))
  const crowns = new THREE.InstancedMesh(branch, foliage, grown.length)
  grown.forEach(({ base, direction, length, x, z }, i) => {
    place(crowns, i, base.set(x, base.y, z), direction, length * 1.15)
  })
  tint(crowns, random)

  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.03, 0.28, 1, 10).translate(0, 0.5, 0), bark, trees.length)
  trees.forEach(({ tree, x, z }, i) => {
    trunks.setMatrixAt(i, matrix.makeScale(1, tree.height, 1).setPosition(x, 0, z))
  })
  group.add(crowns, trunks)
  return group
}

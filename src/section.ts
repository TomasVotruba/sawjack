import * as THREE from 'three'
import { SECTION_TOP } from './fall'
import { type Cut, type Notch, type Tree, type Work, KERF, MAX_CUTS, hingeHeight, mainCut } from './physics'
import { bark, wood } from './textures'
import { BARK_REPEAT, BARK_TILE } from './tree'

const SEGMENTS = 72
const MAX_NOTCHES = 4

type Point = [x: number, z: number]
type Surface = (x: number, z: number) => number

/** Drops everything the saw took away, and the wood that belongs to another part */
const CARVE = /* glsl */ `
varying vec3 vWood;
uniform vec4 uCuts[${MAX_CUTS}];
uniform float uDepths[${MAX_CUTS}];
uniform vec3 uBores[${MAX_CUTS}];
uniform int uCutCount;
uniform int uMainCut;
uniform vec2 uNotches[${MAX_NOTCHES}];
uniform int uNotchCount;
uniform int uPiece;
uniform float uHinge;
uniform float uRadius;
uniform bool uSplit;
uniform int uPart;
uniform bool uCap;

float inwardAt(int i) { return uRadius - dot(vWood.xz, uCuts[i].xy); }
bool covers(int i) {
  float distance = inwardAt(i);
  float sideways = dot(vWood.zx, uCuts[i].xy * vec2(1.0, -1.0)) * uBores[i].z;
  return distance < uDepths[i] && distance > uBores[i].x && sideways > uBores[i].y;
}
float planeAt(int i) { return uCuts[i].z + inwardAt(i) * uCuts[i].w; }
bool inNotch(int n) {
  int top = int(uNotches[n].x);
  int bottom = int(uNotches[n].y);
  return covers(top) && covers(bottom) && vWood.y < planeAt(top) && vWood.y > planeAt(bottom);
}

void carve() {
  bool severed = false;
  float part = uSplit ? ${SECTION_TOP.toFixed(2)} : uHinge;
  for (int i = 0; i < uCutCount; i++) {
    if (!covers(i)) continue;
    severed = true;
    if (abs(vWood.y - planeAt(i)) < ${(KERF / 2 - 0.0004).toFixed(5)}) discard;
    part = planeAt(i);
  }
  if (uCutCount > 0 && covers(uMainCut)) part = planeAt(uMainCut);

  if (uPart == 2) {
    if (uPiece < 0 || !inNotch(uPiece)) discard;
    return;
  }
  for (int n = 0; n < uNotchCount; n++) if (inNotch(n)) discard;
  if (uCap && severed) discard;
  if (uPart == 0 ? vWood.y > part : vWood.y < part) discard;
}
`

type Part = 'stump' | 'trunk' | 'piece'
const PARTS: Part[] = ['stump', 'trunk', 'piece']

const shared = {
  uCuts: { value: Array.from({ length: MAX_CUTS }, () => new THREE.Vector4()) },
  uDepths: { value: new Array<number>(MAX_CUTS).fill(0) },
  /** Wood left at the bark, sideways limit, side of the bar */
  uBores: { value: Array.from({ length: MAX_CUTS }, () => new THREE.Vector3()) },
  uCutCount: { value: 0 },
  uMainCut: { value: 0 },
  uNotches: { value: Array.from({ length: MAX_NOTCHES }, () => new THREE.Vector2()) },
  uNotchCount: { value: 0 },
  uPiece: { value: -1 },
  uHinge: { value: 0 },
  uRadius: { value: 0.25 },
  uSplit: { value: false },
}

function carved<T extends THREE.Material>(material: T, part: Part, cap = false): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { uPart: { value: PARTS.indexOf(part) }, uCap: { value: cap } })
    shader.vertexShader = `varying vec3 vWood;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWood = position;')
    shader.fragmentShader = `${CARVE}\n${shader.fragmentShader}`
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\ncarve();')
  }
  return material
}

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

function geometryOf(positions: number[], uvs: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.computeVertexNormals()
  return geometry
}

/** Part of the trunk within reach of the saw, as stump, trunk and the piece that fell out of a notch */
export class Section {
  readonly groups: Record<Part, THREE.Group> = {
    stump: new THREE.Group(), trunk: new THREE.Group(), piece: new THREE.Group(),
  }
  private readonly shells: Record<Part, THREE.Mesh>
  private readonly faces: Record<Part, THREE.Mesh>
  private readonly caps: Record<'stump' | 'trunk', THREE.Mesh>
  private dropTime = Infinity
  private dropSide = 0
  private dropFrom = 0
  private radius = 0

  constructor() {
    const mesh = (part: Part, base: THREE.Material, cap = false) => {
      const made = new THREE.Mesh(new THREE.BufferGeometry(), carved(base.clone(), part, cap))
      made.customDepthMaterial = carved(
        new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), part, cap,
      )
      made.castShadow = made.receiveShadow = true
      this.groups[part].add(made)
      return made
    }
    this.shells = { stump: mesh('stump', bark), trunk: mesh('trunk', bark), piece: mesh('piece', bark) }
    this.faces = { stump: mesh('stump', wood), trunk: mesh('trunk', wood), piece: mesh('piece', wood) }
    this.caps = { stump: mesh('stump', wood, true), trunk: mesh('trunk', wood, true) }
  }

  setTree(tree: Tree): void {
    this.radius = tree.diameter / 2
    shared.uRadius.value = this.radius
    this.shells.stump.geometry.dispose()
    const shell = new THREE.CylinderGeometry(this.radius, this.radius, SECTION_TOP, SEGMENTS, 1, true)
      .translate(0, SECTION_TOP / 2, 0)
    // same bark mapping as the trunk above and the roots below
    const position = shell.getAttribute('position')
    const uv = shell.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) {
      const column = i % (SEGMENTS + 1)
      // cylinder starts at z and goes to x, the trunk starts at x and goes to z
      uv.setXY(i, (0.25 - column / SEGMENTS) * BARK_REPEAT, position.getY(i) / BARK_TILE)
    }
    for (const part of PARTS) this.shells[part].geometry = shell
    this.clearPiece()
  }

  clearPiece(): void {
    this.dropTime = Infinity
    this.groups.piece.visible = false
    shared.uPiece.value = -1
  }

  private disc(): Point[] {
    return Array.from({ length: SEGMENTS }, (_, i): Point => {
      const angle = (i / SEGMENTS) * Math.PI * 2
      return [Math.cos(angle) * this.radius * 0.999, Math.sin(angle) * this.radius * 0.999]
    })
  }

  /** Flat wood faces along both sides of each kerf, and the walls where it ends in the wood */
  private cutFaces(cuts: Cut[], wallOffset: number): THREE.BufferGeometry {
    const positions: number[] = []
    const uvs: number[] = []
    const add = (surface: Surface, ...points: Point[]) => {
      for (const [x, z] of points) {
        positions.push(x, surface(x, z), z)
        uvs.push(0.5 + x / this.radius / 2, 0.5 + z / this.radius / 2)
      }
    }
    for (const cut of cuts) {
      if (cut.depth === 0) continue
      const cos = Math.cos(cut.side)
      const sin = Math.sin(cut.side)
      const inward = (x: number, z: number) => this.radius - x * cos - z * sin
      let polygon = clip(this.disc(), ([x, z]) => cut.depth - inward(x, z))
      if (cut.bore) {
        const { start, across, from } = cut.bore
        polygon = clip(polygon, ([x, z]) => inward(x, z) - start)
        polygon = clip(polygon, ([x, z]) => (z * cos - x * sin) * from - (this.radius - across))
      }
      if (polygon.length < 3) continue
      for (const offset of [-KERF / 2, KERF / 2]) {
        const surface: Surface = (x, z) => cut.height + inward(x, z) * Math.tan(cut.tilt) + offset
        for (let i = 1; i < polygon.length - 1; i++) {
          // faces look away from the wood they belong to
          const pair = offset < 0 ? [polygon[i + 1], polygon[i]] : [polygon[i], polygon[i + 1]]
          add(surface, polygon[0], ...pair)
        }
      }

      const low: Surface = () => 0
      const high: Surface = () => SECTION_TOP
      polygon.forEach((from, i) => {
        const to = polygon[(i + 1) % polygon.length]
        const length = Math.hypot(to[0] - from[0], to[1] - from[1])
        // edges along the bark need no wall
        if (length < 1e-5 || Math.hypot(from[0] + to[0], from[1] + to[1]) / 2 > this.radius * 0.997) return
        const out: Point = [((to[1] - from[1]) / length) * wallOffset, ((from[0] - to[0]) / length) * wallOffset]
        const a: Point = [from[0] + out[0], from[1] + out[1]]
        const b: Point = [to[0] + out[0], to[1] + out[1]]
        add(low, a)
        add(high, a)
        add(low, b)
        add(low, b)
        add(high, a)
        add(high, b)
      })
    }
    return geometryOf(positions, uvs)
  }

  private cap(heights: number[]): THREE.BufferGeometry {
    const positions: number[] = []
    const uvs: number[] = []
    const disc = this.disc()
    for (const height of heights) {
      for (let i = 1; i < disc.length - 1; i++) {
        for (const [x, z] of [disc[0], disc[i + 1], disc[i]]) {
          positions.push(x, height, z)
          uvs.push(0.5 + x / this.radius / 2, 0.5 + z / this.radius / 2)
        }
      }
    }
    return geometryOf(positions, uvs)
  }

  draw(work: Work, notches: Notch[], split: boolean): void {
    work.cuts.forEach(({ side, height, tilt, depth, bore }, i) => {
      shared.uCuts.value[i].set(Math.cos(side), Math.sin(side), height, Math.tan(tilt))
      shared.uDepths.value[i] = depth
      if (bore) shared.uBores.value[i].set(bore.start, this.radius - bore.across, bore.from)
      else shared.uBores.value[i].set(-1, -10, 1)
    })
    shared.uCutCount.value = work.cuts.length
    shared.uMainCut.value = mainCut(work)
    const shown = notches.slice(0, MAX_NOTCHES)
    shown.forEach(({ upper, lower }, i) => shared.uNotches.value[i].set(upper, lower))
    shared.uNotchCount.value = shown.length
    const hinge = hingeHeight(work)
    shared.uHinge.value = hinge
    shared.uSplit.value = split

    for (const part of PARTS) {
      this.faces[part].geometry.dispose()
      this.faces[part].geometry = this.cutFaces(work.cuts, part === 'stump' ? 0.0005 : -0.0005)
    }
    for (const part of ['stump', 'trunk'] as const) this.caps[part].geometry.dispose()
    this.caps.stump.geometry = this.cap([(split ? SECTION_TOP : hinge) - 0.001])
    this.caps.trunk.geometry = this.cap([hinge + 0.001])
  }

  /** Let the wood of a fresh notch slide out and drop in front of the tree. */
  dropPiece(index: number, cut: Cut): void {
    shared.uPiece.value = index
    this.groups.piece.visible = true
    this.dropTime = 0
    this.dropSide = cut.side
    this.dropFrom = cut.height
  }

  update(seconds: number): void {
    if (this.dropTime > 2) return
    this.dropTime += seconds
    const slide = Math.min(1, this.dropTime / 0.45)
    const air = Math.max(0, this.dropTime - 0.45)
    const out = this.radius * 1.2 * slide * slide + Math.min(air, 0.45) * 0.9
    const floor = this.dropFrom - 0.005
    const down = Math.min(floor, 4.9 * air * air)
    // tips over the edge and lands flat again
    const spin = -Math.sin(Math.min(1, down / floor) * Math.PI) * 0.6

    const centre = new THREE.Vector3(Math.cos(this.dropSide), 0, Math.sin(this.dropSide))
    const pivot = centre.clone().multiplyScalar(this.radius * 0.8).setY(this.dropFrom + 0.05)
    const piece = this.groups.piece
    piece.quaternion.setFromAxisAngle(new THREE.Vector3(-centre.z, 0, centre.x), spin)
    piece.position.copy(pivot).sub(pivot.clone().applyQuaternion(piece.quaternion))
      .addScaledVector(centre, out).setY(piece.position.y - down)
  }
}

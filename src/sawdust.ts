import * as THREE from 'three'

const COUNT = 3600
const PER_SECOND = 460
const GRAVITY = 9.81
/** Size of one spot of the pile */
const SPOT = 0.05

interface Chip {
  position: THREE.Vector3
  speed: THREE.Vector3
  turn: THREE.Euler
  spin: THREE.Vector3
  size: number
}

export interface Kerf {
  /** Where the bar leaves the bark on the engine side */
  exit: THREE.Vector3
  /** Towards the engine, the chain drags the chips this way */
  out: THREE.Vector3
  /** Random point of the open cut line on the bark */
  mouth: () => THREE.Vector3
}

/** Wood chips thrown out of the kerf, they stay on the ground in a pile */
export class Sawdust {
  readonly mesh: THREE.InstancedMesh
  private readonly flying = new Map<number, Chip>()
  private readonly pile = new Map<string, number>()
  private next = 0
  private owed = 0

  constructor() {
    const flake = new THREE.BoxGeometry(0.009, 0.0022, 0.0055)
    this.mesh = new THREE.InstancedMesh(flake, new THREE.MeshStandardMaterial({ roughness: 1 }), COUNT)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
    const color = new THREE.Color()
    for (let i = 0; i < COUNT; i++) {
      this.mesh.setColorAt(i, color.setHSL(0.1 + Math.random() * 0.025, 0.5 + Math.random() * 0.2, 0.62 + Math.random() * 0.2))
    }
    this.clear()
  }

  clear(): void {
    this.flying.clear()
    this.pile.clear()
    this.next = this.owed = 0
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0)
    for (let i = 0; i < COUNT; i++) this.mesh.setMatrixAt(i, hidden)
    this.mesh.instanceMatrix.needsUpdate = true
  }

  emit(kerf: Kerf, seconds: number): void {
    this.owed += PER_SECOND * seconds
    for (; this.owed >= 1; this.owed--) {
      const spilled = Math.random() < 0.22
      const position = spilled ? kerf.mouth() : kerf.exit.clone()
      position.y += (Math.random() - 0.5) * 0.008

      const speed = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
      if (spilled) {
        speed.multiplyScalar(0.5).addScaledVector(position.clone().setY(0).normalize(), 0.3 + Math.random() * 0.6)
      } else {
        // a tight jet with a few wild ones
        speed.multiplyScalar(Math.random() < 0.2 ? 2.2 : 0.8)
          .addScaledVector(kerf.out, 1.6 + Math.random() * 2.6)
        speed.y += 0.2
      }

      this.flying.set(this.next, {
        position,
        speed,
        turn: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(40),
        size: 0.5 + Math.random() ** 2 * 1.5,
      })
      this.next = (this.next + 1) % COUNT
    }
  }

  update(seconds: number): void {
    if (this.flying.size === 0) return
    const matrix = new THREE.Matrix4()
    const turn = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    for (const [i, chip] of this.flying) {
      // light flakes lose speed in the air quickly
      chip.speed.multiplyScalar(Math.exp(-1.9 * seconds))
      chip.speed.y -= GRAVITY * seconds
      chip.position.addScaledVector(chip.speed, seconds)
      chip.turn.x += chip.spin.x * seconds
      chip.turn.y += chip.spin.y * seconds
      chip.turn.z += chip.spin.z * seconds

      const spot = `${Math.round(chip.position.x / SPOT)},${Math.round(chip.position.z / SPOT)}`
      const ground = 0.002 + (this.pile.get(spot) ?? 0) * 0.0011
      if (chip.position.y <= ground) {
        chip.position.y = ground
        chip.turn.set((Math.random() - 0.5) * 0.7, chip.turn.y, (Math.random() - 0.5) * 0.7)
        this.pile.set(spot, Math.min(60, (this.pile.get(spot) ?? 0) + 1))
        this.flying.delete(i)
      }
      matrix.compose(chip.position, turn.setFromEuler(chip.turn), scale.setScalar(chip.size))
      this.mesh.setMatrixAt(i, matrix)
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

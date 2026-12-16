import * as THREE from 'three'

const COUNT = 420

interface Fibre {
  /** Same point of the wood, before the tree moved */
  point: THREE.Vector3
  lower: number
  upper: number
  width: number
  tilt: THREE.Vector3
  gap: number
}

const up = new THREE.Vector3(0, 1, 0)

/** Wood fibres pulled out of the stump and the trunk until they snap into splinters */
export class Splinters {
  readonly mesh: THREE.InstancedMesh
  private fibres: Fibre[] = []

  constructor() {
    const spike = new THREE.ConeGeometry(1, 1, 4).translate(0, 0.5, 0)
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 })
    this.mesh = new THREE.InstancedMesh(spike, material, COUNT * 2)
    this.mesh.castShadow = true
    this.mesh.frustumCulled = false
    const color = new THREE.Color()
    for (let i = 0; i < COUNT * 2; i++) {
      this.mesh.setColorAt(i, color.setHSL(0.09 + Math.random() * 0.025, 0.55, 0.55 + Math.random() * 0.22))
    }
    this.mesh.visible = false
  }

  clear(): void {
    this.mesh.visible = false
  }

  /** Spread over the torn face; pick() returns a random point of it. */
  start(pick: () => THREE.Vector3, longest: number): void {
    this.fibres = Array.from({ length: COUNT }, () => {
      // mostly short fuzz, a few long slivers
      const length = longest * (0.08 + 0.92 * Math.random() ** 3)
      const share = 0.15 + Math.random() * 0.7
      return {
        point: pick(),
        lower: length * share,
        upper: length * (1 - share),
        width: 0.0015 + Math.random() * 0.004 + length * 0.02,
        tilt: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(0.5),
        gap: 0,
      }
    })
    this.mesh.visible = true
  }

  pull(trunk: THREE.Object3D): void {
    const matrix = new THREE.Matrix4()
    const turn = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    const direction = new THREE.Vector3()
    const spike = (i: number, at: THREE.Vector3, towards: THREE.Vector3, length: number, width: number) => {
      turn.setFromUnitVectors(up, towards)
      scale.set(width, Math.max(1e-5, length), width)
      this.mesh.setMatrixAt(i, matrix.compose(at, turn, scale))
    }

    this.fibres.forEach((fibre, i) => {
      const end = fibre.point.clone().applyMatrix4(trunk.matrixWorld)
      const gap = end.distanceTo(fibre.point)
      fibre.gap = Math.max(fibre.gap, gap)
      const length = fibre.lower + fibre.upper
      const whole = fibre.gap < length
      const pulled = Math.min(1, fibre.gap / length)

      if (whole && gap > 1e-5) direction.copy(end).sub(fibre.point).normalize()
      else direction.copy(up).add(fibre.tilt).normalize()
      spike(i * 2, fibre.point, direction, fibre.lower * pulled, fibre.width)

      if (whole) direction.negate()
      else direction.copy(up).negate().add(fibre.tilt).normalize().applyQuaternion(trunk.quaternion)
      spike(i * 2 + 1, end, direction, fibre.upper * pulled, fibre.width)
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

import * as THREE from 'three'

const COUNT = 500

function softDot(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const context = canvas.getContext('2d')!
  const shade = context.createRadialGradient(32, 32, 0, 32, 32, 32)
  shade.addColorStop(0, 'rgb(255 255 255 / .5)')
  shade.addColorStop(1, 'rgb(255 255 255 / 0)')
  context.fillStyle = shade
  context.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(canvas)
}

/** Dust raised where the tree hits the ground */
export class Dust {
  readonly points: THREE.Points
  private readonly speeds = Array.from({ length: COUNT }, () => new THREE.Vector3())
  private next = 0
  private age = Infinity

  constructor() {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(COUNT * 3).fill(-50), 3))
    this.points = new THREE.Points(geometry, new THREE.PointsMaterial({
      map: softDot(), color: 0xb5a57c, size: 1.6, transparent: true, depthWrite: false,
    }))
    this.points.frustumCulled = false
  }

  clear(): void {
    this.age = Infinity
    this.points.visible = false
    ;(this.points.geometry.getAttribute('position').array as Float32Array).fill(-50)
  }

  puff(x: number, z: number, amount: number): void {
    const positions = this.points.geometry.getAttribute('position')
    for (let i = 0; i < amount; i++) {
      const angle = Math.random() * Math.PI * 2
      const speed = 1 + Math.random() * 3.5
      positions.setXYZ(this.next, x + Math.cos(angle) * 0.4, 0.2, z + Math.sin(angle) * 0.4)
      this.speeds[this.next].set(Math.cos(angle) * speed, 0.5 + Math.random() * 1.8, Math.sin(angle) * speed)
      this.next = (this.next + 1) % COUNT
    }
    this.age = 0
    this.points.visible = true
  }

  update(seconds: number): void {
    if (!this.points.visible) return
    this.age += seconds
    const positions = this.points.geometry.getAttribute('position')
    this.speeds.forEach((speed, i) => {
      speed.multiplyScalar(Math.exp(-1.6 * seconds))
      positions.setXYZ(i,
        positions.getX(i) + speed.x * seconds,
        positions.getY(i) + speed.y * seconds,
        positions.getZ(i) + speed.z * seconds)
    })
    positions.needsUpdate = true
    ;(this.points.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - this.age / 3.5)
    if (this.age > 3.5) this.clear()
  }
}

import * as THREE from 'three'

export function seeded(seed: number): () => number {
  let state = Math.floor(seed * 1e6) >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function paint(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** Scaly plates with dark furrows, tiles both ways */
function barkTexture(height: boolean): THREE.CanvasTexture {
  const size = 1024
  const random = seeded(0.7)
  const texture = paint(size, size, (context) => {
    context.fillStyle = height ? '#222' : '#3a291e'
    context.fillRect(0, 0, size, size)
    for (let i = 0; i < 2600; i++) {
      const x = random() * size
      const y = random() * size
      const w = 9 + random() * 20
      const h = 22 + random() * 70
      const light = random()
      const corners = Array.from({ length: 9 }, (_, k) => {
        const angle = (k / 9) * Math.PI * 2
        const reach = 0.7 + random() * 0.4
        return [Math.cos(angle) * w * reach, Math.sin(angle) * h * reach]
      })
      context.fillStyle = height
        ? `hsl(0 0% ${35 + light * 50}%)`
        : `hsl(${18 + random() * 12} ${14 + random() * 16}% ${22 + light * 19}%)`
      context.strokeStyle = height ? '#111' : '#2a1c14'
      context.lineWidth = 3
      for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
        if (Math.abs(x + dx - size / 2) > size / 2 + 40 || Math.abs(y + dy - size / 2) > size / 2 + 110) continue
        context.beginPath()
        for (const [cx, cy] of corners) context.lineTo(x + dx + cx, y + dy + cy)
        context.closePath()
        context.fill()
        context.stroke()
      }
    }
  })
  if (height) texture.colorSpace = THREE.NoColorSpace
  return texture
}

/** Cross section: growth rings, darker heartwood, radial cracks */
function ringTexture(): THREE.CanvasTexture {
  const size = 1024
  const random = seeded(0.3)
  return paint(size, size, (context) => {
    const middle = size / 2
    const shade = context.createRadialGradient(middle, middle, 0, middle, middle, middle)
    shade.addColorStop(0, '#c08a50')
    shade.addColorStop(0.5, '#d3a468')
    shade.addColorStop(0.62, '#e6c78f')
    shade.addColorStop(1, '#ecd3a0')
    context.fillStyle = shade
    context.fillRect(0, 0, size, size)
    for (let r = 6; r < middle * 1.4; r += 5 + random() * 11) {
      context.strokeStyle = `rgb(125 74 32 / ${0.25 + random() * 0.4})`
      context.lineWidth = 1 + random() * 2.5
      context.beginPath()
      for (let i = 0; i <= 90; i++) {
        const angle = (i / 90) * Math.PI * 2
        const wobble = r * (1 + 0.018 * Math.sin(angle * 3 + 1) + 0.008 * Math.sin(angle * 7))
        context.lineTo(middle + Math.cos(angle) * wobble, middle + Math.sin(angle) * wobble)
      }
      context.stroke()
    }
    for (let i = 0; i < 26; i++) {
      const angle = random() * Math.PI * 2
      const from = random() * middle * 0.5
      const to = from + random() * middle * 0.4
      context.strokeStyle = 'rgb(90 52 22 / .35)'
      context.lineWidth = 1 + random() * 1.5
      context.beginPath()
      context.moveTo(middle + Math.cos(angle) * from, middle + Math.sin(angle) * from)
      context.lineTo(middle + Math.cos(angle) * to, middle + Math.sin(angle) * to)
      context.stroke()
    }
  })
}

/** Spruce branch from its base on the left to the tip on the right */
function branchTexture(): THREE.CanvasTexture {
  const random = seeded(0.5)
  const texture = paint(1024, 512, (context) => {
    const needles = (x1: number, y1: number, x2: number, y2: number, size: number) => {
      const length = Math.hypot(x2 - x1, y2 - y1)
      const along = Math.atan2(y2 - y1, x2 - x1)
      for (let d = 0; d < length; d += 2.2) {
        const t = d / length
        for (const turn of [-1, 1]) {
          const angle = along + turn * (0.6 + random() * 0.5)
          const reach = size * (0.7 + random() * 0.5) * (1 - t * 0.4)
          const x = x1 + (x2 - x1) * t
          const y = y1 + (y2 - y1) * t
          context.strokeStyle = `hsl(${98 + random() * 38} ${24 + random() * 18}% ${17 + random() * 17 + t * 7}%)`
          context.lineWidth = 2.6
          context.beginPath()
          context.moveTo(x, y)
          context.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach)
          context.stroke()
        }
      }
    }
    for (let x = 60; x < 960; x += 24) {
      const reach = Math.min(225, (1000 - x) * 0.5, 60 + x * 0.6) * (0.75 + random() * 0.25)
      for (const turn of [-1, 1]) {
        const endX = x + reach * 0.75
        const endY = 256 + turn * reach
        context.strokeStyle = '#4b3524'
        context.lineWidth = 4
        context.beginPath()
        context.moveTo(x, 256)
        context.lineTo(endX, endY)
        context.stroke()
        needles(x, 256, endX, endY, 21)
      }
    }
    context.strokeStyle = '#4b3524'
    context.lineWidth = 9
    context.beginPath()
    context.moveTo(0, 256)
    context.lineTo(960, 256)
    context.stroke()
    needles(90, 256, 1005, 256, 24)
  })
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping
  return texture
}

export const bark = new THREE.MeshStandardMaterial({
  map: barkTexture(false), bumpMap: barkTexture(true), bumpScale: 5, roughness: 1, side: THREE.DoubleSide,
})
export const wood = new THREE.MeshStandardMaterial({ map: ringTexture(), roughness: 0.85, side: THREE.DoubleSide })
export const foliage = new THREE.MeshStandardMaterial({
  map: branchTexture(), alphaTest: 0.3, roughness: 1, side: THREE.DoubleSide,
})

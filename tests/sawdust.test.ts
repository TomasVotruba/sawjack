import * as THREE from 'three'
import { expect, test } from 'vitest'
import { Sawdust } from '../src/sawdust'

test('chips fly towards the engine and stay on the ground', () => {
  const dust = new Sawdust()
  const exit = new THREE.Vector3(0, 0.6, 0.25)
  dust.emit({ exit, out: new THREE.Vector3(0, 0, 1), mouth: () => exit.clone() }, 0.5)
  for (let i = 0; i < 180; i++) dust.update(1 / 60)

  const matrix = new THREE.Matrix4()
  const chips = Array.from({ length: 200 }, (_, i) => {
    dust.mesh.getMatrixAt(i, matrix)
    return new THREE.Vector3().setFromMatrixPosition(matrix)
  })
  for (const { y } of chips) {
    expect(y).toBeGreaterThan(0)
    expect(y).toBeLessThan(0.08)
  }
  expect(chips.reduce((sum, { z }) => sum + z, 0) / chips.length).toBeGreaterThan(0.5)
})

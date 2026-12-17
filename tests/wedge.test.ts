import { expect, test } from 'vitest'
import { swingPose } from '../src/wedge'

const HIT = 0.58

test('axe meets the wedge exactly at the hit', () => {
  const pose = swingPose(HIT)
  expect(pose.arm).toBeCloseTo(0)
  expect(pose.wrist).toBeCloseTo(0)
  expect(pose.shown).toBe(1)
})

test('swing has no jumps', () => {
  for (let time = 0; time < 1.2; time += 0.001) {
    const before = swingPose(time)
    const after = swingPose(time + 0.001)
    expect(Math.abs(after.arm - before.arm)).toBeLessThan(0.03)
    expect(Math.abs(after.wrist - before.wrist)).toBeLessThan(0.03)
  }
  expect(swingPose(2).shown).toBe(0)
})

import { expect, test } from 'vitest'
import { type Fall, advance, createFall } from '../src/fall'
import type { Cause, Cut, Tree } from '../src/physics'

const rad = (degrees: number) => (degrees * Math.PI) / 180

function drop(cause: Cause, height = 20, lean = 3): { fall: Fall; highest: number; fastest: number } {
  const tree: Tree = { diameter: height / 40, height, lean: rad(lean), leanHeading: 0 }
  const cut: Cut = {
    aim: 0, notchDepth: 0.25, notchAngle: rad(60), backHeight: 0.03,
    backDepth: tree.diameter * 0.68, backSkew: 0, wedgeLift: 0,
  }
  const fall = createFall(tree, cut, { status: 'falling', cause, heading: 0, hingeThickness: 0.03, load: 1 })
  const start = fall.mass.y
  let highest = 0
  let fastest = 0
  while (!fall.resting) {
    advance(fall, 1 / 60)
    highest = Math.max(highest, fall.mass.y - start)
    fastest = Math.max(fastest, Math.abs(fall.spin))
  }
  return { fall, highest, fastest }
}

test.each<[Cause, number, number]>([
  ['hinge', 15, 2], ['hinge', 20, 3], ['hinge', 24, 6], ['hinge', 20, -3],
  ['torn', 20, 5], ['noHinge', 20, 3], ['split', 20, 12],
])('%s fall of a %i m tree with %i° lean comes to rest on the ground', (cause, height, lean) => {
  const { fall, highest, fastest } = drop(cause, height, lean)

  expect(fall.time).toBeLessThan(20)
  expect(fall.pivot).toBeNull()
  expect(fall.angle).toBeGreaterThan(rad(70))
  expect(fall.angle).toBeLessThan(rad(105))
  expect(fall.mass.y).toBeGreaterThan(0)
  expect(fall.mass.y).toBeLessThan(3)
  // contacts must not launch the tree
  expect(highest).toBeLessThan(0.3)
  expect(fastest).toBeLessThan(3)
})

test('tree creeps before it goes', () => {
  const { fall } = drop('hinge')
  expect(fall.time).toBeGreaterThan(3)
})

test('fall continues from the angle the wedge tipped the tree to', () => {
  const tree: Tree = { diameter: 0.5, height: 20, lean: 0, leanHeading: 0 }
  const cut: Cut = {
    aim: 0, notchDepth: 0.25, notchAngle: rad(60), backHeight: 0.03, backDepth: 0.34, backSkew: 0, wedgeLift: 0.04,
  }
  const result = { status: 'falling', cause: 'hinge', heading: 0, hingeThickness: 0.03, load: 1 } as const
  const fall = createFall(tree, cut, result, 0.1)
  advance(fall, 0.01)
  expect(fall.angle).toBeCloseTo(0.1, 3)
  while (!fall.resting) advance(fall, 1 / 60)
  expect(fall.angle).toBeGreaterThan(rad(70))
})

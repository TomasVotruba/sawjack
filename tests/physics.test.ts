import { expect, test } from 'vitest'
import { type Cut, type Result, type Tree, evaluate } from '../src/physics'

const rad = (degrees: number) => (degrees * Math.PI) / 180

const tree = (overrides: Partial<Tree> = {}): Tree => ({
  diameter: 0.5, height: 20, lean: rad(3), leanHeading: 0, ...overrides,
})

const cut = (overrides: Partial<Cut> = {}): Cut => ({
  aim: 0, notchDepth: 0.25, notchAngle: rad(60), backHeight: 0.03,
  backDepth: 0, backSkew: 0, wedgeLift: 0, ...overrides,
})

/** Saw from the back until something happens. */
function saw(tree: Tree, cut: Cut): Result {
  let result = evaluate(tree, cut)
  for (let depth = 0; depth < tree.diameter * 1.2 && result.status === 'standing'; depth += 0.001) {
    result = evaluate(tree, { ...cut, backDepth: depth })
  }
  return result
}

test('tree stands with the notch only', () => {
  expect(evaluate(tree(), cut()).status).toBe('standing')
})

test('forward lean falls where the notch faces', () => {
  const result = saw(tree(), cut())
  expect(result.status).toBe('falling')
  expect(result.cause).toBe('hinge')
  expect(result.heading).toBeCloseTo(0)
  expect(result.hingeThickness).toBeGreaterThan(0.01)
})

test('backward lean pinches the saw', () => {
  expect(saw(tree({ leanHeading: Math.PI }), cut()).status).toBe('pinched')
})

test('wedge tips a backward leaning tree forward', () => {
  const result = saw(tree({ leanHeading: Math.PI }), cut({ wedgeLift: 0.045 }))
  expect(result.status).toBe('falling')
  expect(result.heading).toBeCloseTo(0)
})

test('tree is pulled to the thicker side of the hinge', () => {
  // positive skew cuts deeper on the right, so the left side stays thicker
  expect(saw(tree(), cut({ backSkew: rad(4) })).heading).toBeLessThan(-0.02)
  expect(saw(tree(), cut({ backSkew: rad(-4) })).heading).toBeGreaterThan(0.02)
})

test('side lean drifts the fall, narrow notch makes it worse', () => {
  const leaning = tree({ lean: rad(5), leanHeading: rad(50) })
  const wide = saw(leaning, cut({ notchAngle: rad(70) }))
  const narrow = saw(leaning, cut({ notchAngle: rad(30) }))
  expect(wide.heading).toBeGreaterThan(0)
  expect(narrow.heading).toBeGreaterThan(wide.heading)
})

test('heavy forward lean splits the trunk', () => {
  expect(saw(tree({ lean: rad(14) }), cut()).cause).toBe('split')
})

test('cut through hinge falls with the lean, not the notch', () => {
  const result = evaluate(tree({ leanHeading: rad(90) }), cut({ backDepth: 0.4 }))
  expect(result.cause).toBe('noHinge')
  expect(result.heading).toBeCloseTo(rad(90))
})

import { expect, test } from 'vitest'
import { type Cut, type Result, type Tree, type Work, evaluate, findNotches, TIP_BURIED, isBored, planBore, sawBore } from '../src/physics'

const rad = (degrees: number) => (degrees * Math.PI) / 180

const tree = (overrides: Partial<Tree> = {}): Tree => ({
  diameter: 0.5, height: 20, lean: rad(3), leanHeading: 0, ...overrides,
})

/** Flat cut from the stake side and a sloped one that meets it */
const notch = (opening = 60, side = 0, depth = 0.125): Cut[] => [
  { side, height: 0.6, tilt: 0, depth },
  { side, height: 0.6 + depth * Math.tan(rad(opening)), tilt: rad(-opening), depth },
]

const back = (overrides: Partial<Cut> = {}): Cut => ({
  side: Math.PI, height: 0.63, tilt: 0, depth: 0, ...overrides,
})

/** Saw the last cut deeper until something happens. */
function saw(tree: Tree, cuts: Cut[], wedgeLift = 0): Result {
  const active = cuts.length - 1
  let result!: Result
  for (let depth = 0.002; depth < tree.diameter; depth += 0.002) {
    const work: Work = {
      cuts: cuts.map((cut, i) => (i === active ? { ...cut, depth } : cut)),
      active,
      wedgeCut: wedgeLift > 0 && depth > tree.diameter * 0.25 ? active : null,
      wedgeLift,
    }
    result = evaluate(tree, work)
    if (result.status !== 'standing') return result
  }
  return result
}

test('two cuts that meet open a notch', () => {
  const found = findNotches(tree(), notch(45))
  expect(found).toHaveLength(1)
  expect(found[0]).toMatchObject({ upper: 1, lower: 0 })
  expect(found[0].opening).toBeCloseTo(rad(45))
  expect(found[0].apex).toBeCloseTo(0.6)
})

test('order of the notch cuts does not matter', () => {
  expect(findNotches(tree(), notch(45).reverse())[0]).toMatchObject({ upper: 0, lower: 1 })
})

test('cuts that do not meet leave the wood in', () => {
  const [flat, sloped] = notch(45)
  expect(findNotches(tree(), [flat, { ...sloped, depth: 0.07 }])).toHaveLength(0)
  expect(findNotches(tree(), [{ ...flat, depth: 0.07 }, sloped])).toHaveLength(0)
  expect(findNotches(tree(), [flat, back({ depth: 0.2 })])).toHaveLength(0)
})

test('forward lean falls where the notch faces', () => {
  const result = saw(tree(), [...notch(), back()])
  expect(result).toMatchObject({ status: 'falling', cause: 'hinge' })
  expect(result.heading).toBeCloseTo(0, 1)
  expect(result.hingeThickness).toBeGreaterThan(0.01)
})

test('notch can face any direction', () => {
  const side = rad(40)
  const result = saw(tree({ leanHeading: side }), [...notch(60, side), back({ side: side + Math.PI })])
  expect(result).toMatchObject({ status: 'falling', cause: 'hinge' })
  expect(result.heading).toBeCloseTo(side, 1)
})

test('backward lean pinches the back cut', () => {
  expect(saw(tree({ leanHeading: Math.PI }), [...notch(), back()]).status).toBe('pinched')
})

test('single cut from the leaning side pinches', () => {
  expect(saw(tree(), [back({ side: 0 })]).status).toBe('pinched')
})

test('wedge tips a backward leaning tree forward', () => {
  const result = saw(tree({ leanHeading: Math.PI }), [...notch(), back()], 0.05)
  expect(result.status).toBe('falling')
  expect(result.heading).toBeCloseTo(0, 1)
})

test('back cut without any notch falls without control', () => {
  const result = saw(tree({ lean: rad(2) }), [back()])
  expect(result.status).toBe('falling')
  expect(['noNotch', 'split']).toContain(result.cause)
})

test('tree does not close over a cut without a notch', () => {
  const cuts = [{ side: 0, height: 0.6, tilt: 0, depth: 0.15 }, back({ depth: 0.3 })]
  const result = evaluate(tree(), { cuts, active: 1, wedgeCut: null, wedgeLift: 0 })
  expect(result.status).not.toBe('falling')
  expect(result.blocked).toBe(true)
})

test('tree is pulled to the thicker side of the hinge', () => {
  // saw turned to one side leaves more wood on the other
  const left = saw(tree(), [...notch(), back({ side: Math.PI + rad(6) })])
  const right = saw(tree(), [...notch(), back({ side: Math.PI - rad(6) })])
  expect(Math.abs(left.heading)).toBeGreaterThan(0.02)
  expect(left.heading).toBeCloseTo(-right.heading, 1)
})

test('side lean drifts the fall, narrow notch makes it worse', () => {
  const leaning = tree({ lean: rad(5), leanHeading: rad(50) })
  const wide = saw(leaning, [...notch(60), back()])
  const narrow = saw(leaning, [...notch(25), back()])
  expect(wide.heading).toBeGreaterThan(0)
  expect(narrow.heading).toBeGreaterThan(wide.heading)
})

test('heavy forward lean splits the trunk, a mild one does not', () => {
  expect(saw(tree({ lean: rad(12) }), [...notch(45), back()]).cause).toBe('split')
  expect(saw(tree({ lean: rad(6) }), [...notch(45), back()]).cause).toBe('hinge')
})

test('cut through hinge falls with the lean, not the notch', () => {
  const work: Work = { cuts: [...notch(), back({ depth: 0.4 })], active: 2, wedgeCut: null, wedgeLift: 0 }
  const result = evaluate(tree({ leanHeading: rad(90) }), work)
  expect(result.cause).toBe('noHinge')
  expect(result.heading).toBeCloseTo(rad(90))
})

test('cuts that never met are blamed on the missing notch', () => {
  const cuts: Cut[] = [
    { side: 0, height: 0.6, tilt: 0, depth: 0.04 },
    { side: 0, height: 0.73, tilt: rad(-45), depth: 0.2 },
    back(),
  ]
  expect(saw(tree({ lean: rad(12) }), cuts)).toMatchObject({ status: 'falling', cause: 'noNotch' })
})

function plunge(tree: Tree, hinge = 0.04, strap = 0.06): Cut {
  const cut: Cut = { ...back(), bore: { start: 0, across: 0, from: -1 } }
  const plan = planBore(tree, notch(45), Math.PI, hinge, strap)
  for (let i = 0; i < 2000 && !isBored(tree, cut, plan.strap); i++) {
    const entry = cut.bore!.across < TIP_BURIED ? rad(30) : 0
    expect(sawBore(tree, cut, plan, 0.002, entry)).toBe('sawing')
  }
  return cut
}

test('plunge cut leaves the wanted hinge and strap', () => {
  const cut = plunge(tree())
  expect(cut.depth).toBeCloseTo(0.5 - 0.125 - 0.04)
  expect(cut.bore).toMatchObject({ start: 0.06, across: 0.5 })
})

test('strap holds a heavy leaner until it is cut, then the hinge steers without a split', () => {
  const leaner = tree({ lean: rad(12) })
  const cuts = [...notch(45), plunge(leaner)]
  expect(evaluate(leaner, { cuts, active: 2, wedgeCut: null, wedgeLift: 0 }).status).toBe('standing')

  const result = saw(leaner, [...cuts, back()])
  expect(result).toMatchObject({ status: 'falling', cause: 'hinge' })
  expect(result.heading).toBeCloseTo(0, 1)
})

test('plunge cut goes through the trunk before it goes back', () => {
  const cut: Cut = { ...back(), bore: { start: 0, across: 0, from: -1 } }
  const plan = planBore(tree(), notch(45), Math.PI, 0.04, 0.06)
  sawBore(tree(), cut, plan, 0.2, rad(30))
  sawBore(tree(), cut, plan, 0.15, 0)
  expect(cut.bore?.across).toBeCloseTo(0.2)
  expect(cut.bore?.start).toBeCloseTo(plan.front - 0.09)
})

test('straight bar kicks back and cuts nothing', () => {
  const cut: Cut = { ...back(), bore: { start: 0, across: 0, from: -1 } }
  const plan = planBore(tree(), notch(45), Math.PI, 0.04, 0.06)
  expect(sawBore(tree(), cut, plan, 0.01, 0)).toBe('kickback')
  expect(sawBore(tree(), cut, plan, 0.01, rad(14))).toBe('kickback')
  expect(cut).toMatchObject({ depth: 0, bore: { across: 0 } })
})

test('straightening the bar too early kicks back', () => {
  const cut: Cut = { ...back(), bore: { start: 0, across: 0, from: -1 } }
  const plan = planBore(tree(), notch(45), Math.PI, 0.04, 0.06)
  expect(sawBore(tree(), cut, plan, 0.03, rad(30))).toBe('sawing')
  expect(sawBore(tree(), cut, plan, 0.03, 0)).toBe('kickback')
})

test('angled bar stops once the tip is buried', () => {
  const cut: Cut = { ...back(), bore: { start: 0, across: 0, from: -1 } }
  const plan = planBore(tree(), notch(45), Math.PI, 0.04, 0.06)
  sawBore(tree(), cut, plan, 0.2, rad(30))
  expect(cut.bore?.across).toBe(TIP_BURIED)
  expect(sawBore(tree(), cut, plan, 0.01, rad(30))).toBe('straighten')
  expect(sawBore(tree(), cut, plan, 0.01, 0)).toBe('sawing')
})

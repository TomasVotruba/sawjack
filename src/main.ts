import { type Fall, advance, createFall } from './fall'
import {
  type BoreStep, type Cut, type Notch, type Result, type Tree, type Work,
  MAX_CUTS, MAX_WEDGE_LIFT, PINCH_LOAD, SAFE_ENTRY, TIP_BURIED, canWedge, evaluate, hingeHeight, isBored, mainCut, planBore, sawBore,
} from './physics'
import * as view from './scene'
import { Sound } from './sound'

const SAW_SPEED = 0.06
const WEDGE_HIT = 0.005

type Phase = 'sawing' | 'falling' | 'done'

const $ = <T extends Element = HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!
const rad = (degrees: number) => (degrees * Math.PI) / 180
const deg = (radians: number) => Math.round((radians * 180) / Math.PI)
const cm = (metres: number) => `${(metres * 100).toFixed(1)} cm`
const side = (degrees: number) => (degrees === 0 ? 'straight' : `${Math.abs(degrees)}° ${degrees > 0 ? 'right' : 'left'}`)
const between = (min: number, max: number) => min + Math.random() * (max - min)

const fromSide = (degrees: number) => {
  if (degrees === 0) return 'stake side'
  return Math.abs(degrees) === 180 ? 'opposite side' : side(degrees)
}

const inputs = ['side', 'tilt', 'height', 'stop', 'entry', 'hinge', 'strap'] as const
const labels: Record<(typeof inputs)[number], (value: number) => string> = {
  side: fromSide,
  tilt: (value) => (value === 0 ? 'flat' : `${Math.abs(value)}° ${value > 0 ? 'up' : 'down'}`),
  height: (value) => `${value} cm`,
  stop: (value) => `${value} %, ${cm((value / 100) * tree.diameter)}`,
  entry: (value) => `${value}°, ${rad(value) < SAFE_ENTRY ? 'whole tip' : 'lower tip'} first`,
  hinge: (value) => `${value} cm`,
  strap: (value) => `${value} cm`,
}

let tree: Tree
let phase: Phase
let work: Work
let result: Result
let sawing = false
let fall: Fall
let wideView = false
let kickbacks = 0
let sound: Sound | null = null
let muted = localStorage.getItem('muted') === '1'

const input = (id: string) => $<HTMLInputElement>(id)
const value = (id: string) => input(id).valueAsNumber
const active = (): Cut => work.cuts[work.active]
const stopDepth = () => Math.min((value('stop') / 100) * tree.diameter, deepest(active()))

const borePlan = () => {
  const others = work.cuts.filter((_, i) => i !== work.active)
  const plan = planBore(tree, others, active().side, value('hinge') / 100, value('strap') / 100)
  // the front is fixed once the bar is in
  if (active().depth > 0) plan.front = active().depth
  return { front: plan.front, strap: Math.min(plan.strap, plan.front - 0.03) }
}

/** The active cut as it will be when finished */
function plannedCut(): Cut {
  const cut = active()
  if (!cut.bore) return { ...cut, depth: stopDepth() }
  const { front, strap } = borePlan()
  return { ...cut, depth: front, bore: { ...cut.bore, start: strap, across: tree.diameter } }
}

const isDone = (): boolean => (active().bore
  ? isBored(tree, active(), borePlan().strap)
  : active().depth >= stopDepth())

/** Steep cuts must not reach the ground or the end of the cut section. */
function deepest(cut: Cut): number {
  if (cut.tilt === 0) return tree.diameter
  const room = cut.tilt > 0 ? 2.3 - cut.height : cut.height - 0.1
  return Math.min(tree.diameter, room / Math.abs(Math.tan(cut.tilt)))
}

function newTree(): void {
  tree = {
    diameter: between(0.35, 0.75),
    height: between(15, 24),
    // mostly small leans, rarely one heavy enough to split
    lean: rad(1 + 11 * Math.random() ** 2.5),
    leanHeading: rad(between(-180, 180)),
  }
  start()
}

function start(): void {
  phase = 'sawing'
  work = { cuts: [{ side: 0, height: 0.6, tilt: 0, depth: 0 }], active: 0, wedgeCut: null, wedgeLift: 0 }
  wideView = false
  sawing = false
  kickbacks = 0
  input('stop').value = '25'
  input('entry').value = '0'
  const lean = deg(tree.leanHeading)
  const leansTo = lean === 0 ? 'straight at' : `${side(lean)} of`
  $('tree').textContent = `Trunk ${cm(tree.diameter)}, ${tree.height.toFixed(0)} m tall. `
    + `Leans ${deg(tree.lean)}°, ${leansTo} the red stake. Drop it on the stake.`
  $('message').textContent = ''
  sound?.quiet()
  view.drawTree(tree)
  view.viewCut()
  showSliders()
  result = evaluate(tree, work)
  update()
}

/** Sliders follow the cut the saw is in. */
function showSliders(): void {
  const cut = active()
  input('plunge').checked = cut.bore !== undefined
  input('side').value = String(deg(cut.side))
  input('tilt').value = String(deg(cut.tilt))
  input('height').value = String(Math.round(cut.height * 100))
  if (cut.depth > 0 && !cut.bore) input('stop').value = String(Math.min(100, Math.ceil((cut.depth / tree.diameter) * 100)))
}

function moveSaw(): void {
  if (phase === 'sawing' && active().depth === 0) {
    const plunge = input('plunge').checked
    const from = rad(value('side'))
    Object.assign(active(), {
      side: from,
      tilt: plunge ? 0 : rad(value('tilt')),
      height: value('height') / 100,
      // go in from the right of the stake direction, where the camera starts
      bore: plunge ? { start: 0, across: 0, from: Math.cos(from) >= 0 ? 1 : -1 } : undefined,
    })
  }
  update()
}

function newCut(): void {
  if (phase !== 'sawing' || result.status === 'pinched' || active().depth === 0 || work.cuts.length >= MAX_CUTS) return
  sawing = false
  // what follows a plunge cut is the strap, not another plunge
  if (active().bore) input('stop').value = '25'
  work.cuts.push({ ...active(), depth: 0, bore: undefined })
  work.active = work.cuts.length - 1
  showSliders()
  update()
}

function pickCut(index: number): void {
  if (phase !== 'sawing' || result.status === 'pinched' || index === work.active) return
  sawing = false
  // an unused cut would only be in the way
  if (active().depth === 0) work.cuts.splice(work.active, 1)
  work.active = Math.min(index, work.cuts.length - 1)
  showSliders()
  update()
}

function update(): void {
  if (phase === 'sawing') judge()
  const standing = phase === 'sawing'
  const cut = active()

  for (const id of inputs) {
    $(id).parentElement!.querySelector('output')!.textContent = labels[id](value(id))
  }
  $<HTMLFieldSetElement>('work').disabled = !standing
  // the kerf holds the bar, only the depth can change
  for (const id of ['side', 'tilt', 'height', 'plunge', 'hinge']) input(id).disabled = cut.depth > 0
  for (const id of ['tilt', 'stop']) $(id).parentElement!.hidden = cut.bore !== undefined
  // the wood guides the bar now
  input('entry').disabled = cut.bore !== undefined && cut.bore.across > TIP_BURIED
  for (const id of ['entry', 'hinge', 'strap']) $(id).parentElement!.hidden = cut.bore === undefined
  const stuck = result.status === 'pinched'
  $<HTMLButtonElement>('saw').disabled = stuck || isDone()
  $<HTMLButtonElement>('new').disabled = stuck || cut.depth === 0 || work.cuts.length >= MAX_CUTS
  $<HTMLButtonElement>('wedge').disabled = !canWedge(tree, work, result.notches) || work.wedgeLift >= MAX_WEDGE_LIFT

  view.drawWork(tree, work, result.notches, plannedCut(), rad(value('entry')), standing, phase === 'falling' && result.cause === 'split')
  drawList()
  drawPlans()
  const progress = cut.bore
    ? `Bar ${cm(cut.bore.across)} through, strap ${cm(cut.depth > 0 ? cut.bore.start : borePlan().strap)}.`
    : `Cut ${cm(cut.depth)} deep.`
  $('stats').textContent = `${progress} Holding wood ${cm(result.hingeThickness)} thick, `
    + `${Math.round(Math.min(1, result.load) * 100)} % loaded.`
    + (work.wedgeLift > 0 ? ` Wedge ${cm(work.wedgeLift)}.` : '')
}

const pairOf = ({ upper, lower }: Notch) => `${Math.min(upper, lower)}-${Math.max(upper, lower)}`

function judge(): void {
  const before = result
  result = evaluate(tree, work)
  const known = new Set(before.notches.map(pairOf))
  const fresh = result.notches.findIndex((notch) => !known.has(pairOf(notch)))

  if (result.status === 'falling') {
    phase = 'falling'
    sawing = false
    $('message').textContent = result.cause === 'split' ? 'Barber chair! The trunk splits!' : 'Timber!'
    fall = createFall(tree, result, hingeHeight(work), view.shownTilt(tree, work))
    sound?.startFall(result.cause === 'split')
    view.startTearing(tree, work, result.cause === 'split')
    view.viewHinge(result.heading)
  } else if (result.status === 'pinched') {
    sawing = false
    if (!canWedge(tree, work, result.notches)) {
      $('message').textContent = 'Saw stuck, and there is no room for a wedge. Try again and saw from the other side of the lean.'
    } else {
      $('message').textContent = work.wedgeLift >= MAX_WEDGE_LIFT
        ? 'Saw stuck, and the wedge is all the way in. Try again in another direction.'
        : 'Saw stuck! The weight closed the cut on the bar. Hit the wedge to lift the tree.'
    }
  } else if (fresh >= 0) {
    sawing = false
    const { lower, opening } = result.notches[fresh]
    sound?.piece()
    view.dropNotch(fresh, work.cuts[lower])
    $('message').textContent = `The cuts met and a ${deg(opening)}° notch fell out.`
  } else if (before.status === 'pinched') {
    $('message').textContent = 'Saw is free. Keep sawing.'
  } else if (result.closing > PINCH_LOAD / 2) {
    $('message').textContent = 'The cut is closing on the bar.'
  } else if (active().bore && active().depth > 0 && isDone()) {
    $('message').textContent = 'Bored through. The strap holds the tree: make a new cut from the back to release it.'
  } else if (result.blocked) {
    $('message').textContent = 'The trunk sits on a closed cut. Without a notch there it has no room to fall.'
  } else if (result.load > 0.5) {
    $('message').textContent = 'The tree starts to move...'
  } else if (sawing || active().depth === 0) {
    $('message').textContent = ''
  }
}

function drawList(): void {
  const list = $('cuts')
  list.replaceChildren(...work.cuts.map((_, i) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = `Cut ${i + 1}`
    button.setAttribute('aria-pressed', String(i === work.active))
    button.addEventListener('click', () => pickCut(i))
    return button
  }))
}

/** Trunk from the right side and from above, the stake is on the right in both. */
function drawPlans(): void {
  const scale = 100 / tree.diameter
  const notched = new Set(result.notches.flatMap(({ upper, lower }) => [upper, lower]))
  const planned = plannedCut()
  const startOf = (cut: Cut) => cut.bore?.start ?? 0

  const line = (cut: Cut, style: string) => {
    const x = Math.cos(cut.side)
    const y = -cut.height * 100
    const rise = (distance: number) => y - distance * 100 * Math.tan(cut.tilt)
    if (cut.depth === 0) return ''
    return `<line x1="${x * (50 - startOf(cut) * scale)}" y1="${rise(startOf(cut))}" x2="${x * (50 - cut.depth * scale)}" y2="${rise(cut.depth)}" ${style}/>`
  }
  $('profile').innerHTML = `<rect x="-50" y="-140" width="100" height="120" fill="#e2bd80" stroke="#6b4a32" stroke-width="4"/>
    ${phase === 'sawing' ? line(planned, 'stroke="#ff5a1f" stroke-width="2" stroke-dasharray="4 3"') : ''}
    ${work.cuts.map((cut) => line(cut, 'stroke="#3a2a1c" stroke-width="3"')).join('')}`

  const area = (cut: Cut, style: string) => {
    const edge = 50 - cut.depth * scale
    const width = cut.bore ? (cut.depth - cut.bore.start) * scale : 60 + cut.depth * scale
    const reached = cut.bore ? Math.min(120, 10 + cut.bore.across * scale) : 120
    const top = cut.bore?.from === 1 ? 60 - reached : -60
    return `<rect x="${edge}" y="${top}" width="${width}" height="${reached}" transform="rotate(${(cut.side * 180) / Math.PI})" ${style}/>`
  }
  $('top').innerHTML = `<clipPath id="disc"><circle r="50"/></clipPath>
    <circle r="52" fill="#6b4a32"/><circle r="50" fill="#e2bd80"/>
    <g clip-path="url(#disc)">
    ${work.cuts.map((cut, i) => (cut.depth > 0 ? area(cut, `fill="${notched.has(i) ? '#3a2a1c' : '#7d5f41'}"`) : '')).join('')}
    ${phase === 'sawing' ? area(planned, 'fill="none" stroke="#ff5a1f" stroke-width="2" stroke-dasharray="4 3"') : ''}
    </g><path d="M54 -5 L60 0 L54 5 Z" fill="#e0401c"/>`
}

function land(): void {
  phase = 'done'
  sound?.quiet()
  const error = Math.atan2(Math.sin(result.heading), Math.cos(result.heading))
  const miss = Math.abs(deg(error))
  const why = {
    hinge: 'The hinge held and steered the fall.',
    torn: 'Side lean tore the hinge, so the tree went with its weight.',
    noNotch: 'There was no notch, so the wood tore early and the weight took over.',
    noHinge: 'You cut through the hinge, so nothing steered the tree.',
    split: 'Barber chair! Too much lean on a thick hinge split the trunk. In real life this kills.',
  }[result.cause!]
  const verdict = miss <= 3 ? 'Right on the stake.' : `Missed the stake by ${side(deg(error))}.`
  const luck = kickbacks > 0 ? ` Kickbacks: ${kickbacks}. Without a chain brake, the first one could have been the last.` : ''
  $('message').textContent = `${verdict} ${why}${luck}`
}

let last = performance.now()
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now

  if (phase === 'sawing' && sawing) {
    let step: BoreStep = 'sawing'
    if (isDone()) sawing = false
    else if (active().bore) step = sawBore(tree, active(), borePlan(), SAW_SPEED * dt, rad(value('entry')))
    else active().depth = Math.min(stopDepth(), active().depth + SAW_SPEED * dt)
    update()
    if (step !== 'sawing') stopBore(step)
  } else if (phase === 'falling') {
    advance(fall, dt)
    sound?.fall(fall.spin, fall.pivot !== null, fall.impacts.length, dt)
    view.showFall(fall, work.cuts[mainCut(work)].side + Math.PI, dt)
    if (fall.angle > 0.5 && !wideView) {
      wideView = true
      view.viewFall(fall.heading)
    }
    if (fall.resting) land()
  }
  view.showWedge(tree, work, phase === 'sawing', dt)
  view.runSaw(sawing)
  sound?.saw(sawing)
  view.render(dt)
  requestAnimationFrame(frame)
}

function stopBore(reason: Exclude<BoreStep, 'sawing'>): void {
  sawing = false
  if (reason === 'straighten') {
    $('message').textContent = 'The tip is buried and cannot kick anymore. Set the bar angle to 0° and push it through.'
    return
  }
  kickbacks++
  view.kickBack()
  sound?.kickback()
  $('message').textContent = 'Kickback! The upper half of the tip hit the wood and the chain threw the saw at you. '
    + 'The chain brake stopped it. Angle the bar at least 15° and start with the lower tip.'
}

function startSaw(): void {
  if (phase === 'sawing' && result.status !== 'pinched' && !view.isStriking() && !view.isKicking()) sawing = true
}

function hitWedge(): void {
  if (phase !== 'sawing' || view.isStriking() || work.wedgeLift >= MAX_WEDGE_LIFT) return
  if (!canWedge(tree, work, result.notches)) return
  sawing = false
  view.strikeWedge(() => {
    sound?.wedge()
    work.wedgeCut ??= work.active
    work.wedgeLift = Math.min(MAX_WEDGE_LIFT, work.wedgeLift + WEDGE_HIT)
    update()
  })
}

/** Browsers allow sound only after the first click or key. */
function wakeSound(): void {
  if (sound) return
  const context = new AudioContext()
  sound = new Sound(context)
  sound.muted = muted
  // frames stop in a hidden tab, so the sound has to stop too
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void context.suspend()
    else void context.resume()
  })
}

function showMute(): void {
  $('sound').textContent = muted ? 'Sound off (M)' : 'Sound on (M)'
  $('sound').setAttribute('aria-pressed', String(!muted))
}

function toggleMute(): void {
  muted = !muted
  localStorage.setItem('muted', muted ? '1' : '0')
  if (sound) sound.muted = muted
  showMute()
}

for (const id of inputs) $(id).addEventListener('input', moveSaw)
$('plunge').addEventListener('change', moveSaw)
$('new').addEventListener('click', newCut)
$('saw').addEventListener('pointerdown', startSaw)
$('sound').addEventListener('click', toggleMute)
for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, wakeSound, { capture: true })
$('wedge').addEventListener('click', hitWedge)
$('retry').addEventListener('click', start)
$('next').addEventListener('click', newTree)
for (const event of ['pointerup', 'pointercancel', 'blur']) {
  window.addEventListener(event, () => { sawing = false })
}
window.addEventListener('keydown', (event) => {
  if (event.code === 'Space' && phase === 'sawing') {
    event.preventDefault()
    // a held key must not restart the saw after it stopped on its own
    if (!event.repeat) startSaw()
  }
  if (event.code === 'KeyW' && !event.repeat) hitWedge()
  if (event.code === 'KeyM' && !event.repeat) toggleMute()
  if (event.code === 'KeyN' && !event.repeat) newCut()
})
window.addEventListener('keyup', (event) => {
  if (event.code !== 'Space') return
  // releasing Space would click a focused button
  if (phase === 'sawing') event.preventDefault()
  sawing = false
})

showMute()
newTree()
requestAnimationFrame(frame)

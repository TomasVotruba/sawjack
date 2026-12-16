import { type Fall, advance, createFall } from './fall'
import {
  type Cut, type Result, type Tree, MAX_WEDGE_LIFT, PINCH_LOAD, backLine, canWedge, evaluate, notchLine,
} from './physics'
import * as view from './scene'

const SAW_SPEED = 0.06
const WEDGE_HIT = 0.005

type Phase = 'notch' | 'back' | 'falling' | 'done'

const $ = <T extends Element = HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!
const rad = (degrees: number) => (degrees * Math.PI) / 180
const deg = (radians: number) => Math.round((radians * 180) / Math.PI)
const cm = (metres: number) => `${(metres * 100).toFixed(1)} cm`
const side = (degrees: number) => (degrees === 0 ? 'straight' : `${Math.abs(degrees)}° ${degrees > 0 ? 'right' : 'left'}`)
const between = (min: number, max: number) => min + Math.random() * (max - min)

const inputs = ['aim', 'notchDepth', 'notchAngle', 'backHeight', 'backSkew'] as const
const labels: Record<(typeof inputs)[number], (value: number) => string> = {
  aim: side,
  notchDepth: (value) => `${value} %`,
  notchAngle: (value) => `${value}°`,
  backHeight: (value) => `${value} cm`,
  backSkew: side,
}

let tree: Tree
let phase: Phase
let backDepth: number
let wedgeLift: number
let result: Result
let sawing = false
let fall: Fall
let wideView = false

const value = (id: string) => $<HTMLInputElement>(id).valueAsNumber

const readCut = (): Cut => ({
  aim: rad(value('aim')),
  notchDepth: value('notchDepth') / 100,
  notchAngle: rad(value('notchAngle')),
  backHeight: value('backHeight') / 100,
  backSkew: rad(value('backSkew')),
  backDepth,
  wedgeLift,
})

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
  phase = 'notch'
  backDepth = wedgeLift = 0
  wideView = false
  sawing = false
  const lean = deg(tree.leanHeading)
  const leansTo = lean === 0 ? 'straight at' : `${side(lean)} of`
  $('tree').textContent = `Trunk ${cm(tree.diameter)}, ${tree.height.toFixed(0)} m tall. `
    + `Leans ${deg(tree.lean)}°, ${leansTo} the red stake. Drop it on the stake.`
  $('message').textContent = ''
  view.drawTree(tree)
  view.viewCut(rad(value('aim')))
  update()
}

function update(): void {
  const cut = readCut()
  for (const id of inputs) {
    $(id).parentElement!.querySelector('output')!.textContent = labels[id](value(id))
  }
  $<HTMLFieldSetElement>('notch').disabled = phase !== 'notch'
  $<HTMLFieldSetElement>('back').disabled = phase !== 'back'
  // the kerf fixes the back cut once sawing starts
  for (const id of ['backHeight', 'backSkew']) $<HTMLInputElement>(id).disabled = backDepth > 0

  if (phase === 'back') judge(cut)
  view.drawCuts(tree, cut, phase !== 'notch', phase === 'back', phase === 'falling' && result.cause === 'split')
  drawTop(cut)

  $<HTMLButtonElement>('wedge').disabled = !canWedge(tree, cut) || wedgeLift >= MAX_WEDGE_LIFT
  $('stats').textContent = phase === 'notch'
    ? ''
    : `Back cut ${cm(backDepth)}, hinge ${cm(Math.max(0, notchLine(tree, cut) - backLine(tree, cut, 0)))}, wedge ${cm(wedgeLift)}`
}

function judge(cut: Cut): void {
  const wasPinched = result?.status === 'pinched'
  result = evaluate(tree, cut)

  if (result.status === 'falling') {
    phase = 'falling'
    sawing = false
    $('message').textContent = result.cause === 'split' ? 'Barber chair! The trunk splits!' : 'Timber!'
    $<HTMLFieldSetElement>('back').disabled = true
    fall = createFall(tree, cut, result, view.shownTilt(tree, cut))
    view.startTearing(tree, cut, result.cause === 'split')
    view.viewHinge(cut.aim)
  } else if (result.status === 'pinched') {
    sawing = false
    $('message').textContent = canWedge(tree, cut)
      ? wedgeLift >= MAX_WEDGE_LIFT
        ? 'Saw stuck, and the wedge is all the way in. Try again with another notch direction.'
        : 'Saw stuck! The tree sat back and closed the cut. Hit the wedge to lift it.'
      : 'Saw stuck, and the cut is too shallow for a wedge. Try again with another notch direction.'
  } else if (wasPinched) {
    $('message').textContent = 'Saw is free. Keep sawing.'
  } else if (result.load < PINCH_LOAD / 2) {
    $('message').textContent = 'The cut is closing. Use the wedge before the saw gets stuck.'
  } else {
    $('message').textContent = result.load > 0.5 ? 'The tree starts to move...' : ''
  }
}

function drawTop(cut: Cut): void {
  const scale = 100 / tree.diameter
  const clipped = (x1: number, x2: number, x3: number, x4: number) =>
    `<polygon points="-50,${-x1 * scale} 50,${-x2 * scale} 50,${-x3 * scale} -50,${-x4 * scale}" fill="#3a2a1c" clip-path="url(#disc)"/>`
  const radius = tree.diameter / 2
  const notch = notchLine(tree, cut)
  const left = backLine(tree, cut, -radius)
  const right = backLine(tree, cut, radius)
  $('top').innerHTML = `<clipPath id="disc"><circle r="50"/></clipPath>
    <circle r="52" fill="#6b4a32"/><circle r="50" fill="#e2bd80"/>
    ${clipped(radius, radius, notch, notch)}
    ${backDepth > 0 ? clipped(left, right, -radius * 3, -radius * 3) : ''}`
}

function land(): void {
  phase = 'done'
  const error = Math.atan2(Math.sin(result.heading), Math.cos(result.heading))
  const miss = Math.abs(deg(error))
  const why = {
    hinge: 'The hinge held and steered the fall.',
    torn: 'Side lean tore the hinge, so the tree went with its weight.',
    noHinge: 'You cut through the hinge, so nothing steered the tree.',
    split: 'Barber chair! Too much lean on a thick hinge split the trunk. In real life this kills.',
  }[result.cause!]
  const verdict = miss <= 3 ? 'Right on the stake.' : `Missed the stake by ${side(deg(error))}.`
  $('message').textContent = `${verdict} ${why}`
}

let last = performance.now()
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now

  if (phase === 'back' && sawing) {
    backDepth += SAW_SPEED * dt
    update()
  } else if (phase === 'falling') {
    advance(fall, dt)
    view.showFall(fall, rad(value('aim')), dt)
    if (fall.angle > 0.5 && !wideView) {
      wideView = true
      view.viewFall(fall.heading)
    }
    if (fall.resting) land()
  }
  view.showWedge(tree, readCut(), phase === 'back', dt)
  view.render(dt)
  requestAnimationFrame(frame)
}

function startSaw(): void {
  if (phase === 'back' && result.status !== 'pinched' && !view.isStriking()) sawing = true
}

function hitWedge(): void {
  if (phase !== 'back' || view.isStriking() || wedgeLift >= MAX_WEDGE_LIFT || !canWedge(tree, readCut())) return
  sawing = false
  view.strikeWedge(() => {
    wedgeLift = Math.min(MAX_WEDGE_LIFT, wedgeLift + WEDGE_HIT)
    update()
  })
}

for (const id of inputs) $(id).addEventListener('input', update)
$('cutNotch').addEventListener('click', () => {
  phase = 'back'
  view.viewCut(rad(value('aim')))
  update()
})
$('saw').addEventListener('pointerdown', startSaw)
$('wedge').addEventListener('click', hitWedge)
$('retry').addEventListener('click', start)
$('next').addEventListener('click', newTree)
for (const event of ['pointerup', 'pointercancel', 'blur']) {
  window.addEventListener(event, () => { sawing = false })
}
window.addEventListener('keydown', (event) => {
  if (event.code === 'Space' && phase === 'back') {
    event.preventDefault()
    startSaw()
  }
  if (event.code === 'KeyW' && !event.repeat) hitWedge()
})
window.addEventListener('keyup', (event) => {
  if (event.code !== 'Space') return
  // releasing Space would click a focused button
  if (phase !== 'notch') event.preventDefault()
  sawing = false
})

newTree()
requestAnimationFrame(frame)

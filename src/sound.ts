// Every sound is synthesised, there are no audio files.

interface Burst {
  gain: number
  /** Seconds until it fades out */
  decay: number
  type: BiquadFilterType
  frequency: number
  q?: number
  delay?: number
}

const between = (min: number, max: number) => min + Math.random() * (max - min)

export class Sound {
  private readonly context: BaseAudioContext
  private readonly master: GainNode
  private readonly noise: AudioBuffer
  private readonly motor: { pitch: ConstantSourceNode; whine: GainNode; chips: GainNode }
  private readonly air: { gain: GainNode; filter: BiquadFilterNode }
  private sawing = false
  private lastSpin = 0
  private held = true
  private nextRustle = 0

  constructor(context: BaseAudioContext) {
    this.context = context
    const limiter = new DynamicsCompressorNode(context, { threshold: -14, ratio: 8, attack: 0.002, release: 0.2 })
    this.master = new GainNode(context, { gain: 0.8 })
    this.master.connect(limiter).connect(context.destination)

    this.noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
    const samples = this.noise.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1

    this.motor = this.buildMotor()
    const filter = new BiquadFilterNode(context, { type: 'bandpass', frequency: 250, Q: 0.6 })
    const gain = new GainNode(context, { gain: 0 })
    this.loop().connect(filter).connect(gain).connect(this.master)
    this.air = { gain, filter }
  }

  set muted(muted: boolean) {
    this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.context.currentTime, 0.02)
  }

  private loop(): AudioBufferSourceNode {
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise, loop: true })
    source.start(0, Math.random() * 2)
    return source
  }

  /** Electric motor: gear whine with overtones, and the chain chewing wood on top */
  private buildMotor() {
    const { context } = this
    const pitch = new ConstantSourceNode(context, { offset: 60 })
    pitch.start()

    const whine = new GainNode(context, { gain: 0 })
    const soft = new BiquadFilterNode(context, { type: 'lowpass', frequency: 3800, Q: 0.4 })
    whine.connect(soft).connect(this.master)
    const voices: [number, OscillatorType, number][] = [[1, 'sawtooth', 0.16], [2.01, 'triangle', 0.1], [5.98, 'sine', 0.09], [9.03, 'sine', 0.035]]
    for (const [ratio, type, gain] of voices) {
      const voice = new OscillatorNode(context, { type, frequency: 0 })
      pitch.connect(new GainNode(context, { gain: ratio })).connect(voice.frequency)
      voice.connect(new GainNode(context, { gain })).connect(whine)
      voice.start()
    }

    const chips = new GainNode(context, { gain: 0 })
    // cutters hit the wood one by one, so the noise flutters
    const flutter = new GainNode(context, { gain: 0.6 })
    const cutters = new OscillatorNode(context, { type: 'square', frequency: 96 })
    cutters.connect(new GainNode(context, { gain: 0.4 })).connect(flutter.gain)
    cutters.start()
    this.loop().connect(new BiquadFilterNode(context, { type: 'bandpass', frequency: 1500, Q: 0.5 })).connect(flutter)
    flutter.connect(chips).connect(this.master)
    return { pitch, whine, chips }
  }

  saw(running: boolean): void {
    if (running === this.sawing) return
    this.sawing = running
    const now = this.context.currentTime
    const { pitch, whine, chips } = this.motor
    for (const param of [pitch.offset, whine.gain, chips.gain]) param.cancelScheduledValues(now)
    if (running) {
      // spins up free, then the wood slows it down
      pitch.offset.setTargetAtTime(265, now, 0.05)
      pitch.offset.setTargetAtTime(218, now + 0.22, 0.12)
      whine.gain.setTargetAtTime(0.5, now, 0.03)
      chips.gain.setTargetAtTime(0.34, now + 0.12, 0.06)
    } else {
      pitch.offset.setTargetAtTime(50, now, 0.07)
      whine.gain.setTargetAtTime(0, now + 0.05, 0.06)
      chips.gain.setTargetAtTime(0, now, 0.03)
    }
  }

  private burst({ gain, decay, type, frequency, q = 0.8, delay = 0 }: Burst): void {
    const start = this.context.currentTime + delay
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise })
    const level = new GainNode(this.context, { gain: 0 })
    level.gain.setValueAtTime(0, start)
    level.gain.linearRampToValueAtTime(gain, start + 0.0015)
    level.gain.exponentialRampToValueAtTime(0.0001, start + 0.0015 + decay)
    source.connect(new BiquadFilterNode(this.context, { type, frequency, Q: q })).connect(level).connect(this.master)
    source.start(start, Math.random() * 1.2, decay + 0.01)
  }

  private tone(from: number, to: number, gain: number, decay: number, delay = 0): void {
    const start = this.context.currentTime + delay
    const voice = new OscillatorNode(this.context, { frequency: from })
    voice.frequency.setValueAtTime(from, start)
    voice.frequency.exponentialRampToValueAtTime(to, start + decay * 0.6)
    const level = new GainNode(this.context, { gain: 0 })
    level.gain.setValueAtTime(0, start)
    level.gain.linearRampToValueAtTime(gain, start + 0.002)
    level.gain.exponentialRampToValueAtTime(0.0001, start + 0.002 + decay)
    voice.connect(level).connect(this.master)
    voice.start(start)
    voice.stop(start + decay + 0.02)
  }

  /** Steel axe on a plastic wedge, the trunk answers with a dull knock */
  wedge(): void {
    this.burst({ gain: 0.9, decay: 0.035, type: 'bandpass', frequency: 1300 })
    this.tone(210, 120, 0.7, 0.14)
    const ring = between(0.97, 1.03)
    for (const [frequency, gain, decay] of [[1870, 0.13, 0.32], [2930, 0.08, 0.24], [4710, 0.05, 0.15]]) {
      this.tone(frequency * ring, frequency * ring * 0.998, gain, decay)
    }
  }

  kickback(): void {
    this.saw(false)
    this.burst({ gain: 1, decay: 0.09, type: 'bandpass', frequency: 900 })
    this.tone(420, 90, 0.5, 0.18)
    // chain brake snaps, then the saw rattles
    this.burst({ gain: 0.8, decay: 0.02, type: 'highpass', frequency: 2600, delay: 0.07 })
    for (let i = 0; i < 4; i++) {
      this.burst({ gain: 0.25, decay: 0.03, type: 'bandpass', frequency: between(1800, 3400), delay: 0.13 + i * 0.05 })
    }
  }

  /** A few fibres snap right after each other */
  crack(strength: number): void {
    const snaps = 1 + Math.floor(strength * 7)
    for (let i = 0; i < snaps; i++) {
      this.burst({
        gain: between(0.3, 0.9) * (0.25 + strength * 0.75),
        decay: between(0.006, 0.03),
        type: 'bandpass',
        frequency: between(700, 3200),
        q: 1.6,
        delay: i === 0 ? 0 : Math.random() * 0.12 * strength,
      })
    }
    if (strength > 0.5) this.tone(170, 70, strength * 0.6, 0.16)
  }

  thud(strength: number): void {
    this.tone(85, 34, strength, 0.35 + strength * 0.5)
    this.burst({ gain: strength * 1.2, decay: 0.18 + strength * 0.4, type: 'lowpass', frequency: 260 })
  }

  private rustle(): void {
    if (this.context.currentTime < this.nextRustle) return
    this.nextRustle = this.context.currentTime + 0.03
    this.burst({ gain: 0.35, decay: between(0.2, 0.5), type: 'bandpass', frequency: between(1500, 4200), q: 0.5 })
    if (Math.random() < 0.6) this.crack(0.25)
  }

  /** The notch piece lands a moment after it slid out. */
  piece(): void {
    this.burst({ gain: 0.3, decay: 0.12, type: 'bandpass', frequency: 600 })
    for (const [delay, gain] of [[0.78, 0.5], [0.93, 0.2]]) {
      this.tone(190, 110, gain, 0.09, delay)
      this.burst({ gain: gain * 0.8, decay: 0.05, type: 'lowpass', frequency: 500, delay })
    }
  }

  startFall(split: boolean): void {
    this.saw(false)
    this.lastSpin = 0
    this.held = true
    this.crack(split ? 1 : 0.5)
    if (split) for (let i = 0; i < 5; i++) this.burst({ gain: 0.9, decay: 0.05, type: 'bandpass', frequency: 900, delay: i * 0.07 })
  }

  /** Follow the falling tree: creaking hinge, rush of air, branches and the final blow. */
  fall(spin: number, held: boolean, impacts: number, seconds: number): void {
    const now = this.context.currentTime
    const speed = Math.abs(spin)
    this.air.gain.gain.setTargetAtTime(Math.min(0.75, speed ** 2 * 0.9), now, 0.08)
    this.air.filter.frequency.setTargetAtTime(220 + speed * 750, now, 0.08)

    if (held && Math.random() < (2.5 + speed * 28) * seconds) this.crack(between(0.08, 0.45))
    if (this.held && !held) this.crack(1)
    this.held = held

    if (impacts > 0) this.rustle()
    const stopped = this.lastSpin - spin
    if (stopped > 0.06) this.thud(Math.min(1, 0.35 + stopped * 1.6))
    this.lastSpin = spin
  }

  quiet(): void {
    this.saw(false)
    this.air.gain.gain.setTargetAtTime(0, this.context.currentTime, 0.1)
  }
}

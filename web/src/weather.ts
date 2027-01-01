// The glass is in screen space. Falling streaks and individual beads are
// independent, and only beads inside the blades' swept area get cleared.
export function windshield(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  let W = 1,
    H = 1,
    cycle = 0,
    last = 0,
    stopped = true
  const beads: { x: number; y: number; r: number; v: number }[] = []
  const streaks = Array.from({ length: 320 }, () => ({
    x: Math.random(),
    y: Math.random(),
    q: Math.random(),
  }))
  const sprite = document.createElement('canvas')
  sprite.width = sprite.height = 48
  const g = sprite.getContext('2d')!
  const fill = g.createRadialGradient(24, 16, 1, 24, 24, 21)
  fill.addColorStop(0, 'rgba(8,10,26,.1)')
  fill.addColorStop(0.58, 'rgba(9,12,30,.19)')
  fill.addColorStop(0.86, 'rgba(131,168,240,.3)')
  fill.addColorStop(1, 'rgba(0,0,9,.58)')
  g.fillStyle = fill
  g.beginPath()
  g.ellipse(24, 24, 18, 21, 0, 0, 2 * Math.PI)
  g.fill()
  g.strokeStyle = '#e2f2ffea'
  g.lineWidth = 3.4
  g.beginPath()
  g.arc(23, 23, 14, 0.62, 1.95)
  g.stroke()
  g.fillStyle = '#ddedff'
  g.beginPath()
  g.arc(17, 12, 3, 0, Math.PI * 2)
  g.fill()
  function drop() {
    return {
      x: Math.random() * W,
      y: Math.random() * H * 0.8,
      r: 1.6 + Math.random() ** 3 * 6,
      v: Math.random() ** 4,
    }
  }
  function resize() {
    W = canvas.clientWidth
    H = canvas.clientHeight
    const ratio = Math.min(1.5, devicePixelRatio)
    canvas.width = W * ratio
    canvas.height = H * ratio
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    beads.length = 0
    for (let i = 0; i < Math.min((W * H) / 1450, 900); i++) beads.push(drop())
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  return {
    draw(dt: number, speed: number, enabled: boolean) {
      if (stopped && !enabled) return
      ctx.clearRect(0, 0, W, H)
      stopped = !enabled
      if (!enabled) return
      cycle = (cycle + dt) % 4.65
      const angle = 0.024 - Math.pow(Math.sin(Math.min(1, cycle / 1.53) * Math.PI), 2) * 1.69
      const len = Math.min(H * 0.679, W * 0.573),
        y = H * 0.747
      const pivots = [W * 0.053, W * 0.46]
      ctx.lineWidth = 0.85
      ctx.strokeStyle = 'rgba(185,216,255,.25)'
      ctx.beginPath()
      for (const s of streaks) {
        const x = s.x * W,
          sy = s.y * H,
          dx = (s.x - 0.52) * (speed * 0.47) + 2,
          dy = 5 + s.q * 17
        ctx.moveTo(x, sy)
        ctx.lineTo(x + dx, sy + dy)
        s.y += dt * (0.45 + s.q * 1.1)
        s.x += dt * dx * 0.037
        if (s.y > 0.8 || s.x < 0 || s.x > 1) {
          s.y = -0.02
          s.x = Math.random()
        }
      }
      ctx.stroke()
      const limit = Math.min((W * H) / 1240, 1050)
      for (let i = 0; i < Math.ceil(limit * dt * 0.36) && beads.length < limit; i++) beads.push(drop())
      for (let i = beads.length - 1; i >= 0; i--) {
        const b = beads[i]
        b.y += b.v * dt * b.r * 4.3
        b.x += (b.x / W - 0.5) * dt * speed * 0.38 * b.v
        if (
          b.y > H * 0.8 ||
          pivots.some((p) => {
            const x = b.x - p,
              z = b.y - y,
              rad = Math.hypot(x, z),
              a = Math.atan2(z, x)
            return (
              rad < len &&
              rad > len * 0.14 &&
              a > Math.min(angle, last) - 0.04 &&
              a < Math.max(angle, last) + 0.04
            )
          })
        ) {
          beads.splice(i, 1)
          continue
        }
        const r = b.r
        ctx.globalAlpha = 0.81
        ctx.drawImage(sprite, b.x - r, b.y - r, r * 2, r * (2 + 0.63 * b.v))
      }
      ctx.globalAlpha = 1
      last = angle
      for (const x of pivots) {
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(angle)
        ctx.lineCap = 'round'
        for (const [w, color, start, end] of [
          [7, '#040815', 0, 0.69],
          [3, '#212b42', 0, 0.71],
          [9, '#050715', 0.16, 1],
          [1.5, '#4e6178', 0.165, 0.99],
        ] as const) {
          ctx.strokeStyle = color
          ctx.lineWidth = w
          ctx.beginPath()
          ctx.moveTo(start * len, 0)
          ctx.lineTo(end * len, 0)
          ctx.stroke()
        }
        ctx.restore()
      }
    },
    dispose() {
      observer.disconnect()
    },
  }
}

// A filtered road rumble and roof patter share one audio context.
export function cabin() {
  const audio = new AudioContext()
  const noise = audio.createBuffer(1, audio.sampleRate * 4, audio.sampleRate)
  const samples = noise.getChannelData(0)
  for (let i = 0; i < samples.length; i++) {
    samples[i] = (Math.random() * 2 - 1) * 0.52
    if (Math.random() < 0.003)
      for (let j = 0; j < 90 && i - j >= 0; j++)
        samples[i - j] += Math.sin(j * 0.19) * Math.exp(-j * 0.041) * 0.75
  }
  const source = audio.createBufferSource()
  source.buffer = noise
  source.loop = true
  function output(freq: number) {
    const filter = audio.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = freq
    const gain = audio.createGain()
    gain.gain.value = 0
    source.connect(filter).connect(gain).connect(audio.destination)
    return gain.gain
  }
  const rain = output(3200),
    road = output(165)
  const motor = audio.createOscillator(),
    engine = audio.createGain()
  motor.type = 'triangle'
  engine.gain.value = 0
  motor.connect(engine).connect(audio.destination)
  motor.start()
  source.start()
  audio.resume().catch(() => {})
  return {
    update(speed: number, raining: boolean, volume: number) {
      const t = audio.currentTime
      motor.frequency.setTargetAtTime(38 + speed * 0.79, t, 0.24)
      engine.gain.setTargetAtTime(volume * (0.008 + speed * 0.00024), t, 0.18)
      road.setTargetAtTime(volume * speed * 0.0026, t, 0.22)
      rain.setTargetAtTime(volume * (raining ? 0.077 : 0), t, 0.16)
    },
    dispose() {
      source.stop()
      motor.stop()
      void audio.close()
    },
  }
}

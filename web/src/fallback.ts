import type { Events, Viewport, Lot, Building } from './types'
import { clamp, random as randomSource } from './layout'

type Point = { x: number; y: number }
type Hit = { path: string; outline: Path2D }
const startAngle = 0.69,
  startPitch = 0.56,
  overhead = Math.PI / 2

function polygon(...points: Point[]) {
  const shape = new Path2D()
  for (const p of points) shape.lineTo(p.x, p.y)
  shape.closePath()
  return shape
}

function palette(color: string) {
  const n = parseInt(color.slice(1), 16)
  const tint = (weight: number, base = [9, 17, 34]) => {
    const channel = (i: number) => Math.round(base[i] + (((n >> (16 - 8 * i)) & 255) - base[i]) * weight)
    return 'rgb(' + channel(0) + ',' + channel(1) + ',' + channel(2) + ')'
  }
  return {
    dim: tint(0.09),
    shade: tint(0.21),
    light: tint(0.38),
    roof: tint(0.77),
    trim: tint(0.55),
    lamp: tint(0.64, [236, 252, 255]),
    color,
  }
}

export function fallback(canvas: HTMLCanvasElement, events: Events): Viewport {
  const ctx = canvas.getContext('2d', { alpha: false })!
  const abort = new AbortController()
  const { signal } = abort
  const colors = new Map<string, ReturnType<typeof palette>>()
  let lots: Lot[] = [],
    buildings: Building[] = [],
    span = 1,
    hits: Hit[] = []
  let selected: string | null = null,
    highlighted: string | null = null,
    hovered: string | null = null
  let width = 1,
    height = 1,
    dpr = 1,
    scale = 1,
    cx = 0,
    cy = 0
  let homeY = 1,
    diameter = 1,
    topDown = false,
    autoOrbit = false,
    frame = 0,
    previousTime = 0
  const camera = { angle: startAngle, pitch: startPitch, x: 0, y: 1, z: 0, zoom: 1 }
  const target = { ...camera }
  let sin = 0,
    cos = 0,
    tilt = 0,
    rise = 0
  const pointers = new Map<number, Point>()
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let dragged = false,
    origin = { x: 0, y: 0 }

  function project(x: number, z: number, h = 0): Point {
    x -= camera.x
    z -= camera.z
    return {
      x: cx + (x * cos - z * sin) * scale,
      y: cy + ((x * sin + z * cos) * tilt - (h - camera.y) * rise) * scale,
    }
  }

  function paintGround() {
    const sky = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(width, height) * 0.63)
    sky.addColorStop(0, '#112942')
    sky.addColorStop(0.58, '#0a1525')
    sky.addColorStop(1, '#070d18')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, width, height)
    const random = randomSource(423)
    ctx.fillStyle = '#86b9e053'
    for (let i = 0; i < (width * height) / 3300; i++) {
      const size = 0.5 + random()
      ctx.fillRect(width * random(), height * random(), size, size)
    }

    // The local axes now lie on the road surface in world units.
    ctx.save()
    const center = project(0, 0)
    ctx.transform(cos * scale, sin * tilt * scale, -sin * scale, cos * tilt * scale, center.x, center.y)
    const step = Math.max(2, 2 ** Math.ceil(Math.log2(30 / scale)))
    const r = Math.hypot(width, height) / (scale * tilt) + step
    const ox = Math.round(camera.x / step) * step,
      oz = Math.round(camera.z / step) * step
    ctx.strokeStyle = '#5798bf20'
    ctx.lineWidth = 0.85 / scale
    ctx.beginPath()
    for (let i = 0; i <= Math.ceil(r / step); i++) {
      for (const s of i ? [1, -1] : [1]) {
        ctx.moveTo(ox + s * i * step, oz - r)
        ctx.lineTo(ox + s * i * step, oz + r)
        ctx.moveTo(ox - r, oz + s * i * step)
        ctx.lineTo(ox + r, oz + s * i * step)
      }
    }
    ctx.stroke()
    for (const b of lots) {
      ctx.fillStyle = '#081222'
      ctx.fillRect(b.x - b.w / 2 - 0.3, b.z - b.d / 2 - 0.3, b.w + 0.6, b.d + 0.6)
    }
    for (const b of lots) {
      const x = b.x - b.w / 2,
        z = b.z - b.d / 2
      ctx.fillStyle = '#1c3045'
      ctx.fillRect(x, z, b.w, b.d)
      ctx.strokeStyle = '#53728d'
      ctx.lineWidth = 0.024
      ctx.strokeRect(x, z, b.w, b.d)
      ctx.strokeStyle = '#344d63'
      ctx.setLineDash([0.12, 0.13])
      ctx.strokeRect(x - 0.17, z - 0.17, b.w + 0.34, b.d + 0.34)
      ctx.setLineDash([])
      for (let side = 0; side < 2; side++) {
        const lamp = side ? '#ff9f70' : '#9feaff'
        const sx = x + (side ? b.w + 0.09 : -0.09),
          sz = z + (side ? -0.09 : b.d + 0.09)
        const tx = x + random() * (b.w - 0.3),
          tz = z + random() * (b.d - 0.3)
        ctx.fillStyle = lamp + '33'
        ctx.fillRect(sx - 0.04, tz - 0.04, 0.1, 0.34)
        ctx.fillRect(tx - 0.04, sz - 0.04, 0.34, 0.1)
        ctx.fillStyle = lamp
        ctx.fillRect(sx, tz, 0.036, 0.17)
        ctx.fillRect(tx, sz, 0.17, 0.036)
      }
    }
    ctx.fillStyle = '#02091388'
    for (const b of buildings) ctx.fillRect(b.x - b.w / 2 - 0.09, b.z - b.d / 2, b.w + 0.08, b.d + 0.13)
    ctx.restore()
  }

  function paintTower(b: Building) {
    const halfX = (Math.sign(sin || 1) * b.w) / 2,
      halfZ = (Math.sign(cos || 1) * b.d) / 2
    const a = project(b.x - halfX, b.z + halfZ, b.h)
    const front = project(b.x + halfX, b.z + halfZ, b.h)
    const c = project(b.x + halfX, b.z - halfZ, b.h)
    const back = project(b.x - halfX, b.z - halfZ, b.h)
    const h = b.h * scale * rise
    if (back.y > height || front.y + h < 0 || Math.min(a.x, c.x) > width || Math.max(a.x, c.x) < 0) return
    const lower = (p: Point) => ({ x: p.x, y: p.y + h })
    const active = selected === b.path || highlighted === b.path || hovered === b.path
    const dim = b.muted && !active
    const key = dim ? '#354d63' : b.color
    if (!colors.has(key)) colors.set(key, palette(key))
    const ink = colors.get(key)!

    function wall(p: Point, length: number, lit: boolean) {
      const dx = front.x - p.x,
        dy = front.y - p.y
      if (Math.abs(dx) < 0.1 || h < 0.1) return
      ctx.save()
      // Draw the facade in screen pixels and shear it to match the roof edge.
      ctx.transform(Math.sign(dx), dy / Math.abs(dx), 0, 1, p.x, p.y)
      const w = Math.abs(dx)
      const shade = ctx.createLinearGradient(0, 0, 0, h)
      shade.addColorStop(0, lit ? ink.light : ink.shade)
      shade.addColorStop(1, lit ? ink.shade : ink.dim)
      ctx.fillStyle = shade
      ctx.fillRect(0, 0, w + 0.3, h)
      if (!dim && w > 2 && h > 2) {
        // The two facades keep independent patterns, even when one is edge-on.
        const random = randomSource(b.seed ^ (lit ? 0 : 0x3c429))
        const cellSize = scale < 12 ? 0.32 : b.seed % 3 ? 0.155 : 0.21
        const cols = Math.max(1, Math.round(length / cellSize))
        const rows = Math.max(1, Math.round(b.h / (scale < 12 ? 0.4 : 0.185)))
        const cell = w / cols,
          floor = h / rows
        const ribbon = (b.seed & 3) === 1
        ctx.fillStyle = '#030c1b66'
        if (floor > 2) for (let y = 0; y < rows; y++) ctx.fillRect(0, (y + 0.24) * floor, w, floor * 0.48)
        const density = 0.25 + random() * 0.34
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            const n = random()
            if (n > density) continue
            ctx.fillStyle = n < 0.038 ? '#fff1cb' : n < 0.18 ? ink.lamp : ink.color
            ctx.fillRect((x + 0.19) * cell, (y + 0.26) * floor, cell * (ribbon ? 0.83 : 0.58), floor * 0.41)
          }
        }
        ctx.fillStyle = ink.trim
        ctx.fillRect(0, 0, w, Math.min(0.035 * scale, h * 0.1))
      }
      ctx.restore()
    }

    wall(a, b.w, true)
    wall(c, b.d, false)
    const roof = polygon(a, front, c, back)
    ctx.fillStyle = dim ? ink.shade : active ? ink.lamp : b.markers ? '#ffaa34' : ink.roof
    ctx.fill(roof)
    ctx.strokeStyle = dim ? ink.trim : ink.lamp
    ctx.lineWidth = clamp(scale * 0.022, 0.45, 1.8)
    ctx.stroke(roof)
    if (!dim && scale > 12) {
      const pivot = project(b.x, b.z, b.h)
      ctx.save()
      ctx.transform(cos * scale, sin * tilt * scale, -sin * scale, cos * tilt * scale, pivot.x, pivot.y)
      ctx.strokeStyle = '#091d3d66'
      ctx.lineWidth = 0.025
      ctx.strokeRect(-b.w * 0.39, -b.d * 0.39, b.w * 0.78, b.d * 0.78)
      if (b.seed % 4) {
        ctx.fillStyle = ink.shade
        ctx.fillRect(-b.w * 0.18, -b.d * 0.21, b.w * 0.38, b.d * 0.35)
        ctx.fillStyle = ink.trim
        ctx.fillRect(-b.w * 0.18, -b.d * 0.24, b.w * 0.34, b.d * 0.27)
      }
      ctx.restore()
      if (b.h > 2.7 && b.seed % 2 && rise > 0.1) {
        const mast = scale * rise * 0.38
        ctx.fillStyle = ink.lamp
        ctx.fillRect(pivot.x - 0.55, pivot.y - mast, 1.1, mast)
        ctx.fillStyle = '#ff796d'
        ctx.fillRect(pivot.x - 1.2, pivot.y - mast - 1.2, 2.4, 2.4)
      }
    }
    if (!dim) hits.push({ path: b.path, outline: polygon(back, a, lower(a), lower(front), lower(c), c) })
  }

  function draw() {
    const rect = canvas.getBoundingClientRect()
    width = Math.max(rect.width, 1)
    height = Math.max(rect.height, 1)
    dpr = Math.min(2, window.devicePixelRatio || 1)
    if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr)
    if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const desktop = width >= 900
    cx = width * (desktop ? 0.54 : 0.5)
    cy = height * (desktop ? 0.48 : 0.46)
    sin = Math.sin(camera.angle)
    cos = Math.cos(camera.angle)
    tilt = Math.sin(camera.pitch)
    rise = Math.cos(camera.pitch)
    const availableW = desktop ? width - 310 : width * 0.95
    const availableH = Math.max(height - 220, height * 0.54)
    const verticalSpan = diameter * tilt + 2 * homeY * rise
    scale = Math.min(availableW / diameter, availableH / Math.max(1, verticalSpan)) * camera.zoom
    paintGround()
    hits = []
    buildings.sort((a, b) => (a.x - b.x) * sin + (a.z - b.z) * cos)
    for (const b of buildings) paintTower(b)
    for (const hit of hits) {
      if (hit.path !== selected && hit.path !== hovered && hit.path !== highlighted) continue
      ctx.save()
      ctx.strokeStyle = hit.path === selected ? '#f6ffff' : '#91ebff'
      ctx.shadowColor = '#41cbff'
      ctx.shadowBlur = 9 * dpr
      ctx.lineWidth = 2
      ctx.stroke(hit.outline)
      ctx.restore()
    }
    events.angle(camera.angle)
  }

  function invalidate() {
    if (!frame && !signal.aborted) frame = requestAnimationFrame(animate)
  }

  function animate(now: number) {
    frame = 0
    const dt = clamp(now - previousTime, 1, 50)
    previousTime = now
    const rotating = autoOrbit && !pointers.size
    if (rotating) target.angle += 0.00013 * dt
    const rate = reducedMotion.matches || pointers.size ? 1 : 1 - Math.exp(-dt / 90)
    let moving = rotating
    for (const key of Object.keys(camera) as (keyof typeof camera)[]) {
      const difference = target[key] - camera[key]
      if (Math.abs(difference) < 0.00015 || rate === 1) camera[key] = target[key]
      else {
        camera[key] += difference * rate
        moving = true
      }
    }
    draw()
    if (moving) invalidate()
  }

  function home() {
    topDown = false
    camera.angle =
      startAngle + Math.atan2(Math.sin(camera.angle - startAngle), Math.cos(camera.angle - startAngle))
    Object.assign(target, { angle: startAngle, pitch: startPitch, x: 0, y: homeY, z: 0, zoom: 1 })
    invalidate()
  }

  function select(path: string | null, fly: boolean) {
    selected = path
    const b = fly && path && buildings.find((item) => item.path === path)
    if (b) {
      target.x = b.x
      target.z = b.z
      target.y = b.h / 2
      target.zoom = clamp(span / (b.h * 1.55 + 3), 1.25, 7)
    }
    invalidate()
  }

  function zoom(factor: number) {
    target.zoom = clamp(target.zoom * factor, 0.35, Math.max(8, span / 2))
    invalidate()
  }

  function pan(dx: number, dy: number) {
    target.x -= (dx * cos + (dy * sin) / tilt) / scale
    target.z -= (-dx * sin + (dy * cos) / tilt) / scale
    invalidate()
  }

  function pathAt(e: PointerEvent | MouseEvent) {
    const rect = canvas.getBoundingClientRect()
    const x = (e.clientX - rect.left) * dpr,
      y = (e.clientY - rect.top) * dpr
    for (let i = hits.length - 1; i >= 0; i--) {
      if (ctx.isPointInPath(hits[i].outline, x, y)) return hits[i].path
    }
    return null
  }

  function hover(path: string | null, x = 0, y = 0) {
    if (hovered !== path) invalidate()
    hovered = path
    canvas.style.cursor = pointers.size ? 'grabbing' : path ? 'pointer' : 'grab'
    events.hover(path, x, y)
  }

  const oldTouch = canvas.style.touchAction,
    oldCursor = canvas.style.cursor
  canvas.style.touchAction = 'none'
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      canvas.setPointerCapture(e.pointerId)
      origin = { x: e.clientX, y: e.clientY }
      pointers.set(e.pointerId, origin)
      dragged = pointers.size > 1 || e.button !== 0
      hover(null)
    },
    { signal },
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      const old = pointers.get(e.pointerId)
      const x = e.clientX,
        y = e.clientY
      if (!old) {
        if (e.pointerType !== 'touch') hover(pathAt(e), x, y)
        return
      }
      if (!dragged && Math.hypot(x - origin.x, y - origin.y) < 4) return
      dragged = true
      pointers.set(e.pointerId, { x, y })
      const dx = x - old.x,
        dy = y - old.y
      const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)?.[1]
      if (other) {
        const distance = Math.hypot(old.x - other.x, old.y - other.y)
        if (distance > 4) zoom(Math.hypot(x - other.x, y - other.y) / distance)
        pan(dx / 2, dy / 2)
      } else if (e.shiftKey || e.buttons & 6) pan(dx, dy)
      else {
        target.angle -= dx * 0.007
        if (!topDown) target.pitch = clamp(target.pitch + dy * 0.006, 0.22, 1.35)
        invalidate()
      }
    },
    { signal },
  )
  function release(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return
    if (!dragged && e.type === 'pointerup') events.pick(pathAt(e))
    if (!pointers.size) {
      canvas.style.cursor = 'grab'
      invalidate()
    }
  }
  canvas.addEventListener('pointerup', release, { signal })
  canvas.addEventListener('pointercancel', release, { signal })
  canvas.addEventListener('lostpointercapture', release, { signal })
  canvas.addEventListener('pointerleave', () => hover(null), { signal })
  canvas.addEventListener(
    'dblclick',
    (e) => {
      const path = pathAt(e)
      if (path) events.pick(path, true)
    },
    { signal },
  )
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1
      zoom(Math.exp(clamp(-e.deltaY * units * 0.0014, -0.6, 0.6)))
      hover(null)
    },
    { passive: false, signal },
  )
  const observer = new ResizeObserver(invalidate)
  observer.observe(canvas)

  return {
    set(nextLots, nextBuildings, nextSpan, reset) {
      lots = nextLots
      buildings = nextBuildings.slice()
      if (reset || span !== nextSpan) {
        span = Math.max(1, nextSpan)
        // Fixed footprint across the timeline and all rotation angles.
        diameter = Math.max(
          span,
          ...lots.map((l) => Math.hypot(2 * Math.abs(l.x) + l.w + 0.6, 2 * Math.abs(l.z) + l.d + 0.6)),
        )
        const top = Math.max(...buildings.map((b) => b.h), 0.3)
        homeY = Math.min(top * 0.5, 1.3 + top * 0.15)
        home()
        Object.assign(camera, target)
      }
      invalidate()
    },
    select,
    zoom,
    home,
    highlight(path) {
      highlighted = path
      invalidate()
    },
    orbit(enabled) {
      autoOrbit = enabled
      invalidate()
    },
    top(enabled) {
      topDown = enabled
      target.pitch = enabled ? overhead : startPitch
      invalidate()
    },
    destroy() {
      abort.abort()
      observer.disconnect()
      cancelAnimationFrame(frame)
      canvas.style.touchAction = oldTouch
      canvas.style.cursor = oldCursor
    },
  }
}

import * as T from 'three'
import { clamp, random } from './layout'
import type { Building, Events, Lot, Viewport } from './types'
import * as shader from './shaders'
import { route, type Options, type DriveInfo } from './route'
import { avenue } from './avenue'

type Part = { x: number; y: number; z: number; w: number; h: number; d: number; kind: number; owner: number }
const v3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const rgb = (s: string) => [1, 3, 5].map((i) => parseInt(s.substring(i, i + 2), 16) / 255)
const defaultAngle = 0.595,
  defaultTilt = 0.545
const identity = new T.Quaternion(),
  matrix = new T.Matrix4()

export function scene(canvas: HTMLCanvasElement, events: Events, gl: WebGL2RenderingContext): Viewport {
  const renderer = new T.WebGLRenderer({ canvas, context: gl, alpha: false, antialias: true })
  const scene = new T.Scene()
  scene.background = new T.Color('#050812')
  const camera = new T.PerspectiveCamera(32, 1, 0.04, 1500)
  const raycaster = new T.Raycaster()
  const clock = { value: 0 },
    space = { value: 16 },
    screen = { value: 600 }
  const ground = new T.Mesh(
    new T.PlaneGeometry(2000, 2000),
    new T.ShaderMaterial({
      vertexShader: shader.floorVertex,
      fragmentShader: shader.floorFragment,
      uniforms: { span: space },
    }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.32
  scene.add(ground)
  const sky = new T.Mesh(
    new T.SphereGeometry(640, 32, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 skyPos;
    void main(){skyPos=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 skyPos;
    void main(){
      vec3 dir=normalize(skyPos);
      float glow=exp(-max(0.,dir.y)*4.);
      vec3 c=vec3(.017,.029,.064)+vec3(.085,.17,.252)*glow;
      vec2 s=vec2(atan(dir.z,dir.x),asin(dir.y))*157.;
      float n=fract(sin(dot(floor(s),vec2(41.53,83.31)))*11876.);
      c+=vec3(.62,.82,1.)*smoothstep(.97,1.,n)*(1.-smoothstep(.02,.16,length(fract(s)-.5)));
      gl_FragColor=vec4(c,1.);
    }`,
    }),
  )
  scene.add(sky)
  const reflection = new T.WebGLRenderTarget(640, 360)
  const mirrorCamera = new T.PerspectiveCamera()
  const uniforms = {
    t: clock,
    night: { value: 0 },
    wet: { value: 1 },
    mirrorPass: { value: 0 },
    resolution: { value: new T.Vector2() },
    reflection: { value: null as T.Texture | null },
  }
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: shader.vertex,
    fragmentShader: shader.fragment,
  })
  const sparkMat = new T.ShaderMaterial({
    vertexShader: shader.sparksVertex,
    fragmentShader: shader.sparksFragment,
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    uniforms: { screen },
  })
  let blocks: T.InstancedMesh | undefined, sparks: T.Points | undefined
  let parts: Part[] = [],
    buildings: Building[] = [],
    lots: Lot[] = [],
    span = 16
  let selected: string | null = null,
    lit: string | null = null
  let spec: T.InstancedBufferAttribute
  let cars: { index: number; lot: Lot; speed: number; start: number }[] = []
  let lights: { index: number; owner: number; dy: number; blink: boolean }[] = []
  let startH: number[] = [],
    animStart = 0,
    animating = false
  const heights = new Map<string, number>()
  let orbiting = false,
    overhead = false,
    rot = defaultAngle,
    pitch = defaultTilt,
    dist = 39
  let target = v3(),
    goal = v3(),
    goalRot = rot,
    goalPitch = pitch,
    goalDist = dist
  let W = 1,
    H = 1,
    dpr = 1,
    t0 = performance.now(),
    frame = 0,
    lastPaint = 0
  let dirty = true,
    userMoved = false
  let trip: ReturnType<typeof route> | undefined, decor: ReturnType<typeof avenue> | undefined
  let options: Options | null = null,
    report: ((i: DriveInfo) => void) | undefined
  function night(opt: Options | null, notify?: (info: DriveInfo) => void) {
    options = opt
    report = notify
    if (decor) {
      scene.remove(decor.group)
      decor.dispose()
      decor = undefined
    }
    trip = undefined
    if (opt) {
      trip = route(lots, buildings)
      decor = avenue(lots, buildings, span)
      scene.add(decor.group)
    }
    if (sparks) sparks.visible = !opt
    // At street scale a pavement is only a few centimetres above the road.
    parts.forEach((p, i) => {
      if (p.kind === 4) setMatrix(i, opt ? { ...p, y: -0.125 } : p, 1)
    })
    if (blocks) blocks.instanceMatrix.needsUpdate = true
    ground.visible = !opt
    uniforms.night.value = opt ? 1 : 0
    camera.fov = opt ? 67 : 32
    camera.near = opt ? 0.012 : 0.04
    resize()
    if (!opt) {
      fit()
      snap()
    }
    dirty = true
  }
  function driveCamera(dt: number) {
    if (!trip || !options) return
    const info = trip.tick(dt, options)
    report?.(info)
    const sway = Math.sin(info.distance * 0.55) * 0.0008
    camera.position.set(info.x, 0.077 + sway, info.z)
    camera.rotation.order = 'YXZ'
    camera.rotation.set(-0.062, -info.yaw, -info.steer * 0.021, 'YXZ')
    camera.updateMatrixWorld()
    decor?.update(options.paused ? 0 : dt, screen.value)
    mirrorCamera.copy(camera)
    mirrorCamera.position.y = -0.02 - camera.position.y
    mirrorCamera.rotation.x = -camera.rotation.x
    mirrorCamera.rotation.z = -camera.rotation.z
    uniforms.mirrorPass.value = 1
    uniforms.reflection.value = null
    renderer.setRenderTarget(reflection)
    renderer.render(scene, mirrorCamera)
    renderer.setRenderTarget(null)
    uniforms.mirrorPass.value = 0
    uniforms.wet.value = options.rain ? 1 : 0.18
    uniforms.reflection.value = reflection.texture
  }
  let walking = false,
    yaw = 0,
    look = 0.26,
    stride = 0
  const held = new Set<string>(),
    eye = v3()
  function drive(key: string, down: boolean) {
    if (down && walking) held.add(key)
    else held.delete(key)
  }
  function releaseKeys() {
    held.clear()
  }
  function walk(yes: boolean) {
    if (walking === yes) return
    walking = yes
    releaseKeys()
    if (yes) {
      orbiting = overhead = false
      // Enter at the end of the busiest central street and look along its axis.
      const zMax = Math.max(...lots.map((l) => l.z + (l.d + 0.66) / 2))
      const roads = lots.flatMap((l) => [l.x - (l.w + 0.66) / 2, l.x + (l.w + 0.66) / 2])
      const road = roads
        .filter(
          (_, i) =>
            Math.abs(lots[Math.floor(i / 2)].z + lots[Math.floor(i / 2)].d * 0.5 + 0.33 - zMax) < 0.01,
        )
        .sort((a, b) => Math.abs(a) - Math.abs(b))[0]
      eye.set(road, 0.185, zMax - 0.22)
      yaw = road > 0 ? 0.14 : -0.14
      look = 0.22
      stride = 0
    }
    camera.fov = yes ? 72 : 32
    resize()
    if (!yes) {
      fit()
      snap()
    }
    dirty = true
  }
  function streetCamera(dt: number) {
    const axis = (a: string, b: string) => Number(held.has(a)) - Number(held.has(b))
    const forward = axis('w', 's'),
      sideways = axis('d', 'a')
    if (forward || sideways) {
      const step = (dt * (held.has('shift') ? 3.7 : 1.75)) / Math.hypot(forward, sideways)
      const dx = step * (sideways * Math.cos(yaw) - forward * Math.sin(yaw))
      const dz = step * (-forward * Math.cos(yaw) - sideways * Math.sin(yaw))
      const clear = (x: number, z: number) =>
        lots.some((l) => Math.abs(x - l.x) <= l.w / 2 + 0.38 && Math.abs(z - l.z) <= l.d / 2 + 0.38) &&
        !buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + 0.055 && Math.abs(z - b.z) < b.d / 2 + 0.055)
      if (clear(eye.x + dx, eye.z)) eye.x += dx
      if (clear(eye.x, eye.z + dz)) eye.z += dz
      stride += dt * 10
    }
    camera.position.copy(eye)
    camera.position.y += Math.sin(stride) * 0.009
    camera.lookAt(
      eye.x - Math.sin(yaw) * Math.cos(look),
      camera.position.y + Math.sin(look),
      eye.z - Math.cos(yaw) * Math.cos(look),
    )
    camera.updateMatrixWorld()
    events.angle(yaw)
  }
  const pointers = new Map<number, T.Vector2>()
  let pointerStart = new T.Vector2(),
    lastTouch = 0,
    dragging = false,
    pan = false
  const pos = new T.Vector3(),
    size = new T.Vector3()
  function updateCamera() {
    const c = Math.cos(pitch)
    camera.position
      .copy(target)
      .addScaledVector(v3(c * Math.sin(rot), Math.sin(pitch), c * Math.cos(rot)), dist)
    camera.lookAt(target)
    camera.updateMatrixWorld()
    events.angle(rot)
  }
  function fit() {
    // Project the whole city at the home angle into the space between the HUDs.
    const a = overhead ? 0 : defaultAngle,
      b = overhead ? Math.PI / 2 - 0.001 : defaultTilt
    const cs = Math.cos(a),
      sn = Math.sin(a),
      ss = Math.sin(b),
      cc = Math.cos(b)
    const points: number[][] = []
    function add(x: number, y: number, z: number) {
      const depth = x * sn + z * cs
      points.push([x * cs - z * sn, y * cc - depth * ss, y * ss + depth * cc])
    }
    for (const l of lots)
      for (const i of [-1, 1])
        for (const j of [-1, 1]) add(l.x + (i * (l.w + 0.56)) / 2, 0, l.z + (j * (l.d + 0.56)) / 2)
    for (const l of buildings)
      for (const i of [-1, 1])
        for (const j of [-1, 1]) add(l.x + (i * l.w) / 2, l.h + 0.24, l.z + (j * l.d) / 2)
    const tan = Math.tan((camera.fov * Math.PI) / 360)
    const fillX = W < 760 ? (W / H < 0.47 ? 1.09 : 0.965) : W <= 1050 ? 0.77 : 0.746
    const fillY = clamp(1 - (W < 760 ? 220 : 232) / H, 0.48, 0.81)
    let low = span * 0.43,
      high = span * 12,
      midX = 0,
      midY = 0
    for (let i = 0; i < 17; i++) {
      const d = (low + high) * 0.5
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity
      for (const [x, y, z] of points) {
        const dz = Math.max(0.001, d - z)
        const fx = dz * tan * camera.aspect * fillX,
          fy = dz * tan * fillY
        minX = Math.min(minX, x + fx)
        maxX = Math.max(maxX, x - fx)
        minY = Math.min(minY, y + fy)
        maxY = Math.max(maxY, y - fy)
      }
      if (maxX > minX || maxY > minY) low = d
      else {
        high = d
        midX = (maxX + minX) * 0.5
        midY = (maxY + minY) * 0.5
      }
    }
    goal.set(midX * cs - midY * ss * sn, midY * cc, -midX * sn - midY * ss * cs)
    goalDist = high
    goalRot = a + Math.round((rot - a) / (Math.PI * 2)) * Math.PI * 2
    goalPitch = b
    userMoved = false
    dirty = true
  }
  function snap() {
    target.copy(goal)
    dist = goalDist
    rot = goalRot
    pitch = goalPitch
    updateCamera()
  }
  function resize() {
    W = canvas.clientWidth
    H = canvas.clientHeight
    if (!W || !H) return
    dpr = Math.min(window.devicePixelRatio || 1, Math.max(1, Math.min(2, Math.sqrt(4e6 / (W * H)))))
    renderer.setPixelRatio(dpr)
    renderer.setSize(W, H, false)
    const xOff = walking || trip ? 0 : W >= 1050 ? Math.min(75, W * 0.058) : W >= 850 ? W * 0.072 : 0
    camera.setViewOffset(W, H, -xOff, trip ? 0 : W >= 760 ? 16 : -1, W, H)
    camera.updateProjectionMatrix()
    renderer.getDrawingBufferSize(uniforms.resolution.value)
    reflection.setSize(Math.min(850, Math.ceil(W * 0.58)), Math.min(560, Math.ceil(H * 0.58)))
    screen.value = (H * dpr) / (2 * Math.tan((camera.fov * Math.PI) / 360))
    if (lots.length && !trip && !walking && !userMoved && !orbiting) {
      fit()
      snap()
    }
    dirty = true
  }
  function updateHighlight() {
    if (!blocks) return
    for (let i = 0; i < parts.length; i++) {
      const p = buildings[parts[i].owner]?.path
      const strength = p && p === selected ? 1 : p && p === lit ? 0.79 : 0
      spec.setZ(i, strength)
    }
    spec.needsUpdate = true
    dirty = true
  }
  function setMatrix(i: number, p: Part, f: number) {
    const y = p.owner < 0 ? p.y : p.y * f
    matrix.compose(pos.set(p.x, y, p.z), identity, size.set(p.w, p.h * f, p.d))
    blocks!.setMatrixAt(i, matrix)
  }
  function grow(ms: number) {
    const pct = clamp((ms - animStart) / 470, 0, 1)
    const f = 1 - Math.pow(1 - pct, 3)
    const scale = buildings.map((b, i) => {
      const h = startH[i] + (b.h - startH[i]) * f
      heights.set(b.path, h)
      return h / b.h
    })
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]
      if (p.owner >= 0) setMatrix(i, p, scale[p.owner])
    }
    const coords = sparks!.geometry.getAttribute('position')
    for (const l of lights) coords.setY(l.index, l.dy * scale[l.owner])
    coords.needsUpdate = true
    blocks!.instanceMatrix.needsUpdate = true
    blocks!.boundingSphere = null
    animating = pct < 1
  }
  function clear() {
    if (blocks) {
      scene.remove(blocks)
      blocks.geometry.dispose()
      blocks.dispose()
    }
    if (sparks) {
      scene.remove(sparks)
      sparks.geometry.dispose()
    }
  }
  function build(reset: boolean) {
    clear()
    parts = []
    cars = []
    lights = []
    const meta: number[] = [],
      tint: number[] = [],
      xyz: number[] = [],
      cols: number[] = [],
      radii: number[] = []
    function box(x: number, y: number, z: number, w: number, h: number, d: number, kind: number, owner = -1) {
      parts.push({ x, y, z, w, h, d, kind, owner })
      const b = buildings[owner]
      meta.push((b?.seed || 0) % 8191, kind, 0, b?.muted ? 1 : 0)
      tint.push(...(b ? rgb(b.color) : [0, 0, 0]), b?.markers ? -1 : b ? (b.seed % 17) / 17 : 0)
    }
    function light(x: number, y: number, z: number, r: number, c: number[], mult = 1) {
      xyz.push(x, y, z)
      cols.push(c[0] * mult, c[1] * mult, c[2] * mult)
      radii.push(r)
      return radii.length - 1
    }
    const rnd = random(4519)
    for (const l of lots) {
      const { x, z, w, d } = l
      box(x, -0.205, z, w + 0.661, 0.23, d + 0.661, 4)
      box(x, -0.045, z, w, 0.09, d, 3)
      for (const dx of [-1, 1])
        for (const dz of [-1, 1]) {
          const px = x + dx * (w * 0.5 - 0.057),
            pz = z + dz * (d * 0.5 - 0.057)
          light(px, 0.06, pz, 0.14, [0.7, 0.89, 1], 1.3)
          light(px, 0.045, pz, 0.55, [0.16, 0.41, 0.61], 0.36)
        }
      for (let i = 0; i < 6; i++) {
        const color = i % 3 === 0 ? [1, 0.29, 0.135] : [0.67, 0.88, 1]
        const id = light(x, 0.03, z, 0.16, color, 1.37)
        cars.push({
          index: id,
          lot: l,
          start: rnd(),
          speed: (rnd() * 0.043 + 0.027) * (i % 2 === 0 ? 1 : -1),
        })
      }
    }
    // Distant fragments of light mark the surrounding grid.
    for (let i = 0; i < 1150; i++) {
      const x = (rnd() - 0.5) * span * 4,
        z = (rnd() - 0.5) * span * 4
      if (Math.hypot(x, z) < span * 0.54) continue
      light(x, -0.3, z, 0.015 + span * 0.004 * rnd(), [0.22, 0.55, 0.94], 0.14 + rnd() * 0.68)
    }
    buildings.forEach((b, i) => {
      const { x, z, h, w, d } = b
      const rand = random(b.seed)
      const c = rgb(b.color),
        level = b.muted ? 0.09 : 1
      box(x, h * 0.5, z, w, h, d, 0, i)
      const raised = h > 0.85,
        e = raised ? 0.075 + rand() * 0.16 : 0.045
      const roofW = w * (0.34 + rand() * 0.4),
        roofD = d * (0.37 + rand() * 0.42)
      const dx = (rand() - 0.5) * (w - roofW) * 0.66,
        dz = (rand() - 0.5) * (d - roofD) * 0.66
      box(x + dx, h + e / 2, z + dz, roofW, e, roofD, 1, i)
      if (raised && rand() > 0.42) box(x + dx, h + e + 0.04, z + dz, roofW * 0.64, 0.08, roofD * 0.67, 1, i)
      if (h > 2.65 && rand() > 0.28) {
        const mast = 0.23 + rand() * 0.51,
          y = h + e + mast
        box(x + dx, y - mast / 2, z + dz, 0.023, mast, 0.023, 2, i)
        const dot = light(x + dx, y + 0.022, z + dz, 0.17, [1, 0.18, 0.16], level * 1.6)
        lights.push({ index: dot, owner: i, dy: y + 0.022, blink: true })
      }
      const top = light(x, h + 0.12, z, Math.max(w, d) * 2.25, c, level * (0.17 + 0.18 * rand()))
      lights.push({ index: top, owner: i, dy: h + 0.12, blink: false })
      if (raised) {
        const corner = light(x + w / 2, h, z + d / 2, 0.45, c, level * 0.46)
        lights.push({ index: corner, owner: i, dy: h, blink: false })
      }
      light(x, 0.025, z, 1.64, c, level * 0.16)
    })
    const geo = new T.BoxGeometry()
    spec = new T.InstancedBufferAttribute(new Float32Array(meta), 4)
    geo.setAttribute('spec', spec)
    geo.setAttribute('paint', new T.InstancedBufferAttribute(new Float32Array(tint), 4))
    blocks = new T.InstancedMesh(geo, material, parts.length)
    blocks.frustumCulled = false
    parts.forEach((p, i) => setMatrix(i, p, 1))
    scene.add(blocks)
    const pg = new T.BufferGeometry()
    pg.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
    pg.setAttribute('size', new T.Float32BufferAttribute(radii, 1))
    pg.setAttribute('tint', new T.Float32BufferAttribute(cols, 3))
    sparks = new T.Points(pg, sparkMat)
    sparks.frustumCulled = false
    scene.add(sparks)
    updateHighlight()
    if (reset) {
      heights.clear()
      fit()
      snap()
    }
    startH = buildings.map((b) => heights.get(b.path) ?? (reset ? b.h : 0.02))
    heights.clear()
    animating = true
    animStart = performance.now()
    grow(animStart)
    dirty = true
  }
  function animate(now: number) {
    frame = requestAnimationFrame(animate)
    const dt = Math.min(0.09, (now - t0) / 1000)
    t0 = now
    if (!blocks || !sparks) return
    if (orbiting && pointers.size === 0) goalRot += dt * 0.118
    const moving =
      Math.abs(goalDist - dist) +
        Math.abs(goalPitch - pitch) +
        Math.abs(goalRot - rot) +
        target.distanceTo(goal) >
      0.00025
    if (!trip && !moving && !dirty && !animating && held.size === 0 && now - lastPaint < 48) return
    lastPaint = now
    const ease = 1 - Math.exp(-dt * 12.5)
    rot += (goalRot - rot) * ease
    pitch += (goalPitch - pitch) * ease
    dist += (goalDist - dist) * ease
    target.lerp(goal, ease)
    if (trip) {
      if (animating) grow(now)
      driveCamera(dt)
      renderer.render(scene, camera)
      return
    }
    if (walking) streetCamera(dt)
    else if (moving || dirty) updateCamera()
    clock.value = now / 1000
    if (animating) grow(now)
    const points = sparks.geometry.getAttribute('position'),
      sizes = sparks.geometry.getAttribute('size')
    for (const { lot: l, index, start, speed } of cars) {
      const s = (start + clock.value * speed - Math.floor(start + clock.value * speed)) * 4
      const r = l.w * 0.5 + (speed > 0 ? 0.19 : 0.245)
      const u = (s % 1) * 2 - 1
      points.setXYZ(
        index,
        l.x + r * (s < 1 ? u : s < 2 ? 1 : s < 3 ? -u : -1),
        -0.043,
        l.z + r * (s < 1 ? -1 : s < 2 ? u : s < 3 ? 1 : -u),
      )
    }
    for (const l of lights)
      if (l.blink)
        sizes.setX(l.index, 0.11 + 0.14 * Math.pow(Math.max(0, Math.sin(clock.value * 3.5 + l.index)), 4))
    points.needsUpdate = true
    sizes.needsUpdate = true
    renderer.render(scene, camera)
    dirty = false
  }
  function hit(x: number, y: number) {
    if (!blocks) return null
    raycaster.setFromCamera(new T.Vector2((x / W) * 2 - 1, 1 - (y / H) * 2), camera)
    const first = raycaster.intersectObject(blocks, false)[0]
    return first?.instanceId != null ? (buildings[parts[first.instanceId].owner]?.path ?? null) : null
  }
  function zoom(factor: number) {
    if (walking) return
    goalDist = clamp(goalDist / factor, 1.9, span * 12)
    userMoved = true
  }
  function move(dx: number, dy: number) {
    const step = (goalDist * 0.58) / H,
      sn = Math.sin(rot),
      cs = Math.cos(rot)
    goal.x += (-dx * cs + dy * sn) * step
    goal.z += (dx * sn + dy * cs) * step
    goal.x = clamp(goal.x, -span, span)
    goal.z = clamp(goal.z, -span, span)
    userMoved = true
  }
  function select(path: string | null, fly: boolean) {
    selected = path
    updateHighlight()
    if (fly && path && !walking) {
      const b = buildings.find((b) => b.path === path)
      if (!b) return
      goal.set(b.x, b.h * 0.48, b.z)
      goalDist = clamp(4.5 + b.h * 1.9, 5, span * 2)
      if (!overhead) goalPitch = 0.44
      userMoved = true
    }
  }
  function onDown(e: PointerEvent) {
    if (trip) return
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, new T.Vector2(e.clientX, e.clientY))
    pointerStart.set(e.clientX, e.clientY)
    pan = e.button !== 0 || e.shiftKey
    dragging = pointers.size > 1 || pan
    events.hover(null, 0, 0)
    canvas.style.cursor = 'grabbing'
  }
  function onMove(e: PointerEvent) {
    if (trip) return
    const old = pointers.get(e.pointerId),
      x = e.clientX,
      y = e.clientY
    if (!old) {
      if (e.pointerType !== 'touch') {
        const path = hit(x, y)
        canvas.style.cursor = path ? 'pointer' : 'grab'
        events.hover(path, x, y)
      }
      return
    }
    if (!dragging && pointerStart.distanceTo(new T.Vector2(x, y)) < 4) return
    dragging = true
    userMoved = true
    const dx = x - old.x,
      dy = y - old.y
    if (walking) {
      yaw -= dx * 0.005
      look = clamp(look + dy * 0.004, -1.15, 1.48)
      dirty = true
    } else if (pointers.size > 1) {
      const other = [...pointers.values()].find((p) => p !== old)!
      zoom(clamp(other.distanceTo(new T.Vector2(x, y)) / Math.max(1, other.distanceTo(old)), 0.8, 1.25))
      move(dx / 2, dy / 2)
    } else if (pan || overhead) move(dx, dy)
    else {
      goalRot -= dx * 0.0065
      goalPitch = clamp(goalPitch + dy * 0.005, 0.09, 1.555)
    }
    old.set(x, y)
  }
  function onUp(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return
    pointers.delete(e.pointerId)
    canvas.style.cursor = 'grab'
    if (!dragging && e.type === 'pointerup') {
      const path = hit(e.clientX, e.clientY)
      events.pick(path)
      if (e.pointerType === 'touch') {
        if (path && performance.now() - lastTouch < 360) events.pick(path, true)
        lastTouch = performance.now()
      }
    }
  }
  const input = {
    pointerdown: onDown,
    pointermove: onMove,
    pointerup: onUp,
    pointercancel: onUp,
    pointerleave: () => events.hover(null, 0, 0),
    dblclick: (e: MouseEvent) => {
      if (trip) return
      const path = hit(e.clientX, e.clientY)
      if (path) events.pick(path, true)
    },
    contextmenu: (e: MouseEvent) => e.preventDefault(),
    wheel: (e: WheelEvent) => {
      if (trip) return
      e.preventDefault()
      zoom(Math.exp(-clamp(e.deltaY, -180, 180) * 0.00165))
      events.hover(null, 0, 0)
    },
  }
  for (const [event, fn] of Object.entries(input))
    canvas.addEventListener(event, fn as EventListener, { passive: false })
  const resizer = new ResizeObserver(resize)
  window.addEventListener('blur', releaseKeys)
  resizer.observe(canvas)
  resize()
  frame = requestAnimationFrame(animate)
  return {
    set(l, b, s, reset) {
      lots = l
      buildings = b
      space.value = span = s
      build(reset)
    },
    select,
    zoom,
    walk,
    night,
    turn(d) {
      trip?.queue(d)
    },
    drive,
    highlight(path) {
      if (path !== lit) {
        lit = path
        updateHighlight()
      }
    },
    home() {
      overhead = false
      fit()
    },
    orbit(b) {
      orbiting = b
    },
    top(b) {
      overhead = b
      fit()
    },
    destroy() {
      decor?.dispose()
      reflection.dispose()
      window.removeEventListener('blur', releaseKeys)
      resizer.disconnect()
      cancelAnimationFrame(frame)
      for (const [event, fn] of Object.entries(input)) canvas.removeEventListener(event, fn as EventListener)
      clear()
      sky.geometry.dispose()
      sky.material.dispose()
      ground.geometry.dispose()
      ground.material.dispose()
      material.dispose()
      sparkMat.dispose()
      renderer.dispose()
    },
  }
}

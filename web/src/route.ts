import type { Building, Lot } from './types'
export type Junction = { x: number; z: number; links: Junction[]; id: number }
export type Direction = -1 | 0 | 1
export type DriveInfo = {
  speed: number
  steer: number
  distance: number
  street: string
  file: string
  x: number
  z: number
  yaw: number
  turn: Direction
  queued: number | null
}
export const emptyInfo = (): DriveInfo => ({
  speed: 0,
  steer: 0,
  distance: 0,
  street: '',
  file: '',
  x: 0,
  z: 0,
  yaw: 0,
  turn: 0,
  queued: null,
})
export type Options = { auto: boolean; paused: boolean; target: number; rain: boolean }
const gap = (a: Junction, b: Junction) => Math.hypot(a.x - b.x, a.z - b.z)
const sign = (n: number) => Math.sign(Math.round(n * 100)) as Direction
function direction(a: Junction, b: Junction, c: Junction) {
  return sign((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x))
}
// The four exterior edges of each block form a graph, including its shared avenues.
export function network(lots: Lot[]) {
  const pts = new Map<string, Junction>()
  function node(x: number, z: number) {
    const key = Math.round(x * 1000) + ' ' + Math.round(z * 1000)
    if (!pts.has(key)) pts.set(key, { x, z, id: pts.size, links: [] })
    return pts.get(key)!
  }
  for (const l of lots) {
    const r = (l.w + 0.66) / 2
    const loop = [
      node(l.x - r, l.z - r),
      node(l.x + r, l.z - r),
      node(l.x + r, l.z + r),
      node(l.x - r, l.z + r),
    ]
    loop.forEach((v, i) => {
      const u = loop[(i + 1) % 4]
      if (!u.links.includes(v)) {
        u.links.push(v)
        v.links.push(u)
      }
    })
  }
  return [...pts.values()]
}
export function route(lots: Lot[], buildings: Building[]) {
  const nodes = network(lots)
  const best = nodes
    .filter((n) => n.links.some((m) => m.z < n.z - 0.1 && Math.abs(n.x - m.x) < 0.01))
    .sort((a, b) => (Math.abs(a.x) - Math.abs(b.x)) * 3 + b.z - a.z)[0]
  let a = best,
    b = a.links.find((m) => m.z < a.z - 0.1 && Math.abs(a.x - m.x) < 0.01)!
  let along = 0.6,
    velocity = 26,
    meters = 0,
    steps = 0,
    steer = 0
  const visited = new Map<string, number>()
  const edge = (x: Junction, y: Junction) => [Math.min(x.id, y.id), Math.max(x.id, y.id)].join('/')
  const info = emptyInfo()
  let requested: Direction | null = null,
    manual = false
  const radius = 0.49
  function choose() {
    const score = (n: Junction) => {
      const turn = direction(a, b, n)
      const preference = turn === requested ? 10000 : manual && turn === 0 ? 1000 : 0
      return (
        preference -
        (visited.get(edge(b, n)) || 0) * 5 +
        (turn === 0 ? 1 : 0) +
        n.links.length * 0.74 +
        Math.sin(n.id * 9.14 + steps * 7.7)
      )
    }
    return b.links.filter((n) => n !== a).sort((x, y) => score(y) - score(x))[0]
  }
  let c = choose(),
    nearest = 0
  function queue(d: Direction) {
    requested = d
    if (along < gap(a, b) - radius) {
      c = choose()
      info.queued = direction(a, b, c) === d ? d : null
      requested = null
    } else info.queued = d
  }
  function tick(dt: number, opt: Options) {
    if (manual === opt.auto) {
      manual = !opt.auto
      if (!manual) {
        requested = null
        info.queued = null
      }
      if (along < gap(a, b) - radius && info.queued === null) c = choose()
    }
    const remaining = gap(a, b) - along
    const bend = direction(a, b, c)
    const target = bend !== 0 ? Math.min(opt.target, 21 + Math.max(0, remaining - radius) * 27) : opt.target
    if (!opt.paused) {
      const prev = velocity
      velocity += Math.max(-dt * 20, Math.min(dt * 10, target - velocity))
      const delta = ((velocity + prev) * dt) / 7.2
      meters += delta
      along += delta / 24
    }
    // Symmetric quadratic Bézier across the crossing. Incoming and outgoing
    // tangents match the lanes exactly, with no view snaps at the join.
    if (along >= gap(a, b) + radius) {
      along -= gap(a, b)
      visited.set(edge(a, b), (visited.get(edge(a, b)) || 0) + 1)
      a = b
      b = c
      steps++
      c = choose()
      info.queued = requested !== null && direction(a, b, c) === requested ? requested : null
      requested = null
    }
    const len = gap(a, b),
      r = gap(b, c),
      dx = (b.x - a.x) / len,
      dz = (b.z - a.z) / len,
      nx = (c.x - b.x) / r,
      nz = (c.z - b.z) / r
    const u = Math.max(0, Math.min(1, (along - len + radius) / (2 * radius)))
    const vx = dx * (1 - u) + nx * u,
      vz = dz * (1 - u) + nz * u
    const yaw = Math.atan2(vx, -vz),
      offset = 0.082
    info.x =
      (u === 0 ? a.x + along * dx : b.x + radius * (nx * u * u - dx * (1 - u) ** 2)) + offset * Math.cos(yaw)
    info.z =
      (u === 0 ? a.z + along * dz : b.z + radius * (nz * u * u - dz * (1 - u) ** 2)) + offset * Math.sin(yaw)
    info.yaw = yaw
    info.speed = opt.paused ? 0 : Math.round(velocity)
    info.distance = meters
    info.turn = direction(a, b, c)
    if (!opt.paused) steer += (Math.sin(u * Math.PI) * info.turn - steer) * (1 - Math.exp(-dt * 7))
    info.steer = steer
    if (meters >= nearest || !info.file) {
      const x = info.x + Math.sin(yaw) * 0.65,
        z = info.z - Math.cos(yaw) * 0.65
      let dist = Infinity
      for (const f of buildings) {
        const d = (x - f.x) ** 2 + (z - f.z) ** 2
        if (d < dist) {
          dist = d
          info.file = f.path
        }
      }
      info.street = info.file.split('/').slice(0, -1).join('/') || '/'
      nearest = meters + 7
    }
    return info
  }
  return { tick, queue, nodes }
}

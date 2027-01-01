import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { plan } from '../src/layout.ts'
import { route, network } from '../src/route.ts'

const weather = JSON.parse(readFileSync(new URL('../public/weather.json', import.meta.url)))
const options = { paused: false, auto: true, rain: true, target: 46 }
const map = plan(weather)
const buildings = map.build(weather.commits.at(-1).files, 'language', null)
test('streets are traversable, connected and have no dead ends', () => {
  for (const size of [1, 2, 8, 9, 10, 11, 38, 64, 100, 140, 270, 1000, 2500]) {
    const m = plan({
      commits: [{ files: Array.from({ length: size }, (_, i) => ({ path: 'test/' + i, complexity: 10 })) }],
    })
    const graph = network(m.lots)
    const visited = new Set([graph[0]])
    for (const n of visited) {
      assert.ok(n.links.length >= 2)
      for (const p of n.links) {
        visited.add(p)
        assert.ok(p.links.includes(n))
        assert.ok(Math.hypot(n.x - p.x, n.z - p.z) > 2.8)
      }
    }
    assert.equal(visited.size, graph.length)
  }
})
test('continuous 30-minute cruise stays on streets, including bends', () => {
  const trip = route(map.lots, buildings)
  const visited = new Set()
  let last
  for (let k = 0; k < 36000; k++) {
    const pos = trip.tick(0.05, options)
    assert.ok(Number.isFinite(pos.yaw))
    if (last) assert.ok(Math.hypot(pos.x - last.x, pos.z - last.z) < 0.04)
    last = { ...pos }
    assert.ok(map.lots.some((l) => Math.max(Math.abs(pos.x - l.x), Math.abs(pos.z - l.z)) < l.w * 0.5 + 0.53))
    assert.ok(!map.lots.some((l) => Math.max(Math.abs(pos.x - l.x), Math.abs(pos.z - l.z)) < l.w * 0.5))
    visited.add(pos.street)
  }
  assert.ok(visited.size > 4)
  assert.ok(last.distance > 10000)
})
test('manual left and right, brake, pause and resume', () => {
  for (const turn of [-1, 1]) {
    const trip = route(map.lots, buildings)
    const manual = { ...options, auto: false }
    trip.tick(0.01, manual)
    trip.queue(turn)
    const start = { ...trip.tick(0.01, manual) }
    assert.equal(start.queued, turn)
    for (let k = 0; k < 300; k++) trip.tick(0.05, manual)
    const stopped = { ...trip.tick(0.05, { ...manual, paused: true }) }
    assert.equal(stopped.speed, 0)
    assert.equal(Math.sign(stopped.x - start.x), turn)
    assert.deepEqual(trip.tick(0.05, { ...manual, paused: true }), stopped)
    assert.ok(trip.tick(0.05, options).distance > stopped.distance)
    for (let k = 0; k < 70; k++) trip.tick(0.05, { ...manual, target: 0 })
    assert.equal(trip.tick(0.05, { ...manual, target: 0 }).speed, 0)
  }
})

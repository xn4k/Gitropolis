import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { plan, legend, colorFor, language, intensity } from '../src/layout.ts'

const sample = JSON.parse(readFileSync(new URL('../public/weather.json', import.meta.url)))
const head = sample.commits.at(-1)
test('WeatherApp never moves surviving files, creates overlaps or loses a file', () => {
  const map = plan(sample)
  const seen = new Map()
  for (const commit of sample.commits) {
    const buildings = map.build(commit.files, 'language', null)
    assert.equal(buildings.length, commit.files.length)
    assert.equal(new Set(buildings.map((b) => [b.x, b.z].join(','))).size, buildings.length)
    for (const b of buildings) {
      if (seen.has(b.path)) assert.deepEqual(seen.get(b.path), [b.x, b.z])
      seen.set(b.path, [b.x, b.z])
      assert.ok(
        map.lots.some((l) => 2 * Math.abs(l.x - b.x) + b.w < l.w && 2 * Math.abs(l.z - b.z) + b.d < l.d),
      )
      assert.ok(b.h > 0 && Number.isFinite(b.h))
    }
    assert.equal(
      legend(commit.files).reduce((n, row) => n + row.count, 0),
      buildings.length,
    )
  }
})
test('legend and filters agree with rendered colors', () => {
  const map = plan(sample)
  for (const mode of ['language', 'complexity', 'activity']) {
    const filter = mode === 'language' ? 'Vue' : '2'
    const buildings = map.build(head.files, mode, filter)
    buildings.forEach((b, i) => {
      const file = head.files[i]
      assert.equal(b.color, colorFor(file, mode))
      assert.equal(
        !b.muted,
        mode === 'language' ? language(b.path) === filter : String(intensity(file, mode)) === filter,
      )
    })
  }
})
test('empty commit, marker filter, single file and large repository', () => {
  for (const n of [1, 2, 6, 9, 10, 11, 190, 2500]) {
    const files = Array.from({ length: n }, (_, i) => ({
      path: (i % 18) + '/test' + i + '.go',
      complexity: i + 1,
      changes: 1,
      lines: 5,
      delta: 0,
      markers: i === 0 ? 1 : 0,
    }))
    const city = { commits: [{ files: [] }, { files }] }
    const map = plan(city)
    assert.deepEqual(map.build([], 'activity', null), [])
    const built = map.build(files, 'language', 'markers')
    assert.equal(built.filter((b) => !b.muted).length, 1)
    assert.equal(new Set(built.map((b) => b.x + ';' + b.z)).size, n)
  }
})

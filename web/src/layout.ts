import type { Building, City, CodeFile, Lot, Mode } from './types'

const languages: Record<string, [string, string]> = {
  Viertel: ['#9b84ff', ''],
  TypeScript: ['#499bff', 'ts tsx mts cts'],
  JavaScript: ['#ffbb52', 'js mjs cjs jsx'],
  Vue: ['#3ce8ac', 'vue'],
  Go: ['#2bdaf3', 'go'],
  Python: ['#6194fe', 'py pyi pyw'],
  CSS: ['#eb75cc', 'css scss sass less'],
  HTML: ['#ff7957', 'html htm xhtml'],
  Markdown: ['#ae8bff', 'md mdx rst adoc'],
  Rust: ['#ff795c', 'rs'],
  Java: ['#ff9055', 'java'],
  'C++': ['#fa75a9', 'cpp cxx hpp hxx cc hh'],
  C: ['#729afd', 'c h'],
  'C#': ['#a078ff', 'cs csx'],
  PHP: ['#aa97ff', 'php'],
  Kotlin: ['#d780fc', 'kt kts'],
  Swift: ['#ff7851', 'swift'],
  Shell: ['#91d783', 'sh bash zsh fish ps1 cmd bat'],
  Dart: ['#28cde1', 'dart'],
  Ruby: ['#ff5977', 'rb erb'],
  SQL: ['#54d4bf', 'sql'],
  Svelte: ['#ff7446', 'svelte'],
  Lua: ['#6984ff', 'lua'],
  Scala: ['#fb5069', 'scala'],
  R: ['#58b1ff', 'r rmd'],
  Zig: ['#f5ab46', 'zig'],
  Elixir: ['#ad82ee', 'ex exs'],
}
const ext = new Map<string, string>()
for (const [lang, [, list]] of Object.entries(languages))
  if (list) for (const e of list.split(' ')) ext.set(e, lang)
export const language = (path: string, treeSha?: string) =>
  treeSha ? 'Viertel' : ext.get(path.toLowerCase().split('.').pop()!) || 'Sonstige'
export const tone = (lang: string) => languages[lang]?.[0] ?? '#90a4bf'
export const folder = (path: string) => (path.includes('/') ? path.split('/')[0] : '/')
export const base = (path: string) => path.split('/').pop()!
export const clamp = (val: number, a: number, b: number) => Math.max(a, Math.min(b, val))
export function hash(path: string) {
  let x = 2166136261
  for (let i = 0; i < path.length; i++) x = Math.imul(x ^ path.charCodeAt(i), 16777619)
  return (x ^ (x >>> 16)) >>> 0
}
export function random(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

export function legend(files: CodeFile[]) {
  const map = new Map<string, number>()
  for (const f of files) {
    const lang = language(f.path, f.treeSha)
    map.set(lang, (map.get(lang) || 0) + 1)
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] === 'Sonstige' ? 1 : b[0] === 'Sonstige' ? -1 : b[1] - a[1]))
    .map(([name, count]) => ({ name, count, color: tone(name) }))
}
export const heat = ['#3572c8', '#2ecdd1', '#f5d96a', '#ff9055', '#ff416e']
export function intensity(file: CodeFile, mode: Mode) {
  const n = mode === 'complexity' ? file.complexity : file.changes
  const thresholds = mode === 'complexity' ? [4, 11, 26, 61] : [2, 3, 5, 9]
  return thresholds.filter((c) => n >= c).length
}
export function colorFor(file: CodeFile, mode: Mode) {
  return mode === 'language' ? tone(language(file.path, file.treeSha)) : heat[intensity(file, mode)]
}

// The plan is computed from all snapshots once. Changing the selected commit never
// moves a surviving file. Directory groups occupy contiguous patches of blocks.
export function plan(city: City) {
  const peak = new Map<string, number>()
  for (const commit of city.commits)
    for (const f of commit.files) {
      peak.set(f.path, Math.max(peak.get(f.path) || 0, f.complexity))
    }
  const scores = [...peak.values()].sort((a, b) => a - b)
  const scale = Math.max(15, scores[Math.floor(scores.length * 0.94)] || 1)
  const n = Math.max(1, peak.size)
  const cells = n <= 10 ? 2 : 3
  const count = Math.ceil(n / (cells * cells))
  const across = Math.max(1, Math.round(Math.sqrt(count * 1.35))),
    deep = Math.ceil(count / across)
  const step = cells + 0.93,
    span = Math.max(across, deep) * step
  const lots: Lot[] = []
  for (let i = 0; i < across; i++)
    for (let j = 0; j < deep; j++) {
      lots.push({
        x: (i - (across - 1) / 2) * step,
        z: (j - (deep - 1) / 2) * step,
        w: cells + 0.27,
        d: cells + 0.27,
      })
    }
  // Prefer empty corners on the near and far side over empty waterfront edges.
  const norm = (a: { x: number; z: number }) =>
    Math.hypot(a.x, a.z) + 0.49 * Math.abs(a.z * 0.84 + a.x * 0.54)
  lots.sort((a, b) => norm(a) - norm(b))
  lots.splice(count)
  const slots = lots.flatMap((l) => {
    const spots: { x: number; z: number; bx: number; bz: number }[] = []
    for (let i = 0; i < cells; i++)
      for (let j = 0; j < cells; j++)
        spots.push({
          x: l.x + i - (cells - 1) / 2,
          z: l.z + j - (cells - 1) / 2,
          bx: l.x,
          bz: l.z,
        })
    return spots
  })
  const groups = new Map<string, string[]>()
  for (const path of peak.keys()) {
    const root = folder(path)
    if (!groups.has(root)) groups.set(root, [])
    groups.get(root)!.push(path)
  }
  const districts = [...groups].sort((a, b) => b[1].length - a[1].length)
  const locations = new Map<string, { x: number; z: number }>()
  let dir = 0
  for (const [, paths] of districts) {
    const ang = 0.13 + dir * 2.35
    const px = Math.cos(ang) * span * 0.46,
      pz = Math.sin(ang) * span * 0.46
    const distance = (s: (typeof slots)[number]) =>
      Math.hypot(s.bx - px, s.bz - pz) * 0.95 + Math.hypot(s.x - px, s.z - pz) * 0.25
    slots.sort((a, b) => distance(a) - distance(b))
    const local = slots.splice(0, paths.length)
    const priority = (s: (typeof local)[number]) =>
      Math.hypot(s.x, s.z) * 0.46 +
      (s.x * 0.54 + s.z * 0.84) * 0.34 +
      random(hash(s.x + ',' + s.z))() * span * 0.18
    local.sort((a, b) => priority(a) - priority(b))
    paths.sort((a, b) => peak.get(b)! - peak.get(a)! || a.localeCompare(b))
    paths.forEach((p, i) => locations.set(p, local[i]))
    dir++
  }
  const build = (files: CodeFile[], mode: Mode, filter: string | null): Building[] =>
    files.map((f) => {
      const { x, z } = locations.get(f.path)!
      const seed = hash(f.path),
        rand = random(seed)
      const h = 0.24 + Math.min(6.5, 4.0 * Math.pow(f.complexity / scale, 0.68)) * Math.min(1, span / 13)
      const w = 0.65 + rand() * 0.235,
        d = 0.65 + rand() * 0.235
      const muted =
        filter === 'markers'
          ? !f.markers
          : filter != null &&
            (mode === 'language'
              ? language(f.path, f.treeSha) !== filter
              : String(intensity(f, mode)) !== filter)
      return { path: f.path, seed, x, z, h, w, d, color: colorFor(f, mode), muted, markers: f.markers }
    })
  return { lots, span, build }
}

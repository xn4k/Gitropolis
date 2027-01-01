<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import {
  Activity,
  CarFront,
  ArrowRight,
  ArrowUpRight,
  Box,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleHelp,
  CodeXml,
  Copy,
  Crosshair,
  FileCode2,
  FolderGit2,
  FolderOpen,
  Footprints,
  GitBranch,
  GitCommitHorizontal,
  Github,
  Layers3,
  LocateFixed,
  Maximize,
  Minimize,
  Minus,
  Orbit,
  Palette,
  Pause,
  Play,
  Plus,
  Search,
  X,
  LoaderCircle,
  Map,
} from 'lucide-vue-next'
import type { City, CodeFile, Mode, Viewport } from './types'
import { base, clamp, colorFor, heat, language, legend, plan, tone } from './layout'
import { scene } from './scene'
import { fallback } from './fallback'
import NightDrive from './NightDrive.vue'
import { importGitHub, importLocal, openGitHubDistrict, privateSession } from './github'
const cruising = ref(false)
const publicDemo = import.meta.env.VITE_PUBLIC_DEMO === 'true'
const appSlug = import.meta.env.VITE_GITHUB_APP_SLUG
const privateRepos = ref<{ id: number; name: string }[]>([])
const signedIn = ref(false)
let session: ReturnType<typeof privateSession> | undefined
let privateId = 0
async function connect(id?: number) {
  if (busy.value || !appSlug) return
  const ctrl = (controller = new AbortController())
  busy.value = id ? 'Private Stadt wird gebaut …' : 'GitHub wird verbunden …'
  error.value = ''
  try {
    if (id && session) {
      const data = await session.open(id, '', ctrl.signal)
      ctrl.signal.throwIfAborted()
      window.history.replaceState(null, '', location.pathname)
      privateId = id
      use(data)
      nightDrive()
    } else {
      const token = await (await import('./login')).login()
      ctrl.signal.throwIfAborted()
      const next = privateSession(token, appSlug)
      const repos = await next.list(ctrl.signal)
      ctrl.signal.throwIfAborted()
      session = next
      privateRepos.value = repos
      signedIn.value = true
    }
  } catch (e) {
    if (!ctrl.signal.aborted) error.value = (e as Error).message
  } finally {
    if (controller === ctrl) busy.value = ''
  }
}
function disconnect() {
  session?.logout()
  session = undefined
  signedIn.value = false
  privateRepos.value = []
  if (city.value?.privateRepo) window.location.replace(location.pathname)
}
const githubFolder = ref('')
const districtPending = ref(false)
const districtError = ref('')
let districtRequest: AbortController | undefined
const shareUrl = computed(() => {
  if (!publicDemo || !city.value?.github || city.value.local) return ''
  const url = new URL('/', window.location.origin)
  url.searchParams.set('repo', city.value.name)
  if (city.value.github?.folder) url.searchParams.set('folder', city.value.github.folder)
  return url.href
})
const snapshot = computed(() => publicDemo && !!(city.value?.github || city.value?.local || city.value?.privateRepo))
const districtFolder = computed(() => city.value?.privateRepo?.folder || city.value?.local?.folder || city.value?.github?.folder || '')
const folderInput = ref<HTMLInputElement>()
const zipInput = ref<HTMLInputElement>()
async function loadLocal(event: Event, zip: boolean) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length || busy.value) return
  const ctrl = (controller = new AbortController())
  error.value = ''
  busy.value = 'Lokale Stadt wird gebaut …'
  try {
    const result = await importLocal(files, zip, ctrl.signal)
    if (ctrl.signal.aborted) return
    window.history.replaceState(null, '', location.pathname)
    use(result)
    nightDrive()
  } catch (e) {
    if (!ctrl.signal.aborted) error.value = (e as Error).message
  } finally {
    if (controller === ctrl) busy.value = ''
  }
}
function cancelDistrict() {
  districtRequest?.abort()
  districtPending.value = false
  districtError.value = ''
}
async function enterDistrict(path: string, sha?: string) {
  const active = city.value
  if (!active || (!active.github && !active.local && !active.privateRepo) || districtPending.value) return
  const request = (districtRequest = new AbortController())
  districtPending.value = true
  districtError.value = ''
  try {
    const result = active.privateRepo ? await session!.open(privateId, path, request.signal)
      : active.local ? active.local.open(path) : await openGitHubDistrict(active, path, request.signal, sha)
    if (!request.signal.aborted) use(result, active.github ? active.name : '')
  } catch (e) {
    if (!request.signal.aborted)
      districtError.value = e instanceof TypeError ? 'Keine Verbindung zur GitHub-API.' : (e as Error).message
  } finally {
    if (districtRequest === request) districtPending.value = false
  }
}
const windowsDownload = 'https://github.com/xn4k/Gitropolis/releases/download/v0.1.0/Gitropolis.exe'
function nightDrive() {
  if (!view?.night || !city.value || cruising.value) return
  cancelDistrict()
  pause()
  home()
  hover(null)
  filter.value = null
  draw()
  cruising.value = true
}

const modes = [
  { value: 'language', label: 'Sprachen', icon: Palette },
  { value: 'activity', label: 'Aktivität', icon: Activity },
  { value: 'complexity', label: 'Komplexität', icon: Layers3 },
] as const
const displayNumber = (v: number) => v.toLocaleString('de-DE')
const stamp = (date: string) =>
  new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(date))
const canvas = ref<HTMLCanvasElement>(),
  city = shallowRef<City>(),
  idx = ref(0)
let view: Viewport | undefined, layout: ReturnType<typeof plan> | undefined
const loading = ref(true),
  failure = ref(''),
  rendererName = ref('WebGL 2')
const current = computed(() => city.value?.commits[idx.value])
const files = computed(() => current.value?.files ?? [])
const size = computed(() => city.value?.commits.length ?? 0)
const last = computed(() => Math.max(0, size.value - 1))
const lines = computed(() => files.value.reduce((sum, f) => sum + f.lines, 0))
const flagged = computed(() => files.value.filter((f) => f.markers).length)
const mode = ref<Mode>('language'),
  filter = ref<string | null>(null)
const chosen = ref<string | null>(null),
  tip = ref<{ file: CodeFile; x: number; y: number } | null>(null)
const selected = computed(() => files.value.find((f) => f.path === chosen.value))
const timeline = computed(
  () => city.value?.commits.map((c) => c.files.find((f) => f.path === chosen.value)?.lines ?? 0) ?? [],
)
const maxLines = computed(() => Math.max(1, ...timeline.value))
const changes = computed(
  () =>
    city.value?.commits
      .slice(0, idx.value + 1)
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => c.files.some((f) => f.path === chosen.value && f.delta > 0))
      .reverse() || [],
)
const stats = computed(() => legend(files.value))
const labels = computed(() =>
  mode.value === 'activity'
    ? ['0–1 Änderung', '2 Änderungen', '3–4 Änderungen', '5–8 Änderungen', 'Ab 9 Änderungen']
    : ['1–3 Punkte', '4–10 Punkte', '11–25 Punkte', '26–60 Punkte', 'Ab 61 Punkten'],
)
const visible = computed(() =>
  mode.value === 'language'
    ? stats.value
    : heat.map((color, i) => ({
        name: labels.value[i],
        color,
        count: files.value.filter((f) => colorFor(f, mode.value) === color).length,
      })),
)
const modeLabel = computed(() => modes.find((m) => m.value === mode.value)?.label)
const modal = ref<'repo' | 'search' | 'help' | null>(null),
  inputBox = ref<HTMLInputElement>()
const query = ref(''),
  repo = ref(''),
  busy = ref(''),
  error = ref(''),
  activeIndex = ref(0),
  savedRepo = ref('')
const automatic = ref(false),
  top = ref(false),
  full = ref(false),
  heading = ref(0),
  playing = ref(false),
  speed = ref(1)
const collapsed = ref(innerWidth < 850 || innerHeight < 600),
  copied = ref(false)
const walking = ref(false)
const fileIsFlying = ref(false)
const driveKeys = ['w', 'a', 's', 'd', 'shift']
function street(v: boolean) {
  if (v === walking.value || !view?.walk) return
  if (v) {
    orbit(false)
    pause()
    pick(null)
    top.value = false
  }
  walking.value = v
  view.walk(v)
}
function release(e: KeyboardEvent) {
  view?.drive?.(e.key.toLowerCase(), false)
}
function responsive() {
  collapsed.value = innerWidth < 850 || innerHeight < 600
}
function pressArrow(e: PointerEvent, key: string) {
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  view?.drive?.(key, true)
}
const source = computed(() =>
  city.value?.name.includes('/') ? 'github' : savedRepo.value ? 'folder' : 'demo',
)
const matches = computed(() => {
  const q = query.value.toLowerCase().trim()
  return files.value
    .filter((f) => f.path.toLowerCase().includes(q))
    .sort((a, b) =>
      q
        ? Number(base(b.path).toLowerCase().startsWith(q)) - Number(base(a.path).toLowerCase().startsWith(q))
        : b.complexity - a.complexity,
    )
    .slice(0, 80)
})
let timer = 0,
  controller: AbortController | undefined
function draw(reset = false) {
  if (layout) view?.set(layout.lots, layout.build(files.value, mode.value, filter.value), layout.span, reset)
}
function hover(path: string | null, x = 0, y = 0) {
  if (modal.value || automatic.value || playing.value) path = null
  view?.highlight(path)
  const file = files.value.find((f) => f.path === path)
  tip.value =
    file && path !== chosen.value
      ? { file, x: clamp(x + 17, 10, innerWidth - 246), y: y > innerHeight - 217 ? y - 100 : y + 17 }
      : null
}
function pick(path: string | null, fly = false) {
  const district = fly && files.value.find((file) => file.path === path && file.treeSha)
  if (district) {
    void enterDistrict(district.path, district.treeSha)
    return
  }
  if (fly && walking.value) street(false)
  if (fly) fileIsFlying.value = true
  chosen.value = path
  hover(null)
  if (path) {
    pause()
    orbit(false)
  }
  view?.select(path, fly)
}
function home() {
  fileIsFlying.value = false
  street(false)
  top.value = false
  orbit(false)
  pick(null)
  view?.home()
}
function orbit(v: boolean) {
  if (v) {
    street(false)
    hover(null)
    if (top.value) {
      top.value = false
      view?.top(false)
    }
  }
  automatic.value = v
  view?.orbit(v)
}
function overhead() {
  street(false)
  orbit(false)
  top.value = !top.value
  view?.top(top.value)
}
function changeMode(value: Mode) {
  mode.value = value
  filter.value = null
  draw()
}
function toggleGroup(v: string) {
  filter.value = filter.value === v ? null : v
  draw()
}
function jump(i: number, manual = true) {
  if (manual) pause()
  if (walking.value) street(false)
  hover(null)
  idx.value = clamp(i, 0, last.value)
  if (chosen.value && !selected.value) pick(null)
  if (filter.value === 'markers') {
    if (!flagged.value) filter.value = null
  } else if (filter.value && mode.value === 'language' && !stats.value.find((s) => s.name === filter.value))
    filter.value = null
  draw()
}
function pause() {
  window.clearTimeout(timer)
  playing.value = false
}
function schedule() {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    if (!playing.value) return
    if (idx.value < last.value) jump(idx.value + 1, false)
    if (idx.value === last.value) pause()
    else schedule()
  }, 1450 / speed.value)
}
function play() {
  if (playing.value) return pause()
  if (!last.value) return
  if (fileIsFlying.value || walking.value) home()
  pick(null)
  if (idx.value === last.value) jump(0)
  playing.value = true
  schedule()
}
function cycleSpeed() {
  speed.value = speed.value === 1 ? 2 : speed.value === 2 ? 4 : speed.value === 4 ? 0.5 : 1
  if (playing.value) schedule()
}
function use(data: City, origin = '') {
  cancelDistrict()
  if (!data.commits?.length) throw new Error('Das Repository enthält keine lesbaren Commits.')
  if (!data.commits.some((c) => c.files?.length)) throw new Error('Keine darstellbaren Textdateien gefunden.')
  for (const c of data.commits) c.files ??= []
  savedRepo.value = origin
  pause()
  street(false)
  fileIsFlying.value = false
  orbit(false)
  top.value = false
  filter.value = null
  pick(null)
  mode.value = 'language'
  city.value = data
  idx.value = last.value
  layout = plan(data)
  view?.home()
  draw(true)
  loading.value = false
  failure.value = ''
  modal.value = null
}
async function loadDemo() {
  try {
    const response = await fetch('/weather.json')
    if (!response.ok) throw new Error()
    use(await response.json())
  } catch {
    failure.value = 'Die Beispielstadt konnte nicht geladen werden.'
    loading.value = false
  }
}
function toggleFull() {
  if (document.fullscreenElement) document.exitFullscreen()
  else
    document.documentElement.requestFullscreen()?.catch(() => {
      full.value = false
    })
}
function syncFull() {
  full.value = !!document.fullscreenElement
}
function close() {
  controller?.abort()
  busy.value = ''
  modal.value = null
}
async function show(kind: typeof modal.value) {
  if (kind === 'repo') cancelDistrict()
  driveKeys.forEach((k) => view?.drive?.(k, false))
  hover(null)
  pause()
  modal.value = kind
  error.value = ''
  query.value = ''
  activeIndex.value = 0
  if (kind === 'repo') {
    repo.value = savedRepo.value
    githubFolder.value = city.value?.github?.folder || ''
  }
  await nextTick()
  inputBox.value?.focus()
  inputBox.value?.select()
}
async function request(path: string, body: object, signal: AbortSignal) {
  const r = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!r.headers.get('content-type')?.includes('application/json'))
    throw new Error('Bitte Gitropolis über die Windows-App starten.')
  const d = await r.json()
  if (!r.ok || d.error) throw new Error(d.error || 'Das Repository konnte nicht geladen werden.')
  return d
}
async function analyze(picker = false) {
  if (busy.value) return
  const ctrl = (controller = new AbortController())
  error.value = ''
  try {
    if (picker) {
      busy.value = 'Ordnerauswahl geöffnet …'
      const result = await request('pick', {}, ctrl.signal)
      if (!result.repo) return
      repo.value = result.repo
    }
    if (!repo.value.trim()) return
    busy.value = publicDemo ? 'GitHub-Repository wird geladen …' : 'Git-Historie wird gelesen …'
    const result = publicDemo
      ? await importGitHub(repo.value, githubFolder.value, ctrl.signal)
      : await request('analyze', { repo: repo.value.trim() }, ctrl.signal)
    if (!ctrl.signal.aborted) {
      use(result, repo.value.trim())
      if (publicDemo) {
        nightDrive()
      }
    }
  } catch (e) {
    if (!ctrl.signal.aborted)
      error.value =
        e instanceof TypeError
          ? publicDemo
            ? 'Keine Verbindung zur GitHub-API. Prüfe die Adresse und Internetverbindung.'
            : 'Keine Verbindung zur Gitropolis-App. Bitte starte sie erneut.'
          : (e as Error).message
  } finally {
    if (controller === ctrl) busy.value = ''
  }
}
function findFile(f: CodeFile | undefined) {
  if (!f) return
  close()
  if (filter.value) {
    filter.value = null
    draw()
  }
  pick(f.path, true)
}
function moveIndex(add: number) {
  activeIndex.value = clamp(activeIndex.value + add, 0, Math.max(0, matches.value.length - 1))
  document.querySelectorAll('.result')[activeIndex.value]?.scrollIntoView({ block: 'nearest' })
}
watch(query, () => {
  activeIndex.value = 0
})
function onKey(e: KeyboardEvent) {
  if (cruising.value) return
  if (e.key === 'Escape') {
    if (modal.value) close()
    else if (chosen.value) pick(null)
    else if (walking.value) home()
    else if (filter.value) {
      filter.value = null
      draw()
    } else home()
    return
  }
  if (modal.value) return
  if (e.key === '/' || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) {
    e.preventDefault()
    show('search')
    return
  }
  if (e.ctrlKey || e.metaKey || e.altKey || !city.value) return
  if (e.key.toLowerCase() === 'n' && !e.repeat) nightDrive()
  if (walking.value && driveKeys.includes(e.key.toLowerCase())) {
    view?.drive?.(e.key.toLowerCase(), true)
    return
  }
  if (e.key.toLowerCase() === 'g' && !e.repeat) street(!walking.value)
  if (e.target instanceof HTMLInputElement && ['ArrowLeft', 'ArrowRight'].includes(e.key)) return
  if (e.key === 'ArrowRight') jump(idx.value + 1)
  if (e.key === 'ArrowLeft') jump(idx.value - 1)
  if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault()
    play()
  }
  if (e.key.toLowerCase() === 'r') home()
  if (e.key.toLowerCase() === 'o') orbit(!automatic.value)
  if (e.key === '?') show('help')
  if (e.key === '+') view?.zoom(1.25)
  if (e.key === '-') view?.zoom(0.8)
}
async function copyPath() {
  if (!chosen.value) return
  try {
    await navigator.clipboard.writeText(chosen.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {
    window.prompt('Dateipfad kopieren', chosen.value)
  }
}
onMounted(async () => {
  const el = canvas.value!
  const events = {
    pick,
    hover,
    angle: (rad: number) => {
      heading.value = rad
    },
  }
  const gl = el.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' })
  if (gl) view = scene(el, events, gl)
  else {
    view = fallback(el, events)
    rendererName.value = 'Canvas 2D'
  }
  window.addEventListener('keydown', onKey)
  window.addEventListener('keyup', release)
  window.addEventListener('resize', responsive)
  document.addEventListener('fullscreenchange', syncFull)
  await loadDemo()
  if (publicDemo) {
    const params = new URLSearchParams(location.search)
    const sharedRepo = params.get('repo')
    if (sharedRepo) {
      await show('repo')
      repo.value = sharedRepo
      githubFolder.value = params.get('folder') || ''
      await analyze()
    }
  }
})
onBeforeUnmount(() => {
  cancelDistrict()
  pause()
  close()
  view?.destroy()
  window.removeEventListener('keyup', release)
  window.removeEventListener('resize', responsive)
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('fullscreenchange', syncFull)
})
</script>

<template>
  <main>
    <canvas
      ref="canvas"
      aria-label="Interaktive Git-Stadt. Ziehen zum Drehen, Mausrad zum Zoomen, Gebäude anklicken zum Untersuchen."
      @pointerdown="orbit(false)"
    ></canvas>
    <div class="vignette"></div>
    <NightDrive
      v-if="cruising && city && view && layout"
      :viewport="view"
      :city="city.name"
      :lots="layout.lots"
      :span="layout.span"
      :commit="current?.hash.slice(0, 7) || ''"
      :share-url="shareUrl"
      @exit="cruising = false"
    />
    <header v-if="!cruising">
      <button class="brand" @click="home" title="Zur Stadtansicht">
        <img src="/mark.svg" alt="" />Gitropolis
      </button>
      <span class="divider"></span>
      <button class="repo" @click="show('repo')" title="Repository wechseln">
        <component :is="source === 'github' ? Github : FolderGit2" :size="18" />
        <b>{{ city?.name || 'Repository' }}</b
        ><ChevronDown v-if="!publicDemo" :size="15" />
      </button>
      <button
        v-if="districtFolder"
        class="district-back"
        title="Eine Ebene zurück"
        aria-label="Übergeordnetes Viertel öffnen"
        :disabled="districtPending"
        @click="enterDistrict(districtFolder.split('/').slice(0, -1).join('/'))"
      >
        <ChevronLeft :size="16" /><span>{{ districtFolder }}</span>
      </button>
      <span v-else-if="city" class="branch" :title="city.branch"
        ><GitBranch :size="13" /><span>{{ city.branch }}</span></span
      >
      <div class="push"></div>
      <button
        v-if="city && view?.night"
        class="nightEntry"
        title="Night Drive starten (N)"
        aria-label="Night Drive"
        @click="nightDrive"
      >
        <CarFront :size="17" /><span>Night Drive</span>
      </button>
      <button class="search" aria-label="Datei suchen" @click="show('search')">
        <Search :size="16" /><span>Datei suchen</span><kbd>/</kbd>
      </button>
      <button class="icon wide" title="Hilfe und Steuerung" aria-label="Hilfe" @click="show('help')">
        <CircleHelp :size="19" />
      </button>
      <button class="icon wide fullscreen" title="Vollbild" aria-label="Vollbild" @click="toggleFull">
        <component :is="full ? Minimize : Maximize" :size="18" />
      </button>
      <a
        v-if="publicDemo"
        class="open downloadDemo"
        :href="windowsDownload"
        aria-label="Gitropolis.exe herunterladen"
        >Windows-EXE</a
      >
      <button class="open" aria-label="Repo öffnen" @click="show('repo')">
        <Plus :size="17" /><span>Repo öffnen</span>
      </button>
    </header>
    <div v-if="!cruising && (districtPending || districtError)" class="district-status panel" role="status">
      <span>{{ districtPending ? 'Viertel wird geladen …' : districtError }}</span>
      <button aria-label="Meldung schließen" class="icon" @click="cancelDistrict"><X :size="16" /></button>
    </div>
    <div v-if="loading || failure" class="center panel">
      <LoaderCircle v-if="loading" class="spin" />{{ failure || 'Stadt entsteht …'
      }}<button v-if="failure" class="primary" @click="show('repo')">Repo öffnen</button>
    </div>
    <template v-if="city && current && !cruising">
      <aside class="stats panel" :class="{ collapsed }" v-if="!walking">
        <button
          class="overview"
          :aria-expanded="!collapsed"
          @click="collapsed = !collapsed"
          title="Stadtübersicht ein- oder ausblenden"
        >
          <Building2 :size="18" /><strong>Stadtübersicht</strong
          ><span class="mini"
            ><span
              ><b>{{ files.length }}</b> Häuser</span
            ><span v-if="!snapshot"
              ><b>{{ displayNumber(lines) }}</b> Zeilen</span
            ><span
              ><b>{{ idx + 1 }}</b> Commits</span
            ></span
          ><component class="fold" :is="collapsed ? Plus : Minus" :size="16" />
        </button>
        <div v-if="!collapsed" class="data">
          <div class="metric">
            <Box :size="15" />Gebäude<b>{{ displayNumber(files.length) }}</b>
          </div>
          <div
            class="metric"
            v-if="!snapshot"
            title="Alle Zeilen der ausgewerteten Textdateien, einschließlich Doku und Leerzeilen"
          >
            <CodeXml :size="16" />Zeilen<b>{{ displayNumber(lines) }}</b>
          </div>
          <div
            class="metric"
            :title="
              city.total > size ? 'Ausschnitt aus dem aktuellen Branch' : 'Erste Elternlinie des Branches'
            "
          >
            <GitCommitHorizontal :size="16" />Commits<b
              >{{ idx + 1 }}<small> / {{ size }}</small></b
            >
          </div>
          <div class="legendTitle">
            {{ modeLabel
            }}<button v-if="filter" @click="toggleGroup(filter)" title="Alle einblenden">
              Alle <X :size="11" />
            </button>
          </div>
          <div class="bar">
            <i v-for="s in visible" :key="s.name" :style="{ background: s.color, flexGrow: s.count }"></i>
          </div>
          <div class="legend">
            <button
              v-for="(s, i) in visible"
              :key="s.name"
              @click="toggleGroup(mode === 'language' ? s.name : String(i))"
              :title="s.name + ' hervorheben'"
              :class="{ muted: filter !== null && filter !== (mode === 'language' ? s.name : String(i)) }"
            >
              <i class="dot" :style="{ background: s.color }"></i>{{ s.name }}<span>{{ s.count }}</span>
            </button>
            <button
              v-if="flagged"
              @click="toggleGroup('markers')"
              :aria-pressed="filter === 'markers'"
              class="flag"
              title="Dateien mit TODO, FIXME oder HACK hervorheben"
            >
              <i></i>Baustellen<span>{{ flagged }}</span>
            </button>
          </div>
        </div>
      </aside>

      <nav class="modes panel" aria-label="Farbschema">
        <button
          v-for="m in snapshot ? modes.slice(0, 1) : modes"
          :key="m.value"
          :aria-pressed="mode === m.value"
          @click="changeMode(m.value)"
          :title="m.label"
        >
          <component :is="m.icon" :size="15" />{{ m.label }}
        </button>
      </nav>
      <div class="tools" v-if="!selected && !walking">
        <button
          class="compass"
          @click="home"
          title="Kamera zurücksetzen (R)"
          aria-label="Kamera zurücksetzen"
        >
          <svg viewBox="0 0 64 64" :style="{ transform: 'rotate(' + -heading + 'rad)' }">
            <circle cx="32" cy="32" r="25" fill="#0c1522" fill-opacity=".92" stroke="#39465b" />
            <path
              v-for="a in 24"
              :key="a"
              :transform="'rotate(' + 15 * a + ' 32 32)'"
              :d="a % 6 ? 'M32 9 v2' : 'M32 9 v4'"
              stroke="#8595ab"
              stroke-width="1"
            />
            <text
              x="32"
              y="12"
              text-anchor="middle"
              fill="#fff"
              stroke="#0a111c"
              stroke-width="4"
              paint-order="stroke"
            >
              N
            </text>
            <path d="M32 16 L38 35 L32 32 L26 35 Z" fill="#62f5c7" />
            <path d="M32 48 L38 35 L32 32 L26 35 Z" fill="#a2afc3" />
          </svg>
        </button>
        <div class="stack panel">
          <button title="Vergrößern (+)" aria-label="Vergrößern" @click="view?.zoom(1.26)"><Plus /></button>
          <button title="Verkleinern (−)" aria-label="Verkleinern" @click="view?.zoom(0.8)"><Minus /></button>
          <button title="Stadt zentrieren (R)" aria-label="Stadt zentrieren" @click="home">
            <LocateFixed />
          </button>
        </div>
        <div class="stack panel">
          <button
            :title="top ? 'Zurück zu 3D' : 'Draufsicht'"
            aria-label="Draufsicht"
            :aria-pressed="top"
            @click="overhead"
          >
            <Map />
          </button>
          <button
            title="Automatisch drehen (O)"
            aria-label="Automatisch drehen"
            :aria-pressed="automatic"
            @click="orbit(!automatic)"
          >
            <Orbit />
          </button>
          <button
            v-if="view?.walk"
            title="Rundgang auf Straßenhöhe (G)"
            aria-label="Rundgang"
            @click="street(true)"
          >
            <Footprints />
          </button>
        </div>
      </div>
      <div v-if="walking" class="walk panel">
        <Footprints :size="17" /><b>Rundgang</b>
        <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Gehen · Ziehen zum Umsehen</span>
        <button class="icon" title="Rundgang beenden (Esc)" aria-label="Rundgang beenden" @click="home">
          <X :size="17" />
        </button>
      </div>
      <div v-if="walking && !selected" class="pad">
        <button
          class="panel"
          v-for="(k, i) in ['a', 'w', 's', 'd']"
          :key="k"
          :aria-label="k"
          @pointerdown="pressArrow($event, k)"
          @lostpointercapture="view?.drive?.(k, false)"
          @contextmenu.prevent
        >
          <component :is="[ChevronLeft, ChevronUp, ChevronDown, ChevronRight][i]" :size="19" />
        </button>
      </div>

      <aside v-if="selected" class="inspector panel">
        <div class="section">
          <span class="label"
            ><i class="dot" :style="{ background: tone(language(selected.path, selected.treeSha)) }"></i
            >{{ language(selected.path, selected.treeSha) }}</span
          ><button class="icon" title="Schließen" @click="pick(null)"><X :size="17" /></button>
        </div>
        <h2>{{ base(selected.path) }}</h2>
        <button class="path" @click="copyPath" title="Dateipfad kopieren">
          <span>{{ selected.path }}</span
          ><component :is="copied ? Check : Copy" :size="14" />
        </button>
        <p v-if="selected.markers" class="flag">{{ selected.markers }} × TODO, FIXME oder HACK</p>
        <p v-if="selected.treeSha">Öffne das Viertel, um seine Unterordner und Dateien zu laden.</p>
        <div v-else-if="snapshot" class="fileStats">
          <div>
            <b>{{ displayNumber(selected.bytes ?? 0) }}</b
            >Byte
          </div>
        </div>
        <template v-else>
          <div class="fileStats">
            <div>
              <b>{{ displayNumber(selected.lines) }}</b
              >Zeilen
            </div>
            <div>
              <b>{{ selected.complexity }}</b
              >Komplexität
            </div>
            <div>
              <b>{{ selected.changes }}</b
              >Änderungen
            </div>
          </div>
          <div class="section">
            <span class="label">Zeilenverlauf</span><small>{{ idx + 1 }} / {{ size }}</small>
          </div>
          <div class="spark">
            <button
              v-for="(v, i) in timeline"
              :key="i"
              :title="stamp(city.commits[i].date) + ' · ' + v + ' Zeilen'"
              @click="jump(i)"
              :class="{ now: i === idx }"
            >
              <i :style="{ height: (v / maxLines) * 100 + '%' }"></i>
            </button>
          </div>
          <div class="label" v-if="changes.length">Zuletzt geändert</div>
          <button v-for="{ c, i } in changes.slice(0, 2)" :key="c.hash" class="revision" @click="jump(i)">
            <code>{{ c.hash.slice(0, 7) }}</code
            ><span>{{ c.subject }}</span>
          </button>
        </template>
        <button class="focus" :disabled="districtPending" @click="pick(selected.path, true)">
          <component :is="selected.treeSha ? FolderOpen : Crosshair" :size="15" />
          {{ selected.treeSha ? 'Viertel öffnen' : 'Gebäude anfliegen' }}
        </button>
      </aside>
      <div v-if="tip" class="tooltip panel" :style="{ left: tip.x + 'px', top: tip.y + 'px' }">
        <strong
          ><i class="dot" :style="{ background: colorFor(tip.file, mode) }"></i
          >{{ base(tip.file.path) }}</strong
        >
        <small v-if="tip.file.treeSha">Viertel · Doppelklick zum Öffnen</small>
        <small v-else-if="snapshot">{{ displayNumber(tip.file.bytes ?? 0) }} Byte</small>
        <small v-else
          >{{ displayNumber(tip.file.lines) }} Zeilen · {{ tip.file.changes }}
          {{ tip.file.changes === 1 ? 'Änderung' : 'Änderungen' }}</small
        >
      </div>
      <div v-if="!files.length" class="center panel">Keine Textdateien in diesem Commit</div>

      <footer class="timeline panel">
        <div class="transport">
          <button
            class="icon"
            :disabled="!idx"
            title="Vorheriger Commit (←)"
            aria-label="Vorheriger Commit"
            @click="jump(idx - 1)"
          >
            <ChevronLeft :size="19" />
          </button>
          <button
            class="play"
            :disabled="!last"
            :title="playing ? 'Pause' : 'Verlauf abspielen'"
            :aria-label="playing ? 'Pause' : 'Verlauf abspielen'"
            @click="play"
          >
            <component :is="playing ? Pause : Play" :size="17" fill="currentColor" />
          </button>
          <button
            class="icon"
            :disabled="idx >= last"
            title="Nächster Commit (→)"
            aria-label="Nächster Commit"
            @click="jump(idx + 1)"
          >
            <ChevronRight :size="19" />
          </button>
        </div>
        <div class="timeBody">
          <div class="timeTop">
            <code :title="current.hash"
              ><GitCommitHorizontal :size="16" />{{ current.hash.slice(0, 7) }}</code
            >
            <span class="subject" :title="current.subject + ' · ' + current.author">{{
              current.subject
            }}</span>
            <strong>{{ stamp(current.date) }}</strong>
          </div>
          <div class="rail" :style="{ '--progress': (last ? (idx / last) * 100 : 100) + '%' }">
            <div class="line"></div>
            <i
              v-for="(_, i) in city.commits"
              :key="i"
              :style="{ left: (last ? (i / last) * 100 : 100) + '%' }"
              :class="{ past: i <= idx, thumb: i === idx }"
            ></i>
            <input
              type="range"
              min="0"
              :max="last"
              step="1"
              :value="idx"
              :disabled="!last"
              @input="jump(+($event.target as HTMLInputElement).value)"
              aria-label="Commit auswählen"
              :aria-valuetext="current.subject"
            />
          </div>
          <div class="timeFoot" :data-date="stamp(current.date)">
            <span>{{ stamp(city.commits[0].date) }}</span
            ><span v-if="city.total > size">Letzte {{ size }} Commits</span
            ><span>{{ stamp(city.commits[last].date) }}</span>
          </div>
        </div>
        <button class="speed" title="Wiedergabegeschwindigkeit" @click="cycleSpeed">{{ speed }}×</button>
      </footer>
      <button class="mobileHelp icon" @click="show('help')" title="Hilfe"><CircleHelp :size="18" /></button>
    </template>

    <div v-if="modal" class="backdrop" @click.self="close">
      <section role="dialog" aria-modal="true" class="dialog panel" :class="modal">
        <button class="close icon" @click="close" title="Schließen"><X :size="18" /></button>
        <template v-if="modal === 'repo'">
          <div class="emblem"><FolderGit2 /></div>
          <h1>Repository öffnen</h1>
          <template v-if="publicDemo">
            <template v-if="appSlug">
              <button v-if="!signedIn" class="secondary" :disabled="!!busy" @click="connect()"><Github :size="17"/>Sign in with GitHub</button>
              <template v-else>
                <div style="max-height: 180px; overflow: auto">
                  <button v-for="r in privateRepos" :key="r.id" class="secondary" :disabled="!!busy" @click="connect(r.id)">{{ r.name }}</button>
                </div>
                <p v-if="!privateRepos.length">Keine privaten Repos gefunden. Wähle bei GitHub „Only select repositories“ und melde dich erneut an.</p>
                <button class="demo" :disabled="!!busy" @click="disconnect">Abmelden</button>
              </template>
              <a class="demo" target="_blank" rel="noopener noreferrer" :href="'https://github.com/apps/' + appSlug + '/installations/new'">Private Repos freigeben · nur lesen ↗</a>
            </template>
            <p>Lokale Projekte · Nur im Browser, ohne Upload oder Teilen. Die Gebäudehöhe folgt der Dateigröße.</p>
            <div style="display:flex; gap:10px; margin-bottom:20px">
              <button class="secondary" :disabled="!!busy" @click="folderInput?.click()"><FolderOpen :size="16"/>Ordner wählen</button>
              <button class="secondary" :disabled="!!busy" @click="zipInput?.click()"><FileCode2 :size="16"/>ZIP öffnen</button>
            </div>
            <input hidden ref="folderInput" type="file" webkitdirectory multiple @change="loadLocal($event, false)" />
            <input hidden ref="zipInput" type="file" accept=".zip,application/zip" @change="loadLocal($event, true)" />
          </template>
          <p v-else>Wähle ein lokales Git-Projekt oder gib ein öffentliches GitHub-Repository an.</p>
          <form @submit.prevent="analyze()">
            <label for="address">{{
              publicDemo ? 'Öffentliches GitHub-Repository' : 'GitHub-Adresse oder lokaler Pfad'
            }}</label>
            <input
              ref="inputBox"
              id="address"
              v-model="repo"
              :disabled="!!busy"
              placeholder="z. B. golang/example"
              autocomplete="off"
              spellcheck="false"
            />
            <template v-if="publicDemo">
              <label for="github-folder" style="margin-top: 12px">Unterordner (optional)</label>
              <input
                id="github-folder"
                v-model="githubFolder"
                :disabled="!!busy"
                placeholder="z. B. src/components"
              />
            </template>
            <p class="error" v-if="error" role="alert">{{ error }}</p>
            <button class="primary" :disabled="!!busy || !repo.trim()">
              <LoaderCircle v-if="busy" class="spin" :size="16" />{{
                busy || (publicDemo && view?.night ? 'Stadt bauen und losfahren' : 'Stadt bauen')
              }}<ArrowRight v-if="!busy" :size="16" />
            </button>
          </form>
          <button v-if="!publicDemo" class="secondary" :disabled="!!busy" @click="analyze(true)">
            <FolderOpen :size="17" />Lokalen Ordner auswählen
          </button>
          <button class="demo" :disabled="!!busy" @click="loadDemo">
            <Building2 :size="17" />Beispielstadt · WeatherApp<ArrowUpRight :size="15" />
          </button>
          <p v-if="publicDemo" class="privacy">Bis zu 40 GitHub-Anfragen pro Stunde in diesem Browser.</p>
          <p v-else class="privacy">
            Die Analyse läuft auf deinem Rechner. Für lokale Projekte ist keine Internetverbindung nötig.
          </p>
        </template>
        <template v-else-if="modal === 'search'">
          <div class="query">
            <Search :size="20" /><input
              ref="inputBox"
              v-model="query"
              placeholder="Nach Datei oder Ordner suchen …"
              @keyup.enter="findFile(matches[activeIndex])"
              @keydown.down.prevent="moveIndex(1)"
              @keydown.up.prevent="moveIndex(-1)"
            />
          </div>
          <div class="results">
            <div class="label">{{ query ? 'Suchergebnisse' : 'Höchste Gebäude' }}</div>
            <button
              v-for="(f, i) in matches"
              :key="f.path"
              :class="{ result: true, active: i === activeIndex }"
              @click="findFile(f)"
            >
              <component
                :is="f.treeSha ? FolderOpen : FileCode2"
                :size="18"
                :style="{ color: tone(language(f.path, f.treeSha)) }"
              />
              <div>
                <b>{{ base(f.path) }}</b
                ><small>{{ f.path }}</small>
              </div>
              <span>{{
                f.treeSha
                  ? 'Viertel'
                  : snapshot
                    ? displayNumber(f.bytes ?? 0) + ' B'
                    : displayNumber(f.lines) + ' Z.'
              }}</span>
            </button>
            <p v-if="!matches.length">Keine passende Datei in diesem Commit.</p>
          </div>
        </template>
        <template v-else>
          <div class="emblem"><Building2 /></div>
          <h1>Deine Code-Stadt</h1>
          <p>
            Jede auswertbare Textdatei wird zu einem Haus. Dateien aus demselben Hauptordner liegen in einem
            Viertel. Die Adresse bleibt über die Zeit am Dateipfad verankert.
          </p>
          <div class="keys">
            <div><span>Drehen &amp; neigen</span><b>Ziehen</b></div>
            <div><span>Verschieben</span><b>Rechts ziehen · Zwei Finger</b></div>
            <div><span>Zoomen</span><b>Mausrad · Zwei Finger</b></div>
            <div><span>Untersuchen · Anfliegen</span><b>Klick · Doppelklick</b></div>
            <div>
              <span>Verlauf · Abspielen</span><b><kbd>←</kbd> <kbd>→</kbd> <kbd>Leertaste</kbd></b>
            </div>
            <div>
              <span>Suchen · Zentrieren · Orbit</span><b><kbd>/</kbd> <kbd>R</kbd> <kbd>O</kbd></b>
            </div>
          </div>
          <p v-if="view?.walk">
            <b>Night Drive</b> startet mit N. Mit P wechselst du zwischen Autopilot und manueller Fahrt. W und
            S regeln das Tempo, A und D wählen die nächste Abbiegung. H blendet die Bedienung aus, R schaltet
            den Regen um und M den Ton. Esc beendet die Fahrt.
          </p>
          <p v-if="view?.walk">
            <b>Rundgang</b> startet mit G oder dem Fußspuren-Symbol. Gehe mit WASD oder den Pfeiltasten im
            Bild, ziehe zum Umsehen und drücke Esc zum Verlassen.
          </p>
          <p v-if="city?.github?.hierarchical || city?.local?.hierarchical || city?.privateRepo?.hierarchical">
            <b>Viertel</b> stehen für Ordner. Wähle ein Viertel in der Stadt aus und öffne es im
            Detailfenster, oder doppelklicke darauf. Die Schaltfläche oben führt eine Ebene zurück.
          </p>
          <p v-if="!snapshot">
            <b>Höhe</b> zeigt die geschätzte Komplexität. Zum Grundwert 1 kommen ein Punkt pro 25 Zeilen sowie
            Punkte für Verzweigungen. <b>Aktivität</b> zählt Änderungen je Pfad im geladenen Zeitraum. Klicke
            einen Legendeneintrag zum Filtern an.
          </p>
          <p>
            <b>Baustellen</b> tragen gelb-schwarze Streifen, wenn Gitropolis Hinweise wie TODO, FIXME oder
            HACK erkennt. Das ist ein Anhaltspunkt für offene Arbeiten.
          </p>
          <p>
            <b>Verlauf</b> folgt bei Merge-Commits dem ersten Elternteil. Umbenennungen ergeben neue Gebäude.
            Binärdateien, gängige Lockfiles und Dateien über 1 MiB bleiben außen vor.
          </p>
          <div class="buildtag">
            Gitropolis · {{ rendererName }} ·
            <a href="/NOTICE.txt" target="_blank" rel="noopener">Lizenzen</a>
          </div>
        </template>
      </section>
    </div>
  </main>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, reactive, watch, computed } from 'vue'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Pause,
  Play,
  Radio,
  CloudRain,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  FolderOpen,
  Route,
  Eye,
  EyeOff,
  Plus,
  Minus,
  Share2,
  Check,
} from 'lucide-vue-next'
import type { Lot, Viewport } from './types'
import { emptyInfo, network, type Direction } from './route'
import Cockpit from './Cockpit.vue'
import { windshield, cabin } from './weather'
const props = defineProps<{
  viewport: Viewport
  city: string
  commit: string
  lots: Lot[]
  span: number
  shareUrl?: string
}>()
const linkCopied = ref(false)
async function copyTripLink() {
  if (!props.shareUrl) return
  try {
    await navigator.clipboard.writeText(props.shareUrl)
    linkCopied.value = true
  } catch {
    window.prompt('Link zur Nachtfahrt kopieren', props.shareUrl)
  }
}
const emit = defineEmits<{ exit: [] }>()
const opt = reactive({ auto: true, rain: true, paused: false, target: 46 })
const nodes = network(props.lots)
const mapPath = nodes
  .flatMap((a) =>
    a.links.filter((b) => a.id < b.id).map((b) => 'M' + a.x + ' ' + a.z + ' L' + b.x + ' ' + b.z),
  )
  .join(' ')
const extent = Math.max(...nodes.flatMap((p) => [Math.abs(p.x), Math.abs(p.z)])) + 0.7
const data = ref(emptyInfo()),
  glass = ref<HTMLCanvasElement>(),
  chooser = ref<HTMLInputElement>()
const muted = ref(false),
  playing = ref(true),
  clean = ref(false),
  full = ref(!!document.fullscreenElement)
const volume = ref(0.44),
  track = ref('Midnight Merge'),
  issue = ref(''),
  time = ref(0)
let sounds: ReturnType<typeof cabin> | undefined, weather: ReturnType<typeof windshield> | undefined
const audio = new Audio('/midnight.mp3')
audio.loop = true
let local = '',
  last = performance.now(),
  lastHUD = 0
function mix() {
  audio.volume = muted.value ? 0 : volume.value * 0.83
}
watch([volume, muted], mix)
function radio() {
  issue.value = ''
  if (!audio.paused) {
    audio.pause()
    return
  }
  mix()
  audio.play().catch(() => {
    playing.value = false
    issue.value = 'Wiedergabe starten'
  })
}
function useSong(song?: File) {
  audio.pause()
  if (local) URL.revokeObjectURL(local)
  local = song ? URL.createObjectURL(song) : ''
  audio.src = local || '/midnight.mp3'
  track.value = song ? song.name.replace(/\.[^.]+$/, '') : 'Midnight Merge'
  radio()
}
function chooseSong() {
  const file = chooser.value?.files?.[0]
  if (file) useSong(file)
  if (chooser.value) chooser.value.value = ''
}
function toggleAuto() {
  opt.auto = !opt.auto
  opt.target = opt.auto || opt.paused ? 46 : Math.max(data.value.speed, 10)
}
function adjust(diff: number) {
  if (opt.auto) toggleAuto()
  opt.target = Math.min(75, Math.max(0, opt.target + diff))
  opt.paused = false
}
function steer(d: Direction) {
  if (opt.auto) toggleAuto()
  props.viewport.turn?.(d)
}
function fullscreen() {
  if (document.fullscreenElement) document.exitFullscreen()
  else document.documentElement.requestFullscreen().catch(() => {})
}
function sync() {
  full.value = !!document.fullscreenElement
}
function key(e: KeyboardEvent) {
  if (e.ctrlKey || e.altKey || e.metaKey) return
  if (e.target instanceof HTMLInputElement && e.key.startsWith('Arrow')) return
  if (e.key === 'Escape') {
    if (clean.value) clean.value = false
    else emit('exit')
    return
  }
  const k = e.key.toLowerCase()
  if (e.repeat && !['w', 's', 'arrowup', 'arrowdown'].includes(k)) return
  switch (k) {
    case ' ':
      opt.paused = !opt.paused
      break
    case 'arrowup':
    case 'w':
      adjust(5)
      break
    case 'arrowdown':
    case 's':
      adjust(-5)
      break
    case 'arrowleft':
    case 'a':
      steer(-1)
      break
    case 'arrowright':
    case 'd':
      steer(1)
      break
    case 'p':
      toggleAuto()
      break
    case 'm':
      muted.value = !muted.value
      break
    case 'r':
      opt.rain = !opt.rain
      break
    case 'h':
      clean.value = !clean.value
      break
    case 'f':
      fullscreen()
      break
    default:
      return
  }
  e.preventDefault()
}
const direction = computed(() => data.value.queued ?? data.value.turn)
onMounted(() => {
  weather = windshield(glass.value!)
  try {
    sounds = cabin()
  } catch {}
  audio.onplaying = () => {
    playing.value = true
    issue.value = ''
  }
  audio.onpause = () => {
    playing.value = false
  }
  audio.onerror = () => {
    playing.value = false
    issue.value = 'Audio nicht lesbar'
  }
  audio.ontimeupdate = () => {
    time.value = audio.currentTime / (audio.duration || 96)
  }
  radio()
  props.viewport.night?.(opt, (info) => {
    const now = performance.now()
    weather?.draw(Math.min(0.08, (now - last) / 1000), info.speed, opt.rain)
    last = now
    if (now - lastHUD > 33) {
      data.value = { ...info }
      sounds?.update(info.speed, opt.rain, muted.value ? 0 : volume.value * 1.6)
      lastHUD = now
    }
  })
  document.addEventListener('fullscreenchange', sync)
  window.addEventListener('keydown', key)
})
onBeforeUnmount(() => {
  props.viewport.night?.(null)
  window.removeEventListener('keydown', key)
  document.removeEventListener('fullscreenchange', sync)
  audio.pause()
  audio.onerror = null
  audio.removeAttribute('src')
  audio.load()
  if (local) URL.revokeObjectURL(local)
  weather?.dispose()
  sounds?.dispose()
})
</script>
<template>
  <section class="night" :class="{ clean }">
    <canvas ref="glass" class="glass" aria-hidden="true" />
    <Cockpit :info="data" :auto="opt.auto" />
    <div class="topdrive">
      <div class="tripname shade">
        <button aria-label="Zurück zur Stadt" @click="emit('exit')" title="Zurück zur Stadt (Esc)">
          <ArrowLeft />
        </button>
        <div>
          <small>Night Drive</small><strong>{{ city }}</strong>
        </div>
      </div>
      <div class="controls shade">
        <button
          v-if="shareUrl"
          @click="copyTripLink"
          :title="linkCopied ? 'Link kopiert' : 'Nachtfahrt teilen'"
          :aria-label="linkCopied ? 'Link kopiert' : 'Nachtfahrt teilen'"
        >
          <component :is="linkCopied ? Check : Share2" />
        </button>
        <button class="pilot" :aria-pressed="opt.auto" @click="toggleAuto" title="Autopilot umschalten (P)">
          <Route /><span>{{ opt.auto ? 'Autopilot' : 'Manuell' }}</span>
        </button>
        <button
          :title="opt.paused ? 'Weiterfahren' : 'Fahrt pausieren'"
          :aria-label="opt.paused ? 'Weiterfahren' : 'Fahrt pausieren'"
          @click="opt.paused = !opt.paused"
        >
          <component :is="opt.paused ? Play : Pause" />
        </button>
        <button :aria-pressed="opt.rain" title="Regen (R)" aria-label="Regen" @click="opt.rain = !opt.rain">
          <CloudRain />
        </button>
        <button title="Ton (M)" aria-label="Ton" @click="muted = !muted">
          <component :is="muted ? VolumeX : Volume2" />
        </button>
        <button class="expandDrive" title="Vollbild (F)" @click="fullscreen">
          <component :is="full ? Minimize : Maximize" />
        </button>
        <button title="Ambient-Modus (H)" aria-label="Ambient-Modus" @click="clean = true"><EyeOff /></button>
      </div>
    </div>
    <button v-if="clean" class="restore shade" title="Bedienung einblenden (H)" @click="clean = false">
      <Eye />
    </button>
    <section class="gps">
      <div class="way">
        <component :is="direction === 1 ? ArrowRight : direction === -1 ? ArrowLeft : ArrowUp" /><strong>{{
          data.street.split('/').pop() || city
        }}</strong>
      </div>
      <svg :viewBox="[-extent, -extent, 2 * extent, 2 * extent].join(' ')" class="navmap">
        <path :d="mapPath" fill="none" stroke="#354d69" style="stroke-width: 0.35" />
        <path :d="mapPath" fill="none" stroke="#7193b5" style="stroke-width: 0.08" />
        <g
          :transform="
            'translate(' +
            data.x +
            ' ' +
            data.z +
            ') rotate(' +
            (data.yaw * 180) / Math.PI +
            ') scale(' +
            extent / 8 +
            ')'
          "
        >
          <circle r="1.7" fill="#39ffd833" />
          <path d="M0 -1.2L.72 .79L0 .48L-.72 .79Z" fill="#5cf9df" style="stroke-width: 0" />
        </g>
      </svg>
      <div class="gpsname">{{ data.file.split('/').pop() }}</div>
    </section>
    <section class="stereo">
      <div class="station">
        <Radio />Gitropolis FM<span>{{ commit }}</span>
      </div>
      <div class="song">
        <button
          aria-label="Musik abspielen oder pausieren"
          title="Musik abspielen oder pausieren"
          @click="radio"
        >
          <component :is="playing ? Pause : Play" fill="currentColor" />
        </button>
        <div>
          <b>{{ issue || track }}</b>
          <div class="elapsed"><i :style="{ width: time * 100 + '%' }"></i></div>
        </div>
        <button
          v-if="track !== 'Midnight Merge'"
          title="Zurück zu Gitropolis FM"
          aria-label="Zurück zu Gitropolis FM"
          @click="useSong()"
        >
          <Radio />
        </button>
        <button title="Eigene Musik öffnen" aria-label="Eigene Musik öffnen" @click="chooser?.click()">
          <FolderOpen />
        </button>
        <input type="file" ref="chooser" accept="audio/*" hidden @change="chooseSong" />
      </div>
      <div class="level">
        <VolumeX /><input
          aria-label="Lautstärke"
          type="range"
          min="0"
          max="1"
          step=".01"
          v-model.number="volume"
          @input="muted = false"
        /><Volume2 />
      </div>
    </section>
    <div class="manual shade" v-if="!opt.auto">
      <button @click="steer(-1)" :aria-pressed="data.queued === -1" title="Links abbiegen (A)">
        <ArrowLeft />
      </button>
      <button @click="steer(0)" :aria-pressed="data.queued === 0" title="Geradeaus"><ArrowUp /></button>
      <button @click="steer(1)" :aria-pressed="data.queued === 1" title="Rechts abbiegen (D)">
        <ArrowRight />
      </button>
      <button @click="adjust(-5)" title="Bremsen (S)"><Minus /></button><b>{{ opt.target }} km/h</b
      ><button @click="adjust(5)" title="Beschleunigen (W)"><Plus /></button>
    </div>
    <div v-if="opt.paused" class="paused shade">
      <button @click="opt.paused = false"><Play /> Weiterfahren</button>
    </div>
  </section>
</template>
<style src="./night.css"></style>

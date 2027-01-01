<script setup lang="ts">
import type { DriveInfo } from './route'
defineProps<{ info: DriveInfo; auto: boolean }>()
</script>
<template>
  <div class="shell">
    <svg class="trim" viewBox="0 0 1600 900" preserveAspectRatio="none">
      <defs>
        <linearGradient id="lining" x1="0" x2="0.05" y1="0" y2="1">
          <stop stop-color="#343e5c" />
          <stop offset=".045" stop-color="#141a30" />
          <stop offset=".4" stop-color="#0b0e1e" />
          <stop offset=".78" stop-color="#19142d" />
          <stop offset="1" stop-color="#060713" />
        </linearGradient>
        <linearGradient id="leather" x1="0" y1="0" x2="0" y2="1">
          <stop stop-color="#333c58" />
          <stop offset=".18" stop-color="#181f36" />
          <stop offset=".38" stop-color="#11152b" />
          <stop offset=".46" stop-color="#202638" />
          <stop offset=".49" stop-color="#070b15" />
          <stop offset="1" stop-color="#040610" />
        </linearGradient>
        <linearGradient id="glow">
          <stop stop-color="#fc468e" />
          <stop offset=".42" stop-color="#636bfb" />
          <stop offset=".73" stop-color="#39e5ff" />
          <stop offset="1" stop-color="#8853ff" />
        </linearGradient>
        <pattern id="grid" width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M0 0l6 6M-3 3l6 6M3 -3l6 6" stroke="#7186a4" stroke-opacity=".22" />
        </pattern>
        <pattern id="vents" width="8" height="7" patternUnits="userSpaceOnUse">
          <rect width="8" height="7" fill="#060911" />
          <path d="M0 1h8" stroke="#34405c" />
        </pattern>
      </defs>
      <path d="M0 0H1600V684L1450 30 Q800 -3 150 30L0 684Z" fill="#060814" />
      <path d="M0 615L142 30L96 0H0Z M1600 615L1458 30L1504 0H1600Z" fill="url(#lining)" />
      <path
        d="M0 626L148 29 Q800 -9 1452 29L1600 626"
        fill="none"
        stroke="url(#glow)"
        opacity=".37"
        style="stroke-width: 4"
      />
      <path d="M0 632 Q760 576 1600 632V900H0Z" fill="#101426" stroke="#677592" />
      <path d="M0 647 Q810 576 1600 647L1600 900H0Z" fill="url(#leather)" />
      <path d="M0 647 Q810 576 1600 647L1600 900H0Z" fill="url(#grid)" opacity=".43" />
      <path d="M0 652Q800 592 1600 652" fill="none" stroke="#9198b1" stroke-dasharray="4 5" opacity=".58" />
      <path d="M210 648L265 628H1080L1120 643Z" fill="#090d19" />
      <path d="M0 719L417 687H966L1600 713V900H0Z" fill="#0c0f1c" stroke="#334159" />
      <path d="M0 752L413 719H978L1600 755V789L980 757H410L0 789Z" fill="url(#vents)" />
      <path
        d="M0 723L413 690H979L1600 718"
        fill="none"
        stroke="url(#glow)"
        style="filter: blur(7px); stroke-width: 10"
      />
      <path d="M0 723L413 690H979L1600 718" fill="none" stroke="url(#glow)" style="stroke-width: 3" />
      <path d="M0 804L466 769H983L1600 805V900H0Z" fill="url(#lining)" />
      <path
        d="M320 770L391 637Q408 606 456 603Q685 585 894 603Q948 605 966 637L1039 770V900H320Z"
        fill="url(#leather)"
        stroke="#41475e"
      />
      <path
        d="M355 767L409 654Q417 635 462 627Q680 602 894 627Q928 629 946 654L1008 767V900H355Z"
        fill="#050914"
        stroke="#282f4c"
      />
    </svg>
    <div class="console">
      <svg viewBox="-200 -200 400 400" class="dash">
        <defs>
          <linearGradient id="rim" x1="0" y1="0" x2=".95" y2=".6">
            <stop stop-color="#3d2945" />
            <stop offset=".45" stop-color="#1b2031" />
            <stop offset=".86" stop-color="#132134" />
            <stop offset="1" stop-color="#394462" />
          </linearGradient>
          <linearGradient id="alloy" x2="0" y2="1">
            <stop stop-color="#8197ac" />
            <stop offset=".24" stop-color="#303d5c" />
            <stop offset="1" stop-color="#0c0c18" />
          </linearGradient>
          <radialGradient id="hub">
            <stop stop-color="#252b43" />
            <stop offset="1" stop-color="#0b0d1a" />
          </radialGradient>
        </defs>
        <g transform="translate(0,-62)">
          <circle r="82" fill="#070e1c" stroke="#293550" />
          <g v-for="i in 61" :key="i" :transform="'rotate(' + (i - 31) * 4.7 + ')'">
            <path
              :d="(i - 1) % 5 === 0 ? 'M0 -79v10' : 'M0 -79v5'"
              :stroke="i < info.speed / 1.5 + 1 ? '#52fbdf' : i > 52 ? '#ff3e83' : '#42516c'"
              style="stroke-width: 2.4"
            />
          </g>
          <path d="M-50 37 A62 62 0 1 1 50 37" stroke="#202e46" fill="none" />
          <path
            d="M-50 37 A62 62 0 1 1 50 37"
            stroke="#5bf3d8"
            fill="none"
            pathLength="90"
            :stroke-dasharray="info.speed + ' 91'"
            style="stroke-width: 3; filter: drop-shadow(0 0 3px #4bdcde)"
          />
          <g v-for="s in [-1, 1]" :key="s" :transform="'translate(' + s * 114 + ',14)'">
            <circle r="30" fill="#0e162a" stroke="#304058" />
            <path
              d="M-24 13 A27 27 0 1 1 24 13"
              fill="none"
              :stroke="s < 0 ? '#ec5a98' : '#5fcbf5'"
              style="stroke-width: 2"
            />
            <text y="-4" fill="#8ea1bf" text-anchor="middle" font-size="7">
              {{ s < 0 ? 'TRIP' : 'GEAR' }}
            </text>
            <text y="10" fill="#eaf7ff" text-anchor="middle" font-size="11">
              {{ s < 0 ? (info.distance / 1000).toFixed(2) : info.speed ? 'D' : 'P' }}
            </text>
          </g>
          <text y="-32" fill="#5cf8d3" text-anchor="middle" font-size="8" letter-spacing="2">
            {{ auto ? 'AUTO' : 'MANUAL' }}
          </text>
          <text
            y="10"
            text-anchor="middle"
            fill="#f3ffff"
            font-size="42"
            style="
              font-family: var(--display);
              font-weight: 600;
              letter-spacing: -2px;
              filter: drop-shadow(0 0 5px #84eaff85);
            "
          >
            {{ info.speed }}
          </text>
          <text y="26" text-anchor="middle" fill="#94aece" font-size="9" letter-spacing="2">KM/H</text>
        </g>
        <g :transform="'rotate(' + info.steer * 57 + ')'">
          <circle r="173" stroke="#030612" style="stroke-width: 38" fill="none" />
          <circle r="174" stroke="url(#rim)" style="stroke-width: 33" fill="none" />
          <circle r="172" stroke="#0a0c17" style="stroke-width: 21; filter: blur(3px)" fill="none" />
          <circle r="161" fill="none" stroke="#727996" stroke-dasharray="3 3" opacity=".59" />
          <path d="M-4 -189h8v31h-8Z" fill="#5df7d4" />
          <path
            d="M-172 -37Q-151 -14 -78 -18H78Q147 -17 173 -37V32L71 52L24 166H-24L-71 52L-172 32Z"
            fill="url(#alloy)"
            stroke="#080b17"
          />
          <path
            d="M-163 -29Q-138 -14 -84 -14H84Q139 -14 163 -29V17L65 40L16 163H-16L-65 40L-163 17Z"
            fill="#101427"
          />
          <g v-for="s in [-1, 1]" :key="s" :transform="'scale(' + s + ',1)'">
            <path d="M89 -9L143 -13L146 7L89 16Z" fill="#050a16" stroke="#33405e" />
            <path d="M99 2h7m9 -1h7m9 -1h7m-3 -3v6" stroke="#93d7f0" />
          </g>
          <path
            d="M-69 -20Q0 -35 69 -20Q84 -15 76 17L45 68Q30 84 -30 84L-45 68L-76 17Q-84 -15 -69 -20"
            fill="url(#hub)"
            stroke="#303751"
          />
          <image href="/mark.svg" x="-14" y="-10" width="28" height="29" />
        </g>
      </svg>
    </div>
  </div>
</template>
<style scoped>
.shell,
.trim {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.console {
  position: absolute;
  bottom: 0;
  left: 42.5%;
  width: min(66vh, 44vw);
  height: min(66vh, 44vw);
  transform: translate(-50%, 47%);
  font-family: var(--mono);
}
.dash {
  width: 100%;
  height: 100%;
  overflow: visible;
}
@media (max-aspect-ratio: 6/5) {
  .console {
    left: 48%;
    width: min(60vh, 80vw);
    height: min(60vh, 80vw);
    bottom: 5vh;
  }
}
@media (max-width: 680px) and (orientation: portrait) {
  .console {
    left: 50%;
    bottom: 11vh;
    width: min(47vh, 88vw);
    height: min(47vh, 88vw);
  }
}
</style>

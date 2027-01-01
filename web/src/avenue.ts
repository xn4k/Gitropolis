import * as T from 'three'
import { random } from './layout'
import type { Building, Lot } from './types'
import { network } from './route'

// A single atlas keeps facade names and street signs legible without an
// individual canvas and draw call per building.
export function avenue(lots: Lot[], buildings: Building[], span: number) {
  const group = new T.Group(),
    rand = random(38123)
  const atlas = document.createElement('canvas')
  atlas.width = 2048
  atlas.height = 2048
  const c = atlas.getContext('2d')!
  const texture = new T.CanvasTexture(atlas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  const names = new Map<string, number>(),
    vertices: number[] = [],
    uv: number[] = []
  const palette = ['#38ffff', '#fc4589', '#ff9d40', '#9a75ff', '#53ffbd']
  function sign(
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    width: number,
    height: number,
    text: string,
    k: number,
  ) {
    let index = names.get(text)
    if (index === undefined) {
      if (names.size >= 128) return
      index = names.size
      names.set(text, index)
      c.save()
      c.translate((index % 4) * 512, Math.floor(index / 4) * 64)
      const ink = palette[k % 5]
      c.fillStyle = '#060b1e'
      c.fillRect(0, 0, 512, 64)
      c.shadowColor = ink
      c.shadowBlur = 10
      c.strokeStyle = ink
      c.lineWidth = 2
      c.strokeRect(4, 4, 504, 56)
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.font = 'bold 39px monospace'
      c.fillStyle = ink
      c.fillText(text, 256, 33, 474)
      c.shadowBlur = 0
      c.restore()
    }
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
      [1, 1],
      [0, 1],
    ]) {
      vertices.push(x + dz * width * (a - 0.5), y + height * (b - 0.5), z - dx * width * (a - 0.5))
      uv.push(((index % 4) + 0.007 + 0.986 * a) / 4, 1 - (Math.floor(index / 4) + 0.04 + 0.92 * (1 - b)) / 32)
    }
  }
  const boxes: number[][] = [],
    lamps: number[] = [],
    hues: number[] = [],
    sizes: number[] = []
  function light(x: number, y: number, z: number, r: number, col: string) {
    lamps.push(x, y, z)
    hues.push(...new T.Color(col).toArray())
    sizes.push(r)
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, col: string) {
    boxes.push([x, y, z, w, h, d, ...new T.Color(col).toArray()])
  }
  for (const b of buildings) {
    const lot = lots.find((l) => Math.abs(l.x - b.x) <= l.w / 2 && Math.abs(l.z - b.z) <= l.d / 2)!
    const name = b.path.split('/').pop()!.slice(0, 21)
    const i = b.seed % 5
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      if ((b.x - lot.x) * dx + (b.z - lot.z) * dz < lot.w / 2 - 1) continue
      const x = b.x + dx * (b.w / 2 + 0.011),
        z = b.z + dz * (b.d / 2 + 0.011)
      sign(x, 0.163, z, dx, dz, 0.56, 0.091, name, i)
      box(x, 0.246, z, dx ? 0.072 : b.w, 0.013, dz ? 0.072 : b.d, palette[i])
      if (b.h > 0.72 && rand() > 0.42) {
        const glow = palette[(i + 2) % 5],
          bx = x + dx * 0.082,
          bz = z + dz * 0.082
        box(bx, 0.477, bz, dx ? 0.112 : 0.029, 0.38, dz ? 0.112 : 0.029, '#100d26')
        for (const side of [-1, 1]) {
          box(
            bx + dx * 0.043 + dz * side * 0.016,
            0.477,
            bz + dz * 0.043 + dx * side * 0.016,
            dx ? 0.009 : 0.004,
            0.36,
            dz ? 0.009 : 0.004,
            glow,
          )
          for (let j = 0; j < 5; j++)
            box(
              bx + dz * side * 0.016,
              0.36 + j * 0.059,
              bz + dx * side * 0.016,
              dx ? 0.048 : 0.004,
              0.015,
              dz ? 0.048 : 0.004,
              glow,
            )
        }
        light(bx, 0.45, bz, 0.63, glow)
      }
    }
  }
  for (const l of lots) {
    const r = l.w / 2
    for (const [nx, nz] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]) {
      for (const pos of [-r + 0.13, 0, r - 0.13]) {
        const x = l.x + nx * (r - 0.05) + nz * pos,
          z = l.z + nz * (r - 0.05) - nx * pos
        const col = pos === 0 ? '#ffa878' : '#8de6ff'
        box(x, 0.179, z, 0.014, 0.358, 0.014, '#162242')
        box(x + nx * 0.053, 0.36, z + nz * 0.053, nx ? 0.13 : 0.018, 0.014, nz ? 0.13 : 0.018, '#344064')
        box(x + nx * 0.096, 0.349, z + nz * 0.096, nx ? 0.068 : 0.023, 0.009, nz ? 0.068 : 0.023, col)
        light(x + nx * 0.096, 0.34, z + nz * 0.096, 0.32, col)
        if (pos < 0) {
          box(x, 0.24, z, 0.038, 0.102, 0.038, '#0c1020')
          for (let j = 0; j < 3; j++) {
            const on = j === (nx ? 0 : 2)
            const tone = on ? (nx ? '#39ffae' : '#ff2954') : '#252537'
            box(x + nz * 0.021, 0.208 + j * 0.032, z + nx * 0.021, 0.02, 0.02, 0.02, tone)
            if (on) light(x + nz * 0.036, 0.208 + j * 0.032, z + nx * 0.036, 0.131, tone)
          }
        }
      }
    }
  }
  // Recessed perimeter with a distant, unselectable skyline beyond the city.
  for (let i = 0; i < 200; i++) {
    const a = (i / 200) * Math.PI * 2,
      r = span * 0.78 + 3 + rand() * 2,
      h = rand() * 4 + 0.4
    const x = Math.sin(a) * r,
      z = Math.cos(a) * r
    box(x, h / 2 - 0.2, z, 0.86, h, 0.84, '#151430')
    for (let j = 0; j < 5; j++)
      box(x, h - 0.31 - j * 0.1, z, 0.87, 0.012, 0.85, rand() > 0.55 ? '#3d416e' : '#553060')
  }
  const faces = new T.BufferGeometry()
  faces.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  faces.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  group.add(new T.Mesh(faces, new T.MeshBasicMaterial({ map: texture, side: T.DoubleSide })))
  const fixtures = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), boxes.length)
  boxes.forEach(([x, y, z, w, h, d, r, g, b], i) => {
    fixtures.setMatrixAt(i, new T.Matrix4().makeScale(w, h, d).setPosition(x, y, z))
    fixtures.setColorAt(i, new T.Color(r, g, b))
  })
  group.add(fixtures)
  const flares = new T.BufferGeometry()
  flares.setAttribute('position', new T.Float32BufferAttribute(lamps, 3))
  flares.setAttribute('tint', new T.Float32BufferAttribute(hues, 3))
  flares.setAttribute('size', new T.Float32BufferAttribute(sizes, 1))
  const lens = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { scale: { value: 600 } },
    vertexShader: `attribute vec3 tint;attribute float size;varying vec3 colorLight;uniform float scale;
 void main(){vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=clamp(size*scale/max(.1,-p.z),1.,350.);colorLight=tint/(1.+.23*abs(p.z));}`,
    fragmentShader: `varying vec3 colorLight;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(colorLight*(.3*exp(-d*d*24.)+.7*exp(-d*d*440.)+exp(-d*d*1700.)),1.);}`,
  })
  group.add(new T.Points(flares, lens))
  const floor = new T.Mesh(
    new T.PlaneGeometry(span * 2.7, span * 2.7),
    new T.MeshBasicMaterial({ color: '#13162c' }),
  )
  floor.rotation.x = -Math.PI * 0.5
  floor.position.y = -0.014
  group.add(floor)
  const nodes = network(lots)
  // Ground-level city traffic occupies the opposite lane of long streets.
  const traffic = new T.Group()
  const fleet = nodes
    .filter((n) => n.links.some((p) => p.z < n.z - 0.1) && n.links.some((p) => p.z > n.z + 0.1))
    .slice(0, 15)
    .map((n) => {
      const body = new T.Group()
      function part(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
        const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color }))
        m.position.set(x, y, z)
        body.add(m)
      }
      part(0, 0.044, 0, 0.088, 0.039, 0.18, '#24263b')
      part(0, 0.069, -0.009, 0.076, 0.031, 0.104, '#0d1426')
      for (const s of [-1, 1]) {
        part(0.03 * s, 0.051, 0.092, 0.023, 0.009, 0.006, '#e1fcff')
        part(0.029 * s, 0.056, -0.092, 0.027, 0.009, 0.006, '#ff1541')
        part(0.038 * s, 0.028, 0.052, 0.016, 0.034, 0.031, '#070815')
        part(0.038 * s, 0.028, -0.052, 0.016, 0.034, 0.031, '#070815')
      }
      traffic.add(body)
      return { body, n, t: rand() }
    })
  group.add(traffic)
  return {
    group,
    update(dt: number, scale: number) {
      lens.uniforms.scale.value = scale
      for (const car of fleet) {
        car.t = (car.t + dt * 0.11) % 1
        car.body.position.set(car.n.x - 0.082, -0.01, car.n.z + (car.t - 0.5) * (lots[0].w + 0.66) * 2)
        car.body.scale.setScalar(Math.min(1, car.t * 15, (1 - car.t) * 15))
      }
    },
    dispose() {
      texture.dispose()
      fixtures.dispose()
      group.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Points) {
          o.geometry.dispose()
          o.material.dispose()
        }
      })
    },
  }
}

import type { Options, DriveInfo, Direction } from './route'
export interface City {
  privateRepo?: { folder: string; hierarchical: boolean }
  local?: { folder: string; hierarchical: boolean; open(folder: string): City }
  github?: { folder: string; root: string; hierarchical: boolean }
  name: string
  branch: string
  total: number
  commits: Commit[]
}
export interface Commit {
  hash: string
  date: string
  subject: string
  author: string
  added: number
  removed: number
  files: CodeFile[]
}
export interface CodeFile {
  treeSha?: string
  path: string
  lines: number
  bytes?: number
  complexity: number
  changes: number
  delta: number
  markers?: number
}
export type Mode = 'language' | 'activity' | 'complexity'
export interface Lot {
  x: number
  z: number
  w: number
  d: number
}
export interface Building extends Lot {
  path: string
  h: number
  color: string
  muted: boolean
  seed: number
  markers?: number
}
export interface Events {
  pick(path: string | null, fly?: boolean): void
  hover(path: string | null, x: number, y: number): void
  angle(rad: number): void
}
export interface Viewport {
  set(lots: Lot[], buildings: Building[], span: number, reset: boolean): void
  select(path: string | null, fly: boolean): void
  highlight(path: string | null): void
  zoom(factor: number): void
  home(): void
  orbit(enabled: boolean): void
  top(enabled: boolean): void
  walk?(enabled: boolean): void
  night?(opt: Options | null, report?: (info: DriveInfo) => void): void
  turn?(direction: Direction): void
  drive?(key: string, down: boolean): void
  destroy(): void
}

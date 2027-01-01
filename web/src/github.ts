import type { City, CodeFile } from './types'

type Entry = { path: string; type: string; sha: string; size?: number }
type Tree = { truncated: boolean; tree: Entry[] }
const cache = new Map<string, { expires: number; city: City }>()
const treeCache = new Map<string, Tree>()
const maxBuildings = 2500
const largeRepoKiB = 50_000
const blockKey = 'gitropolis.github.retryAt'
let blockedUntil = 0
const budgetKey = 'gitropolis.github.requests'

function reserveRequest() {
  const now = Date.now()
  const stored: unknown = JSON.parse(localStorage.getItem(budgetKey) || '[]')
  const recent = Array.isArray(stored)
    ? stored.filter(
        (time): time is number => typeof time === 'number' && time > now - 3_600_000 && time <= now,
      )
    : []
  if (recent.length >= 40) {
    const reset = new Date(Math.min(...recent) + 3_600_000)
    throw new Error(
      'Das Demo-Limit von 40 GitHub-Anfragen pro Stunde ist erreicht. Wieder verfügbar ab ' +
        reset.toLocaleTimeString() +
        '.',
    )
  }
  localStorage.setItem(budgetKey, JSON.stringify([...recent, now]))
}

async function github<T>(path: string, signal: AbortSignal): Promise<T> {
  return api<T>('repos/' + path, signal)
}

async function api<T>(path: string, signal: AbortSignal, token?: string): Promise<T> {
  const waitUntil = Math.max(blockedUntil, Number(localStorage.getItem(blockKey)) || 0)
  if (waitUntil > Date.now()) {
    throw new Error(
      'GitHub-Limit erreicht. Versuche es nach ' + new Date(waitUntil).toLocaleTimeString() + ' erneut.',
    )
  }
  if (navigator.locks) await navigator.locks.request(budgetKey, { signal }, reserveRequest)
  else reserveRequest()
  const response = await fetch('https://api.github.com/' + path, {
    ...(token ? { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' as const } : {}),
    signal,
    credentials: 'omit',
    redirect: 'error',
  })
  const retryAfter = response.headers.get('retry-after')
  if (
    response.headers.get('x-ratelimit-remaining') === '0' ||
    response.status === 429 ||
    response.status === 403
  ) {
    const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000
    blockedUntil = Math.max(
      Date.now() + 60_000,
      Date.now() + Number(retryAfter) * 1000,
      response.headers.get('x-ratelimit-remaining') === '0' ? reset : 0,
    )
    localStorage.setItem(blockKey, String(blockedUntil))
    if (!response.ok)
      throw new Error(
        'GitHub begrenzt die Anfragen gerade. Versuche es nach ' +
          new Date(blockedUntil).toLocaleTimeString() +
          ' erneut.',
      )
  }
  if (token && !response.ok) throw new Error('Zugriff fehlgeschlagen. Prüfe die Freigabe und melde dich erneut an.')
  if (response.status === 404)
    throw new Error('Repository oder Ordner nicht gefunden. Das Repository muss öffentlich sein.')
  if (!response.ok)
    throw new Error('GitHub konnte das Repository nicht laden (HTTP ' + response.status + ').')
  return response.json()
}

async function readTree(repo: string, sha: string, signal: AbortSignal, recursive = false): Promise<Tree> {
  const key = repo.toLowerCase() + ':' + sha + (recursive ? '?recursive=1' : '')
  const saved = treeCache.get(key)
  if (saved) return saved
  const tree = await github<Tree>(repo + '/git/trees/' + sha + (recursive ? '?recursive=1' : ''), signal)
  // Keep the cache bounded and avoid retaining giant recursive responses.
  if (!tree.truncated && tree.tree.length <= maxBuildings) {
    if (treeCache.size >= 24) treeCache.delete(treeCache.keys().next().value!)
    treeCache.set(key, tree)
  }
  return tree
}

function visibleEntries(tree: Tree, includeFolders: boolean) {
  return tree.tree.filter(
    (e) =>
      ((includeFolders && e.type === 'tree') || (e.type === 'blob' && e.size != null)) &&
      !/(?:^|\/)(?:node_modules|vendor|dist|\.git)(?:\/|$)/i.test(e.path),
  )
}

function showEntries(city: City, folder: string, entries: Entry[], hierarchical: boolean): City {
  if (!entries.length) throw new Error('Keine darstellbaren Dateien gefunden.')
  if (entries.length > maxBuildings) {
    throw new Error('Dieser Ordner hat mehr als 2.500 direkte Einträge. Gib einen engeren Unterordner an.')
  }
  const files: CodeFile[] = entries.map((entry) => ({
    path: folder ? folder + '/' + entry.path : entry.path,
    lines: 0,
    complexity: entry.type === 'tree' ? 45 : 1 + Math.round(Math.sqrt((entry.size ?? 0) / 32)),
    bytes: entry.size ?? 0,
    treeSha: entry.type === 'tree' ? entry.sha : undefined,
    changes: 0,
    delta: 0,
  }))
  return {
    ...city,
    ...(city.privateRepo
      ? { privateRepo: { folder, hierarchical } }
      : city.local
      ? { local: { ...city.local, folder, hierarchical } }
      : { github: { folder, root: city.github!.root, hierarchical } }),
    commits: [{ ...city.commits[0], files }],
  }
}

export async function importLocal(files: File[], zip: boolean, signal: AbortSignal): Promise<City> {
  const entries: Entry[] = []
  let count = 0
  let length = 0
  function add(path: string, size: number) {
    length += path.length
    if (++count > 200000 || length > 16000000) throw new Error('Bitte wähle einen kleineren Projektordner.')
    if (path.length > 4096 || /[\\\x00-\x1f]/.test(path) || /(^|\/)(\.{0,2}|\.git|node_modules|vendor|dist|__MACOSX)(\/|$)/i.test(path)) return
    entries.push({ path, size, type: 'blob', sha: '' })
  }
  if (zip) {
    const { ZipReader, BlobReader } = await import('@zip.js/zip.js')
    const reader = new ZipReader(new BlobReader(files[0]))
    try {
      for await (const item of reader.getEntriesGenerator({ signal })) {
        signal.throwIfAborted()
        if (!item.directory) add(item.filename.replace(/^\.\//, ''), item.uncompressedSize)
      }
    } catch {
      throw new Error('ZIP konnte nicht gelesen werden. Prüfe das Archiv oder wähle einen kleineren Ordner.')
    } finally {
      await reader.close()
    }
  } else {
    for (const file of files) add(file.webkitRelativePath, file.size)
  }
  if (!entries.length) throw new Error('Keine darstellbaren Dateien gefunden.')
  const root = entries[0].path.split('/')[0]
  const strip = entries.every(e => e.path.startsWith(root + '/'))
  if (strip) for (const e of entries) e.path = e.path.slice(root.length + 1)
  const hierarchical = entries.length > maxBuildings
  const base: City = {
    name: strip ? root : files[0].name.replace(/\.zip$/i, '') || 'Projekt',
    branch: 'Privat', total: 1, local: { folder: '', hierarchical, open },
    commits: [{ hash: 'lokal', date: new Date().toISOString(), subject: 'Lokaler Stand', author: 'Privat', added: 0, removed: 0, files: [] }],
  }
  function open(folder: string): City {
    if (!hierarchical) return showEntries(base, '', entries, false)
    const prefix = folder ? folder + '/' : ''
    const children = new Map<string, Entry>()
    for (const entry of entries) {
      if (!entry.path.startsWith(prefix)) continue
      const relative = entry.path.slice(prefix.length)
      const path = relative.split('/', 1)[0]
      if (!children.has(path)) children.set(path, path === relative ? { ...entry, path } : { path, type: 'tree', sha: 'local' })
    }
    return showEntries(base, folder, [...children.values()], true)
  }
  return open('')
}

export async function openGitHubDistrict(
  city: City,
  folder: string,
  signal: AbortSignal,
  sha?: string,
): Promise<City> {
  let treeID = sha || city.github!.root
  if (!sha && folder) {
    for (const segment of folder.split('/')) {
      const parent = await readTree(city.name, treeID, signal)
      const child = parent.tree.find((entry) => entry.type === 'tree' && entry.path === segment)
      if (!child) throw new Error('Unterordner nicht gefunden.')
      treeID = child.sha
    }
  }
  const tree = await readTree(city.name, treeID, signal)
  if (tree.truncated) throw new Error('GitHub konnte diesen Ordner nicht vollständig liefern.')
  return showEntries(city, folder, visibleEntries(tree, true), true)
}

export async function importGitHub(input: string, directory: string, signal: AbortSignal): Promise<City> {
  const match = input.trim().match(/^(?:(?:https:\/\/)?github\.com\/)?([\w.-]+)\/([\w.-]+)\/?$/i)
  const name = match && match[1] + '/' + match[2].replace(/\.git$/i, '')
  if (!name || name.split('/').some((s) => !s || s === '.' || s === '..')) {
    throw new Error('Gib eine GitHub-URL oder owner/repo ein.')
  }
  const folder = directory.trim().replace(/^\/+|\/+$/g, '')
  const segments = folder ? folder.split('/') : []
  if (segments.length > 8 || segments.some((s) => !s || s === '.' || s === '..')) {
    throw new Error('Gib einen Unterordner mit höchstens acht Ebenen an.')
  }
  const key = name.toLowerCase() + ':' + folder
  const saved = cache.get(key)
  if (saved && saved.expires > Date.now()) return saved.city
  const repo = await github<{ full_name: string; default_branch: string; private: boolean; size?: number }>(
    name,
    signal,
  )
  if (repo.private) throw new Error('Die Demo unterstützt öffentliche Repositories.')
  const head = await github<{
    sha: string
    commit: { message: string; committer: { date: string }; tree: { sha: string } }
  }>(name + '/commits/' + encodeURIComponent(repo.default_branch), signal)
  const root = head.commit.tree.sha
  const metadata: City = {
    name: repo.full_name,
    branch: repo.default_branch,
    github: { folder: '', root, hierarchical: false },
    total: 1,
    commits: [
      {
        hash: head.sha,
        date: head.commit.committer.date,
        subject: head.commit.message.split('\n')[0],
        author: repo.full_name,
        added: 0,
        removed: 0,
        files: [],
      },
    ],
  }
  let city: City
  if (folder || (repo.size ?? 0) >= largeRepoKiB) {
    city = await openGitHubDistrict(metadata, folder, signal)
  } else {
    const tree = await readTree(repo.full_name, root, signal, true)
    const entries = visibleEntries(tree, false)
    city =
      tree.truncated || entries.length > maxBuildings
        ? await openGitHubDistrict(metadata, '', signal, root)
        : showEntries(metadata, '', entries, false)
  }
  if (cache.size >= 24) cache.delete(cache.keys().next().value!)
  cache.set(key, { expires: Date.now() + 600_000, city })
  return city
}

type Installation = {
  id: number
  app_slug: string
  repository_selection: string
  permissions: Record<string, string>
}
type PrivateRepo = { id: number; full_name: string; private: boolean; default_branch: string }

// Expand breadth-first so even a large subtree cannot displace another district.
function privateSkyline(entries: Entry[]) {
  const files = entries.filter(e => e.type === 'blob')
  if (files.length <= maxBuildings) return files
  const children = new Map<string, Entry[]>()
  for (const entry of entries) {
    const parent = entry.path.substring(0, entry.path.lastIndexOf('/'))
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent)!.push(entry)
  }
  const queue = [...(children.get('') ?? [])]
  const visible: Entry[] = []
  for (let i = 0; i < queue.length; i++) {
    const entry = queue[i]
    const nested = children.get(entry.path)
    if (nested && visible.length + queue.length - i - 1 + nested.length <= maxBuildings) {
      queue.push(...nested)
    } else {
      visible.push(entry)
    }
  }
  return visible
}

export function privateSession(token: string, slug: string) {
  if (!token || !slug) throw new Error('GitHub-Anmeldung fehlt.')
  const allowed = new Map<number, PrivateRepo>()
  const trees = new Map<string, string>()
  let current: PrivateRepo | undefined
  async function* pages<T>(path: string, field: string, signal: AbortSignal) {
    for (let page = 1; ; page++) {
      if (!token) throw new Error('Abgemeldet.')
      const result = await api<Record<string, T[]>>(path + '?per_page=100&page=' + page, signal, token)
      yield* result[field]
      if (result[field].length < 100) return
    }
  }
  async function list(signal: AbortSignal) {
    allowed.clear()
    const result = new Map<number, PrivateRepo>()
    for await (const app of pages<Installation>('user/installations', 'installations', signal)) {
      if (app.app_slug !== slug || app.repository_selection !== 'selected' ||
          app.permissions.contents !== 'read' || Object.entries(app.permissions).some(
            ([key,value]) => !['contents','metadata'].includes(key) || value !== 'read')) continue
      for await (const repo of pages<PrivateRepo>('user/installations/' + app.id + '/repositories', 'repositories', signal)) {
        if (repo.private && /^[\w.-]+\/[\w.-]+$/.test(repo.full_name)) result.set(repo.id, repo)
      }
    }
    signal.throwIfAborted()
    if (!token) throw new Error('Abgemeldet.')
    for (const [id, repo] of result) allowed.set(id, repo)
    return Array.from(allowed.values(), ({id, full_name}) => ({id, name: full_name}))
  }
  async function open(id: number, folder: string, signal: AbortSignal): Promise<City> {
    const repo = allowed.get(id)
    if (!token || !repo || (folder && (current !== repo || !trees.has(folder)))) throw new Error('Keine Freigabe.')
    const ref = folder ? trees.get(folder)! : repo.default_branch
    const path = 'repos/' + repo.full_name + '/git/trees/' + encodeURIComponent(ref)
    let tree = await api<Tree>(path + (folder ? '' : '?recursive=1'), signal, token)
    const complete = !folder && !tree.truncated
    if (!folder && tree.truncated) {
      signal.throwIfAborted()
      if (!token || allowed.get(id) !== repo) throw new Error('Keine Freigabe.')
      tree = await api<Tree>(path, signal, token)
    }
    signal.throwIfAborted()
    if (!token || allowed.get(id) !== repo || tree.truncated) throw new Error('Viertel nicht verfügbar.')
    const all = visibleEntries(tree, true)
    const entries = complete ? privateSkyline(all) : all
    const city = showEntries({
      privateRepo: { folder, hierarchical: true }, name: repo.full_name, branch: repo.default_branch, total: 1,
      commits: [{ hash: 'privat', date: new Date().toISOString(), subject: 'Privater Stand', author: 'GitHub', added: 0, removed: 0, files: [] }],
    }, folder, entries, entries.some(e => e.type === 'tree'))
    if (!folder) trees.clear()
    current = repo
    for (const e of all) {
      if (e.type === 'tree') trees.set(folder ? folder + '/' + e.path : e.path, e.sha)
    }
    return city
  }
  return { list, open, logout() { token = ''; current = undefined; allowed.clear(); trees.clear() } }
}

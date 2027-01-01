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
  const waitUntil = Math.max(blockedUntil, Number(localStorage.getItem(blockKey)) || 0)
  if (waitUntil > Date.now()) {
    throw new Error(
      'GitHub-Limit erreicht. Versuche es nach ' + new Date(waitUntil).toLocaleTimeString() + ' erneut.',
    )
  }
  if (navigator.locks) await navigator.locks.request(budgetKey, { signal }, reserveRequest)
  else reserveRequest()
  const response = await fetch('https://api.github.com/repos/' + path, {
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
    github: { folder, root: city.github!.root, hierarchical },
    commits: [{ ...city.commits[0], files }],
  }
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

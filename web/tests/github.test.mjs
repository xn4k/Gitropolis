import assert from 'node:assert/strict'
import test from 'node:test'
import { importGitHub } from '../src/github.ts'

test('40-request rolling budget blocks further requests and permits cached imports', async () => {
  const values = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
  })
  let calls = 0
  globalThis.fetch = async url => {
    calls++
    const data = url.includes('/git/trees/')
      ? { truncated: false, tree: [{ path: 'src/main.ts', type: 'blob', size: 128 }] }
      : url.includes('/commits/')
        ? { sha: 'abc', commit: { message: 'Init', committer: { date: '2026-01-01' }, tree: { sha: 'def' } } }
        : { full_name: 'example/repo', default_branch: 'main', private: false }
    return Response.json(data)
  }
  const signal = new AbortController().signal
  for (let i = 0; i < 13; i++) await importGitHub('example/repo' + i, '', signal)
  assert.equal(calls, 39)
  await assert.rejects(importGitHub('example/one-more', '', signal), /40 GitHub-Anfragen/)
  assert.equal(calls, 40)
  const cached = await importGitHub('https://github.com/example/repo0.git', '', signal)
  assert.equal(cached.commits[0].files[0].bytes, 128)
  assert.equal(calls, 40)
})

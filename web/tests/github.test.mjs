import assert from 'node:assert/strict'
import test from 'node:test'
import { importGitHub, openGitHubDistrict } from '../src/github.ts'

test('40-request rolling budget blocks further requests and permits cached imports', async () => {
  const values = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
  })
  let calls = 0
  globalThis.fetch = async (url) => {
    calls++
    const data = url.includes('/git/trees/')
      ? { truncated: false, tree: [{ path: 'src/main.ts', type: 'blob', size: 128 }] }
      : url.includes('/commits/')
        ? { sha: 'abc', commit: { message: 'Init', committer: { date: '2026-01-01' }, tree: { sha: 'def' } } }
        : { full_name: new URL(url).pathname.replace('/repos/', ''), default_branch: 'main', private: false }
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

test('large repositories load one level at a time and reuse Git tree IDs', async () => {
  const values = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
  })
  const calls = []
  globalThis.fetch = async (url) => {
    calls.push(url)
    if (url.endsWith('/git/trees/linux-root')) {
      return Response.json({
        truncated: false,
        tree: [
          { path: 'drivers', type: 'tree', sha: 'drivers-id' },
          { path: 'README', type: 'blob', size: 150 },
        ],
      })
    }
    if (url.endsWith('/git/trees/drivers-id')) {
      return Response.json({
        truncated: false,
        tree: [
          { path: 'pci', type: 'tree', sha: 'pci-id' },
          { path: 'Makefile', type: 'blob', size: 193 },
        ],
      })
    }
    if (url.includes('/commits/')) {
      return Response.json({
        sha: 'linux-head',
        commit: { message: 'Linux', committer: { date: '2026-01-01' }, tree: { sha: 'linux-root' } },
      })
    }
    assert.ok(url.endsWith('/torvalds/linux'))
    return Response.json({
      full_name: 'torvalds/linux',
      default_branch: 'master',
      private: false,
      size: 5000000,
    })
  }
  const signal = new AbortController().signal
  const city = await importGitHub('torvalds/linux', '', signal)
  assert.equal(calls.length, 3)
  assert.equal(city.github.hierarchical, true)
  assert.equal(city.commits[0].files[0].treeSha, 'drivers-id')
  const district = await openGitHubDistrict(city, 'drivers', signal, 'drivers-id')
  assert.equal(district.github.folder, 'drivers')
  assert.equal(district.commits[0].hash, city.commits[0].hash)
  assert.equal(district.commits[0].files[1].path, 'drivers/Makefile')
  assert.equal(district.commits[0].files[1].bytes, 193)
  await openGitHubDistrict(district, '', signal)
  await openGitHubDistrict(city, 'drivers', signal, 'drivers-id')
  assert.equal(calls.length, 4)
  assert.ok(calls.every((url) => !url.includes('recursive')))
})

test('private folder stays local through district navigation', async () => {
  const { importLocal } = await import('../src/github.ts')
  const files = Array.from({length: 2501}, (_, i) => ({
    webkitRelativePath: 'secret/src/' + (i % 2) + '/' + i + '.ts', size: 23,
  }))
  files.push({webkitRelativePath: 'secret/.git/config', size: 10})
  const city = await importLocal(files, false, new AbortController().signal)
  assert.equal(city.github, undefined)
  assert.equal(city.commits[0].files.length, 1)
  const nested = city.local.open('src/1')
  assert.equal(nested.github, undefined)
  assert.equal(nested.commits[0].files.length, 1250)
  assert.equal(nested.local.open('').commits[0].files[0].path, 'src')
})

test('ZIP skips dependencies and rejects unsafe archives', async () => {
  const { importLocal } = await import('../src/github.ts')
  const { ZipWriter, BlobWriter, TextReader } = await import('@zip.js/zip.js')
  const zip = new ZipWriter(new BlobWriter(), {useWebWorkers:false,level:0})
  for (const path of ['private/node_modules/x','private/app.js']) {
    await zip.add(path,new TextReader('hello'))
  }
  const signal = new AbortController().signal
  const city = await importLocal([await zip.close()], true, signal)
  assert.equal(city.github, undefined)
  assert.equal(city.name, 'private')
  assert.deepEqual(city.commits[0].files.map(f=>[f.path,f.bytes]),[['app.js',5]])
  await assert.rejects(importLocal([new Blob(['broken'])], true, signal), /ZIP/)
  const unsafe = new ZipWriter(new BlobWriter(), {useWebWorkers:false,level:0})
  await unsafe.add('../oops',new TextReader('hello'))
  await assert.rejects(importLocal([await unsafe.close()], true, signal), /ZIP/)
})

test('private session restricts grants, isolates metadata and forgets access on logout', async () => {
  const { privateSession } = await import('../src/github.ts')
  const stored = new Map()
  Object.defineProperty(globalThis, 'localStorage', {configurable:true,value:{
    getItem:k=>stored.get(k), setItem:(k,v)=>stored.set(k,v),
  }})
  const grant = {id:1,app_slug:'city',repository_selection:'selected',permissions:{contents:'read',metadata:'read'}}
  const repo = {id:5,private:true,full_name:'owner/hidden',default_branch:'main'}
  const calls = []
  let recursiveTree = {tree:[
    {type:'tree',sha:'xyz',path:'src'},
    {type:'blob',size:45,path:'src/lib/example.js'},
    {type:'blob',size:12,path:'docs/readme.md'},
    {type:'blob',size:1,path:'vendor/lib.js'},
  ]}
  globalThis.fetch = async (url, opts) => {
    assert.equal(opts.headers.Authorization,'Bearer mock')
    assert.equal(opts.cache,'no-store')
    assert.equal(opts.redirect,'error')
    assert.equal(opts.method ?? 'GET','GET')
    const path = new URL(url).pathname + new URL(url).search.replace('?per_page=100&page=1','')
    calls.push(path)
    const data = {
      '/user/installations': {installations:[grant,{...grant,id:2,repository_selection:'all'},
        {...grant,id:3,permissions:{contents:'write'}},{...grant,id:4,app_slug:'other'}]},
      '/user/installations/1/repositories': {repositories:[repo,{...repo,id:6,private:false}]},
      '/repos/owner/hidden/git/trees/main':{tree:[{type:'tree',sha:'xyz',path:'src'}]},
      '/repos/owner/hidden/git/trees/main?recursive=1':recursiveTree,
      '/repos/owner/hidden/git/trees/xyz':{tree:[{type:'blob',size:45,path:'example.js'}]},
    }[path]
    assert.ok(data)
    return Response.json(data)
  }
  const signal = new AbortController().signal
  const session = privateSession('mock','city')
  assert.deepEqual(await session.list(signal),[{id:5,name:'owner/hidden'}])
  await assert.rejects(session.open(6,'',signal))
  const city = await session.open(5,'',signal)
  assert.equal(city.github,undefined)
  assert.ok(city.privateRepo)
  assert.deepEqual(city.commits[0].files.map(f=>f.path),['src/lib/example.js','docs/readme.md'])
  assert.equal(city.privateRepo.hierarchical,false)
  assert.equal(calls.length,3)
  recursiveTree = {tree:[{type:'tree',path:'src',sha:'xyz'}, {type:'blob',path:'README',size:9},
    ...Array.from({length:2501},(_,i)=>({type:'blob',path:'src/'+i,size:1}))]}
  const compact = await session.open(5,'',signal)
  assert.deepEqual(compact.commits[0].files.map(f=>f.path),['src','README'])
  assert.equal(compact.privateRepo.hierarchical,true)
  recursiveTree = {truncated:true,tree:[{type:'blob',path:'partial',size:12}]}
  const fallback = await session.open(5,'',signal)
  assert.equal(fallback.commits[0].files[0].path,'src')
  assert.equal((await session.open(5,'src',signal)).commits[0].files[0].path,'src/example.js')
  session.logout()
  await assert.rejects(session.open(5,'',signal))
  assert.equal(calls.length,7)
  assert.doesNotMatch(JSON.stringify([...stored]),/mock|hidden|example/)
})

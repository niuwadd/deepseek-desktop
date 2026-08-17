// Package the bundled runtime for the desktop shell:
//   desktop/runtime/node/  portable Node (official Windows zip)
//   desktop/runtime/dsh/   the pnpm-deployed dsh web closure
//
// Run from the repo root:  node desktop/scripts/package-runtime.mjs
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readdir, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// The pinned deepseek-harness git submodule; the runtime closure deploys from it.
const root = resolve(desktop, '..', 'deepseek-harness')
const runtimeDir = resolve(desktop, 'runtime')
const nodeDir = resolve(runtimeDir, 'node')
const dshDir = resolve(runtimeDir, 'dsh')

const pnpm = 'pnpm'

function run(label, command, args) {
  console.log(`[package-runtime] ${label}: ${command} ${args.join(' ')}`)
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (result.status !== 0) {
    throw new Error(`[package-runtime] ${label} failed (exit ${result.status})`)
  }
}

function currentNodeVersion() {
  const result = spawnSync('node', ['--version'], { encoding: 'utf8' })
  return result.stdout.trim()
}

function ensurePortableNode() {
  if (existsSync(resolve(nodeDir, 'node.exe'))) {
    console.log('[package-runtime] portable Node already present, skipping download')
    return
  }
  const version = process.env.DSH_NODE_VERSION || currentNodeVersion()
  const zipUrl = `https://nodejs.org/dist/${version}/node-${version}-win-x64.zip`
  const zipPath = resolve(runtimeDir, `node-${version}-win-x64.zip`)
  console.log(`[package-runtime] downloading ${zipUrl}`)

  rmSync(nodeDir, { recursive: true, force: true })
  mkdirSync(nodeDir, { recursive: true })

  const dl = spawnSync('powershell', [
    '-NoProfile', '-Command',
    `Invoke-WebRequest -Uri '${zipUrl}' -OutFile '${zipPath}'`,
  ], { cwd: root, stdio: 'inherit' })
  if (dl.status !== 0) throw new Error('[package-runtime] node download failed')

  const extract = spawnSync('tar', ['-xf', zipPath, '-C', nodeDir, '--strip-components', '1'], {
    cwd: root, stdio: 'inherit',
  })
  if (extract.status !== 0) throw new Error('[package-runtime] node extract failed')

  rmSync(zipPath, { force: true })
  if (!existsSync(resolve(nodeDir, 'node.exe'))) {
    throw new Error('[package-runtime] portable Node missing node.exe after extract')
  }
  console.log(`[package-runtime] portable Node ${version} ready at ${nodeDir}`)
}

// The runtime manifest (`dsh-desktop-runtime`) lives outside the submodule, so
// pnpm's deploy cannot select it as a workspace member. Temporarily append it to
// the submodule's `pnpm-workspace.yaml`, run the deploy, then restore the file —
// the pinned upstream stays byte-for-byte clean.
function withManifestInWorkspace(fn) {
  const workspacePath = resolve(root, 'pnpm-workspace.yaml')
  const original = readFileSync(workspacePath, 'utf8')
  const marker = '  - python/sdk-runtime\n'
  const injected = original.replace(marker, `${marker}  - ../desktop/runtime-manifest\n`)
  if (injected === original) {
    throw new Error('[package-runtime] could not inject manifest into pnpm-workspace.yaml')
  }
  writeFileSync(workspacePath, injected)
  try {
    fn()
  } finally {
    writeFileSync(workspacePath, original)
  }
}

function deployDsh() {
  if (existsSync(dshDir)) rmSync(dshDir, { recursive: true, force: true })
  // `--legacy` + hoisted gives a flat node_modules (no `.pnpm` nesting), which
  // keeps paths under the Windows/NSIS 260-char limit that the injected layout
  // would blow past.
  withManifestInWorkspace(() => {
    run('deploy dsh closure', pnpm, [
      '--filter', 'dsh-desktop-runtime',
      'deploy',
      '--legacy',
      '--prod',
      '--config.node-linker=hoisted',
      '--config.auto-install-peers=false',
      '--config.link-workspace-packages=true',
      dshDir,
    ])
  })
  copyDshEntry()
  copyNotifyPlugin()
  const bin = resolve(dshDir, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
  if (!existsSync(bin)) throw new Error(`[package-runtime] deploy produced no ${bin}`)
  console.log(`[package-runtime] dsh closure ready at ${dshDir}`)
}

// The desktop-notify plugin lives outside the workspace, so pnpm cannot deploy
// it. Copy its two files into the closure so the `dsh web --patch` composition
// can resolve it by name.
function copyNotifyPlugin() {
  const src = resolve(runtimeDir, 'desktop-notify')
  const dest = resolve(dshDir, 'node_modules', 'dsh-desktop-notify')
  mkdirSync(dest, { recursive: true })
  for (const name of ['index.js', 'package.json']) {
    copyFileSync(resolve(src, name), resolve(dest, name))
  }
}

// pnpm `--legacy` deploy skips `apps/*` packages that carry a `bin` field, and
// the CLI (`@deepseek-ai/dsh`) is exactly such a package. Copy its built files
// in by hand; its runtime dependencies resolve from the hoisted closure.
function copyDshEntry() {
  const src = resolve(root, 'apps', 'cli')
  const dest = resolve(dshDir, 'node_modules', '@deepseek-ai', 'dsh')
  mkdirSync(dest, { recursive: true })
  for (const name of ['lib', 'config']) {
    const from = resolve(src, name)
    if (existsSync(from)) cpSync(from, resolve(dest, name), { recursive: true })
  }
  copyFileSync(resolve(src, 'package.json'), resolve(dest, 'package.json'))
}

// Dev-only file suffixes removed from the bundled closure; nothing imports them
// at runtime and their deep paths trip the NSIS path-length limit.
const PRUNE_SUFFIXES = [
  '.d.ts', '.d.ts.map', '.map', '.ts', '.tsx', '.tsbuildinfo',
  '.md', '.mdx', '.i18n.yaml', '.log',
]
const PRUNE_PREFIXES = ['LICENSE', 'CHANGELOG', 'NOTICE', 'README']
const PRUNE_DIRS = ['__tests__', 'tests', 'test', 'benchmark', 'benchmarks', 'examples', 'docs']

function shouldPrune(name) {
  const lower = name.toLowerCase()
  if (PRUNE_SUFFIXES.some(s => lower.endsWith(s))) return true
  if (PRUNE_PREFIXES.some(p => lower.startsWith(p.toLowerCase()))) return true
  return false
}

async function pruneTree(dir) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (PRUNE_DIRS.includes(entry.name)) {
        await rm(full, { recursive: true, force: true })
      } else {
        await pruneTree(full)
      }
    } else if (entry.isFile() && shouldPrune(entry.name)) {
      await rm(full, { force: true })
    }
  }
}

function pruneDsh() {
  console.log('[package-runtime] pruning dev artifacts from the closure')
  return pruneTree(resolve(dshDir, 'node_modules'))
}

mkdirSync(runtimeDir, { recursive: true })
ensurePortableNode()
await deployDsh()
await pruneDsh()
console.log('[package-runtime] done')

/**
 * Whole-machine discovery of CTranslate2 Whisper model directories.
 *
 * The check is structural rather than an allowlist of model names: a directory
 * qualifies when it contains model.bin and a Whisper-shaped config.json. That
 * lets tiny/base/small/medium/large/ turbo and later variants appear without
 * tying discovery to the default large-v3-turbo download.
 */
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'

const execFileAsync = promisify(execFile)
const MAX_MODELS = 200
const MAX_CANDIDATES = 5000

function addRoot(roots, candidate) {
  if (typeof candidate !== 'string' || !candidate.trim()) return
  roots.push(path.resolve(candidate))
}

export function whisperScanRoots(workspacePath) {
  const roots = []
  addRoot(roots, os.homedir())
  addRoot(roots, workspacePath)
  if (process.platform === 'darwin') {
    addRoot(roots, path.join(os.homedir(), 'Library', 'Caches'))
    addRoot(roots, path.join(os.homedir(), 'Library', 'Application Support'))
    addRoot(roots, '/Volumes')
    addRoot(roots, '/opt')
    addRoot(roots, '/usr/local')
  } else if (process.platform === 'win32') {
    addRoot(roots, process.env.LOCALAPPDATA)
    addRoot(roots, process.env.APPDATA)
  } else {
    addRoot(roots, '/mnt')
    addRoot(roots, '/media')
    addRoot(roots, '/opt')
    addRoot(roots, '/usr/local')
  }
  return [...new Set(roots)]
}

async function spotlightModelBins() {
  if (process.platform !== 'darwin') return []
  try {
    const { stdout } = await execFileAsync('/usr/bin/mdfind', ['-name', 'model.bin'], {
      timeout: 5000,
      maxBuffer: 16 * 1024 * 1024,
    })
    return stdout.split(/\r?\n/).filter(Boolean)
  } catch {
    return []
  }
}

function skippedDirectory(name) {
  return name === 'Library'
    || name === 'node_modules'
    || name === '.git'
    || name === '.Trash'
    || name === 'Applications'
    || name === '__pycache__'
    || name === '.DS_Store'
}

function looksLikeWhisper(dir, config) {
  const text = [
    path.basename(dir),
    config?.model_type,
    config?._name_or_path,
    Array.isArray(config?.architectures) ? config.architectures.join(' ') : config?.architectures,
  ].filter(value => typeof value === 'string').join(' ')
  if (/whisper/i.test(text)) return true
  // faster-whisper's CTranslate2 config is compact and may omit model_type.
  return Array.isArray(config?.lang_ids)
    || Array.isArray(config?.alignment_heads)
    || (Array.isArray(config?.suppress_ids) && Array.isArray(config?.suppress_ids_begin))
}

function modelNameFor(dir, config) {
  if (typeof config?._name_or_path === 'string' && config._name_or_path.trim()) {
    return path.basename(config._name_or_path)
  }
  const parts = path.resolve(dir).split(path.sep)
  const repository = [...parts].reverse().find(part => part.startsWith('models--'))
  if (repository) {
    const pieces = repository.split('--')
    if (pieces.length >= 3) return pieces.slice(2).join('--')
  }
  const base = path.basename(dir)
  if (/^[a-f0-9]{16,}$/i.test(base) && path.basename(path.dirname(dir)) === 'snapshots') {
    const parentRepository = path.basename(path.dirname(path.dirname(dir))).split('--').slice(2).join('--')
    if (parentRepository) return parentRepository
  }
  return base
}

function modelId(dir) {
  return createHash('sha1').update(path.resolve(dir)).digest('hex').slice(0, 16)
}

async function discoverModelBins(roots, deadline, state) {
  const found = new Set()
  for (const root of roots) {
    const stack = [{ directory: root, depth: 0 }]
    while (stack.length > 0 && Date.now() < deadline && found.size < MAX_CANDIDATES) {
      const { directory, depth } = stack.pop()
      if (depth > 6) continue
      let entries
      try {
        entries = await fs.readdir(directory, { withFileTypes: true })
      } catch {
        state.inaccessibleDirs += 1
        continue
      }
      state.directories += 1
      for (const entry of entries) {
        if (found.size >= MAX_CANDIDATES) break
        const full = path.join(directory, entry.name)
        if (entry.isDirectory()) {
          if (!skippedDirectory(entry.name)) stack.push({ directory: full, depth: depth + 1 })
        } else if (entry.name === 'model.bin' && (entry.isFile() || entry.isSymbolicLink())) {
          found.add(full)
        }
      }
    }
    if (Date.now() >= deadline) state.timedOut = true
  }
  return found
}

/**
 * Scan accessible local roots (plus Spotlight results on macOS) for Whisper
 * models. The result is detached JSON-safe data for the plugin UI.
 */
export async function scanWhisperModels({ workspacePath, timeoutMs = 20000 } = {}) {
  const startedAt = Date.now()
  const deadline = startedAt + Math.max(1000, timeoutMs)
  const roots = whisperScanRoots(workspacePath)
  const state = { directories: 0, inaccessibleDirs: 0, timedOut: false }
  const fromWalk = await discoverModelBins(roots, deadline, state)
  const fromSpotlight = await spotlightModelBins()
  const candidates = new Set([...fromWalk, ...fromSpotlight])
  const maxCandidatesReached = candidates.size >= MAX_CANDIDATES
  const models = []
  const seen = new Set()
  const invalidCandidates = []
  const workspaceRoot = workspacePath ? path.resolve(workspacePath) : null
  let inspected = 0
  const inspectDeadline = Date.now() + 5000

  for (const modelFile of candidates) {
    if (models.length >= MAX_MODELS) break
    if (Date.now() >= inspectDeadline) {
      state.timedOut = true
      break
    }
    inspected += 1
    const dir = path.dirname(modelFile)
    let modelStat
    try {
      modelStat = await fs.stat(modelFile)
    } catch {
      continue
    }
    if (!modelStat.isFile() || modelStat.size <= 0) continue
    let config
    try {
      const configText = await fs.readFile(path.join(dir, 'config.json'), 'utf8')
      config = JSON.parse(configText)
    } catch {
      invalidCandidates.push(dir)
      continue
    }
    if (!looksLikeWhisper(dir, config)) {
      invalidCandidates.push(dir)
      continue
    }
    let real = modelFile
    try { real = await fs.realpath(modelFile) } catch { /* keep the logical path */ }
    if (seen.has(real)) continue
    seen.add(real)
    const model = {
      id: modelId(dir),
      name: modelNameFor(dir, config),
      path: path.resolve(dir),
      modelFile: path.resolve(modelFile),
      format: 'ctranslate2',
      sizeBytes: modelStat.size,
      modifiedAt: modelStat.mtimeMs,
      source: workspaceRoot && (path.resolve(dir) === workspaceRoot || path.resolve(dir).startsWith(workspaceRoot + path.sep))
        ? 'workspace'
        : 'machine',
    }
    if (workspaceRoot) {
      const relative = path.relative(workspaceRoot, dir)
      if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) model.relativeToWorkspace = relative
    }
    models.push(model)
  }

  models.sort((left, right) => left.name.localeCompare(right.name) || left.path.localeCompare(right.path))
  return {
    ok: true,
    scannedAt: Date.now(),
    durationMs: Date.now() - startedAt,
    models,
    count: models.length,
    coverage: {
      roots: roots.length,
      rootPaths: roots,
      directoriesVisited: state.directories,
      inaccessibleDirectories: state.inaccessibleDirs,
      usedSpotlight: process.platform === 'darwin',
      spotlightCandidates: fromSpotlight.length,
      candidatesInspected: inspected,
      invalidCandidates: invalidCandidates.length,
      truncated: state.timedOut || maxCandidatesReached || models.length >= MAX_MODELS,
      timedOut: state.timedOut || maxCandidatesReached,
    },
  }
}

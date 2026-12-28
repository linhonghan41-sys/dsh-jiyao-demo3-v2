import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { scanWhisperModels } from '../whisper-scan.js'

function writeModel(root, folder, config) {
  const dir = path.join(root, folder)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'model.bin'), Buffer.alloc(8, 1))
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config))
  return dir
}

test('the machine scan finds differently named Whisper model families by structure, not by a name allowlist', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jiyao-whisper-scan-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const tiny = writeModel(root, 'whisper-tiny-test', {
    model_type: 'whisper',
    lang_ids: ['zh', 'en'],
    n_mels: 80,
  })
  const structural = writeModel(root, 'custom-model-xyz', {
    lang_ids: ['zh'],
    alignment_heads: [[1, 2]],
    suppress_ids: [0],
    suppress_ids_begin: [0],
  })
  const otherVariant = writeModel(root, 'whisper-small-converted', {
    _name_or_path: 'Systran/faster-whisper-small',
    alignment_heads: [[2, 4]],
  })
  writeModel(root, 'not-a-language-model', { model_type: 'bert', hidden_size: 128 })

  const result = await scanWhisperModels({ workspacePath: root, timeoutMs: 20_000 })
  assert.equal(result.ok, true)
  assert.ok(result.coverage.rootPaths.includes(root))
  assert.ok(result.coverage.directoriesVisited > 0)

  const found = result.models
    .filter(model => model.path.startsWith(root + path.sep))
    .map(model => model.path)
    .sort()
  assert.deepEqual(found, [structural, tiny, otherVariant].sort())
  for (const model of result.models.filter(item => item.path.startsWith(root + path.sep))) {
    assert.equal(model.format, 'ctranslate2')
    assert.ok(model.sizeBytes > 0)
    assert.equal(model.modelFile, path.join(model.path, 'model.bin'))
  }
  assert.equal(result.models.some(model => model.path.includes('not-a-language-model')), false)
})

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { apply } from '../index.js'

const API = '/api/jiyao-demo3-v2'

function makeHarness(t, home, options = {}) {
  const routes = new Map()
  const cleanups = []
  const skills = []
  const calls = { create: [], rename: [], prompt: [], state: [], archive: [], unarchive: [] }
  const modelSelections = []
  const llmCalls = { providers: 0, models: 0, resolved: 0 }
  const sessionEventHandlers = []
  const sessionState = { running: true, active: true, pendingInput: [], queue: [] }
  const workspacePath = options.workspacePath || path.join(home, 'workspace')
  fs.mkdirSync(workspacePath, { recursive: true })
  const workspace = { id: 'workspace-test-1', defaultEnvironmentId: 'environment-test-1', title: '测试工作区', sessionIds: [] }
  const environments = {
    mainDirectory(id) {
      if (id !== workspace.defaultEnvironmentId) throw new Error('unknown environment: ' + id)
      return workspacePath
    },
  }

  const sessionController = {
    async create(request) {
      calls.create.push(request)
      return { sessionId: 'session-test-1' }
    },
    async rename(request) {
      calls.rename.push(request)
      return { title: request.title, seq: 1 }
    },
    async prompt(request) {
      calls.prompt.push(request)
      return { accepted: true }
    },
    async state(request) {
      calls.state.push(request)
      return sessionState
    },
  }

  const archivedSessionIds = []
  const workspaceRegistry = {
    environments,
    get archivedSessionIds() { return archivedSessionIds },
    get(id) { return id === workspace.id && !workspace.deleted ? workspace : undefined },
    list() { return workspace.deleted ? [] : [workspace] },
    async archiveSession(sessionId, options = {}) {
      calls.archive.push({ sessionId, ...options })
      if (!archivedSessionIds.includes(sessionId)) archivedSessionIds.push(sessionId)
    },
    async unarchiveSession(sessionId) {
      calls.unarchive.push(sessionId)
      const index = archivedSessionIds.indexOf(sessionId)
      if (index >= 0) archivedSessionIds.splice(index, 1)
    },
  }

  const providers = [
    { id: 'provider-a', name: 'Provider A' },
    { id: 'provider-b', name: 'Provider B' },
  ]
  const modelInfo = {
    'provider-a:alpha': { id: 'alpha', name: 'Alpha', description: 'Alpha model' },
    'provider-a:beta': { id: 'beta', name: 'Beta' },
    'provider-b:gamma': { id: 'gamma', name: 'Gamma' },
  }
  const modelsByProvider = { 'provider-a': ['alpha', 'beta'], 'provider-b': ['gamma'] }
  const reasoning = {
    'provider-a:alpha': {
      defaultEffort: 'high',
      efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }],
    },
    'provider-a:beta': {
      defaultEffort: 'on',
      efforts: [{ id: 'on', name: 'On' }, { id: 'off', name: 'Off' }],
    },
  }
  const defaultSelection = { provider: 'provider-a', model: 'alpha', reasoningEffort: 'high' }
  const llm = {
    listProviders() { llmCalls.providers += 1; return providers },
    async listModels(provider) {
      llmCalls.models += 1
      return (modelsByProvider[provider] || []).map(id => modelInfo[`${provider}:${id}`])
    },
    async resolveModelInfo(provider, model) {
      llmCalls.resolved += 1
      const info = modelInfo[`${provider}:${model}`]
      if (!info) throw new Error(`unknown model: ${provider}/${model}`)
      return {
        ...info,
        provider,
        context: { contextWindow: model === 'beta' ? 64000 : 128000 },
        defaultMaxTokens: model === 'beta' ? 8000 : 32000,
        inputModalities: ['text'],
        ...(reasoning[`${provider}:${model}`] ? { reasoning: reasoning[`${provider}:${model}`] } : {}),
      }
    },
  }

  const agents = {
    get(id) {
      return id === 'session-test-1'
        ? { id, model: { select(selection) { modelSelections.push(selection) } } }
        : undefined
    },
  }
  const agentDefaultModel = { currentSelection() { return defaultSelection } }

  const ctx = {
    logger: { warn() {} },
    effect(callback) {
      const cleanup = callback()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
      return () => {}
    },
    skills: {
      register(definition) {
        skills.push(definition)
        return () => {}
      },
    },
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
    get(name) {
      if (name === 'sessionController') return sessionController
      if (name === 'workspaceRegistry') return workspaceRegistry
      if (name === 'llm') return llm
      if (name === 'agents') return agents
      if (name === 'agentDefaultModel') return agentDefaultModel
      return undefined
    },
    on(name, handler) {
      if (name === 'session/event') sessionEventHandlers.push(handler)
      return () => {
        const index = sessionEventHandlers.indexOf(handler)
        if (index >= 0) sessionEventHandlers.splice(index, 1)
      }
    },
  }

  apply(ctx)

  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname
    const route = routes.get(pathname)
    if (!route) {
      res.statusCode = 404
      res.end('not-found')
      return
    }
    try {
      await route.handler(req, res)
    } catch (error) {
      res.statusCode = 500
      res.end(String(error))
    }
  })

  let base
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    for (const cleanup of cleanups.reverse()) {
      try { cleanup() } catch { /* teardown is best effort */ }
    }
    fs.rmSync(home, { recursive: true, force: true })
    delete process.env.DSH_HOME
  })

  return {
    calls,
    sessionState,
    skills,
    modelSelections,
    llmCalls,
    workspace,
    workspaceRegistry,
    async emitTurnEnd(sessionId, kind = 'aborted') {
      const pending = []
      for (const handler of [...sessionEventHandlers]) {
        pending.push(handler({ id: sessionId }, { type: 'turn/end', data: { reason: { kind } } }))
      }
      await Promise.all(pending)
    },
    async listen() {
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
      base = `http://127.0.0.1:${server.address().port}`
    },
    request(pathname, init = {}) {
      return fetch(base + pathname, init)
    },
    json(pathname, method, body, headers = {}) {
      return fetch(base + pathname, {
        method,
        headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    },
  }
}

async function waitForCondition(check, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return true
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  return false
}

async function spawnFakeWhisper(home, sessionId) {
  const script = path.join(home, 'whisper_transcribe.py')
  if (!fs.existsSync(script)) fs.writeFileSync(script, 'import time\ntime.sleep(60)\n')
  const child = spawn('python3', [script, '--workspace', path.join(home, 'workspace')], { stdio: 'ignore' })
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve)
    child.once('error', reject)
  })
  const stateDir = path.join(home, 'dsh-jiyao-demo3-v2', 'whisper-runs')
  fs.mkdirSync(stateDir, { recursive: true })
  const stateFile = path.join(stateDir, `run-${child.pid}.json`)
  fs.writeFileSync(stateFile, JSON.stringify({
    schema: 'jiyao-demo3.whisper-run.v1',
    pid: child.pid,
    sessionId,
    audioName: '访谈录音.m4a',
    device: 'cuda',
    computeType: 'float16',
    phase: 'transcribing',
    progress: 0.42,
    segments: 12,
    processedSeconds: 100,
    durationSeconds: 240,
    startedAt: Date.now() - 5000,
    updatedAt: Date.now(),
  }))
  return { child, stateFile }
}

test('host routes create a task, accept uploads, start one DSH Session, and report status/deliverables', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jiyao-host-route-'))
  process.env.DSH_HOME = home
  const baseDir = path.join(home, 'workspace')
  const harness = makeHarness(t, home, { workspacePath: baseDir })
  await harness.listen()

  try {
    const initial = await harness.request(`${API}/jobs`)
    assert.equal(initial.status, 200)
    const initialJson = await initial.json()
    assert.equal(initialJson.ok, true)
    assert.deepEqual(initialJson.jobs, [])
    assert.equal(initialJson.skill.name, 'jiyao-demo3-v2')
    assert.deepEqual(initialJson.workspaces, [{
      workspaceId: 'workspace-test-1',
      title: '测试工作区',
      path: baseDir,
      sessionCount: 0,
    }])

    const modelResponse = await harness.request(`${API}/models`)
    assert.equal(modelResponse.status, 200)
    const modelPayload = await modelResponse.json()
    assert.equal(modelPayload.models.length, 3)
    assert.deepEqual(modelPayload.providers.map(provider => provider.id), ['provider-a', 'provider-b'])
    assert.deepEqual(modelPayload.defaultSelection, {
      provider: 'provider-a',
      model: 'alpha',
      reasoningEffort: 'high',
    })
    const alpha = modelPayload.models.find(model => model.model === 'alpha')
    assert.equal(alpha.providerName, 'Provider A')
    assert.equal(alpha.contextWindow, 128000)
    assert.equal(alpha.defaultMaxTokens, 32000)
    assert.deepEqual(alpha.reasoning.efforts.map(effort => effort.id), ['low', 'high', 'max'])
    assert.equal(alpha.reasoning.defaultEffort, 'high')
    assert.equal(modelPayload.models.find(model => model.model === 'gamma').reasoning, null)
    const modelCallsBefore = harness.llmCalls.models
    await harness.request(`${API}/models`)
    assert.ok(harness.llmCalls.models >= modelCallsBefore + 2, 'models must be fetched live on every request')

    const registrations = harness.skills
    assert.equal(registrations.length, 1)
    assert.equal(registrations[0].name, 'jiyao-demo3-v2')
    assert.match(registrations[0].content, /V2 执行路径/)
    assert.doesNotMatch(registrations[0].content, /^---/)
    assert.equal(registrations[0].resourceBase.kind, 'directory')
    assert.ok(fs.existsSync(path.join(registrations[0].resourceBase.path, 'scripts', 'build_minutes.py')))

    const missingWorkspace = await harness.json(`${API}/jobs`, 'POST', {})
    assert.equal(missingWorkspace.status, 400)
    const missingUploads = await harness.json(`${API}/jobs`, 'POST', { workspaceId: harness.workspace.id })
    assert.equal(missingUploads.status, 400)

    const crossOrigin = await harness.json(`${API}/jobs`, 'POST', { workspaceId: harness.workspace.id }, { origin: 'https://evil.example' })
    assert.equal(crossOrigin.status, 403)

    const badJson = await harness.request(`${API}/jobs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{bad json',
    })
    assert.equal(badJson.status, 400)

    const sourceBody = '这是测试逐字稿。'
    const referenceBody = '参考文本'
    const whisperModelPath = path.join(home, 'whisper-test-model')
    fs.mkdirSync(whisperModelPath)
    fs.writeFileSync(path.join(whisperModelPath, 'model.bin'), 'fake')
    fs.writeFileSync(path.join(whisperModelPath, 'config.json'), '{"lang_ids":[1]}')
    const createdResponse = await harness.json(`${API}/jobs`, 'POST', {
      title: '测试访谈',
      workspaceId: harness.workspace.id,
      model: { provider: 'provider-a', model: 'alpha', reasoningEffort: 'high' },
      whisperModelPath,
      notes: '重点保留毛利口径。',
      options: { summary: 'none', multi: 'split', speaker: 'yes', reference: 'provided' },
      uploads: [
        { id: 's-0', kind: 'source', name: '访谈稿.txt', size: Buffer.byteLength(sourceBody) },
        { id: 'r-0', kind: 'reference', name: '参考稿.txt', size: Buffer.byteLength(referenceBody) },
      ],
    })
    assert.equal(createdResponse.status, 201)
    const created = await createdResponse.json()
    assert.equal(created.ok, true)
    assert.equal(created.job.status, 'incomplete')
    assert.equal(created.job.uploadComplete, false)
    assert.equal(created.job.workspaceId, 'workspace-test-1')
    assert.equal(created.job.workspaceTitle, '测试工作区')
    assert.equal(created.job.baseDir, baseDir)
    assert.equal(created.job.whisperModelPath, whisperModelPath)
    assert.match(path.basename(created.job.dir), /^jiyao-\d{8}-\d{6}-[0-9a-f]{6}$/)
    assert.ok(fs.existsSync(path.join(created.job.dir, 'inputs')))
    const jobId = created.job.id

    const uploadInfo = await harness.request(
      `${API}/upload?jobId=${jobId}&uploadId=s-0`,
      { method: 'POST', headers: { 'content-type': 'text/plain' }, body: sourceBody },
    )
    assert.equal(uploadInfo.status, 201)
    assert.equal((await uploadInfo.json()).ok, true)
    const sourceFile = path.join(created.job.dir, 'inputs', '访谈稿.txt')
    assert.equal(fs.readFileSync(sourceFile, 'utf8'), sourceBody)

    const afterFirstUpload = await (await harness.request(`${API}/jobs`)).json()
    assert.equal(afterFirstUpload.jobs[0].status, 'incomplete')
    const blockedStart = await harness.json(`${API}/start`, 'POST', { jobId })
    assert.equal(blockedStart.status, 400)
    assert.match((await blockedStart.json()).error, /未上传完成/)
    assert.equal(harness.calls.create.length, 0)

    const uploadReference = await harness.request(
      `${API}/upload?jobId=${jobId}&uploadId=r-0`,
      { method: 'POST', headers: { 'content-type': 'text/plain' }, body: referenceBody },
    )
    assert.equal(uploadReference.status, 201)
    const referenceFile = path.join(created.job.dir, 'inputs', '参考稿.txt')
    assert.ok(fs.existsSync(referenceFile))

    const beforeStart = await (await harness.request(`${API}/jobs`)).json()
    assert.equal(beforeStart.jobs[0].status, 'draft')
    assert.equal(beforeStart.jobs[0].uploadComplete, true)
    assert.equal(beforeStart.jobs[0].inputs.length, 2)
    assert.equal(beforeStart.jobs[0].options.reference, 'provided')

    const startResponse = await harness.json(`${API}/start`, 'POST', { jobId })
    assert.equal(startResponse.status, 200)
    const started = await startResponse.json()
    assert.equal(started.ok, true)
    assert.equal(started.sessionId, 'session-test-1')
    assert.deepEqual(harness.calls.create, [{ workspaceId: 'workspace-test-1' }])
    assert.equal(harness.calls.rename.length, 1)
    assert.equal(harness.calls.rename[0].title, '测试访谈')
    assert.deepEqual(harness.modelSelections, [{
      provider: 'provider-a',
      model: 'alpha',
      reasoningEffort: 'high',
    }])
    assert.equal(harness.calls.prompt.length, 1)
    const prompt = harness.calls.prompt[0]
    assert.equal(prompt.sessionId, 'session-test-1')
    assert.equal(prompt.mode, 'queue')
    assert.equal(prompt.content.length, 1)
    const promptText = prompt.content[0].text
    assert.ok(promptText.startsWith('/jiyao-demo3-v2\n'))
    assert.match(promptText, /【任务目录】(.+)/)
    assert.ok(promptText.includes(created.job.dir))
    assert.ok(promptText.includes(sourceFile))
    assert.ok(promptText.includes(referenceFile))
    assert.ok(promptText.includes('- 前置摘要：无前置摘要，直接进入分主题问答'))
    assert.ok(promptText.includes('- 多人答复：按发言人写（A）；若只换一次，就在交接处说明一次'))
    assert.ok(promptText.includes('- 是否区分发言人：需要，根据对话内容区分发言人1..N（不是声纹识别）'))
    assert.ok(promptText.includes('- 参考转录稿：用户已提供参考转录稿'))
    assert.ok(promptText.includes('重点保留毛利口径。'))
    assert.ok(promptText.includes('【运行配置】'))
    assert.ok(promptText.includes('- 会话模型：provider-a / alpha，思考档位：high'))
    assert.ok(promptText.includes(`- 本机 Whisper 模型：${whisperModelPath}`))
    assert.ok(promptText.includes('--model-dir'))
    assert.ok(promptText.includes('我未明确同意前不得联网下载或安装'))
    assert.ok(promptText.includes('公司名[部门名（如有）]_会议纪要_yymmdd.docx'))
    assert.ok(promptText.includes('全局 FIFO 队列'))
    assert.ok(promptText.includes('qwen_audioread.py'))
    assert.ok(promptText.includes('千问「音视频速读」'))
    assert.ok(promptText.includes('phase=queued'))
    assert.ok(promptText.includes('最终 Word 必须直接放在任务目录根目录'))
    assert.ok(!promptText.includes('最终 Word 交付为'))

    const afterStart = await (await harness.request(`${API}/jobs`)).json()
    assert.equal(afterStart.jobs[0].status, 'running')
    assert.equal(afterStart.jobs[0].sessionId, 'session-test-1')
    assert.deepEqual(afterStart.jobs[0].model, {
      provider: 'provider-a',
      model: 'alpha',
      reasoningEffort: 'high',
    })
    assert.equal(afterStart.jobs[0].archived, false)
    assert.equal(afterStart.jobs[0].workspaceMissing, false)

    harness.sessionState.running = false
    harness.sessionState.active = true
    harness.sessionState.pendingInput = ['question']
    const waiting = await (await harness.request(`${API}/jobs`)).json()
    assert.equal(waiting.jobs[0].status, 'waiting')

    harness.sessionState.pendingInput = []
    harness.sessionState.active = false
    const idle = await (await harness.request(`${API}/jobs`)).json()
    assert.equal(idle.jobs[0].status, 'idle')

    // A second start is idempotent: no extra session and no extra prompt.
    const restart = await harness.json(`${API}/start`, 'POST', { jobId })
    assert.equal(restart.status, 200)
    assert.equal((await restart.json()).sessionId, 'session-test-1')
    assert.equal(harness.calls.create.length, 1)
    assert.equal(harness.calls.prompt.length, 1)

    const uploadAfterStart = await harness.request(
      `${API}/upload?jobId=${jobId}&uploadId=s-0`,
      { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'late' },
    )
    assert.equal(uploadAfterStart.status, 409)

    fs.writeFileSync(path.join(created.job.dir, '示例科技_会议纪要_261225.docx'), 'fake-docx-for-route-test')
    fs.writeFileSync(path.join(created.job.dir, '访谈纪要.docx'), 'legacy-name-must-not-be-listed')
    fs.writeFileSync(path.join(created.job.dir, '示例科技_访谈纪要_261225.docx'), 'old-wording-must-not-be-listed')
    fs.writeFileSync(path.join(created.job.dir, '示例科技_会议纪要_26122.docx'), 'bad-date-must-not-be-listed')
    fs.writeFileSync(path.join(created.job.dir, '逐字稿.docx'), 'not-a-final-deliverable')
    fs.mkdirSync(path.join(created.job.dir, 'WORK'), { recursive: true })
    fs.writeFileSync(path.join(created.job.dir, 'WORK', 'template.docx'), 'not-a-final-deliverable')
    await harness.emitTurnEnd('session-test-1', 'completed')
    assert.equal(harness.calls.rename.length, 2)
    assert.deepEqual(harness.calls.rename.at(-1), { sessionId: 'session-test-1', title: '示例科技_会议纪要_261225' })
    const withDeliverable = await (await harness.request(`${API}/jobs`)).json()
    assert.equal(withDeliverable.jobs[0].title, '示例科技_会议纪要_261225')
    assert.equal(harness.calls.rename.length, 2)
    assert.deepEqual(withDeliverable.jobs[0].deliverables.map(item => item.name), ['示例科技_会议纪要_261225.docx'])
    const deliverable = withDeliverable.jobs[0].deliverables.find(item => item.name === '示例科技_会议纪要_261225.docx')
    assert.ok(deliverable)
    assert.ok(deliverable.size > 0)

    const download = await harness.request(
      `${API}/download?jobId=${jobId}&path=${encodeURIComponent('示例科技_会议纪要_261225.docx')}`,
    )
    assert.equal(download.status, 200)
    assert.match(download.headers.get('content-type'), /wordprocessingml/)
    assert.equal(await download.text(), 'fake-docx-for-route-test')

    const traversal = await harness.request(`${API}/download?jobId=${jobId}&path=${encodeURIComponent('../../outside.txt')}`)
    assert.equal(traversal.status, 403)

    const persisted = JSON.parse(fs.readFileSync(path.join(home, 'dsh-jiyao-demo3-v2', 'jobs.json'), 'utf8'))
    assert.equal(persisted.jobs.length, 1)
    assert.equal(persisted.jobs[0].id, jobId)
    assert.equal(persisted.jobs[0].promptAccepted, true)
    assert.equal(persisted.jobs[0].workspaceId, 'workspace-test-1')
    assert.equal(persisted.jobs[0].title, '示例科技_会议纪要_261225')

    const unknownArchive = await harness.json(`${API}/jobs/archive`, 'POST', { jobId: 'missing' })
    assert.equal(unknownArchive.status, 404)
    const archived = await harness.json(`${API}/jobs/archive`, 'POST', { jobId, stopActivity: true })
    assert.equal(archived.status, 200)
    assert.equal((await archived.json()).archived, true)
    assert.deepEqual(harness.calls.archive.at(-1), { sessionId: 'session-test-1', stopActivity: true })
    assert.equal((await (await harness.request(`${API}/jobs`)).json()).jobs[0].archived, true)

    const unarchived = await harness.json(`${API}/jobs/unarchive`, 'POST', { jobId })
    assert.equal(unarchived.status, 200)
    assert.equal(harness.calls.unarchive.at(-1), 'session-test-1')
    assert.equal((await (await harness.request(`${API}/jobs`)).json()).jobs[0].archived, false)

    // Archiving from the sidebar writes the same registry state and is reflected by /jobs.
    await harness.workspaceRegistry.archiveSession('session-test-1')
    assert.equal((await (await harness.request(`${API}/jobs`)).json()).jobs[0].archived, true)
    await harness.workspaceRegistry.unarchiveSession('session-test-1')

    harness.workspace.deleted = true
    assert.equal((await (await harness.request(`${API}/jobs`)).json()).jobs[0].workspaceMissing, true)
    harness.workspace.deleted = false

    const deleted = await harness.json(`${API}/jobs/delete`, 'POST', { jobId })
    assert.equal(deleted.status, 200)
    const deletedJson = await deleted.json()
    assert.equal(deletedJson.filesKept, true)
    assert.equal(harness.calls.archive.at(-1).sessionId, 'session-test-1')
    assert.ok(harness.workspaceRegistry.archivedSessionIds.includes('session-test-1'))
    assert.deepEqual((await (await harness.request(`${API}/jobs`)).json()).jobs, [])
    assert.ok(fs.existsSync(created.job.dir), 'delete keeps the task folder on disk')
    assert.ok(fs.existsSync(path.join(created.job.dir, '示例科技_会议纪要_261225.docx')))
    assert.equal(JSON.parse(fs.readFileSync(path.join(home, 'dsh-jiyao-demo3-v2', 'jobs.json'), 'utf8')).jobs.length, 0)
  } catch (error) {
    console.error(error)
    throw error
  }
})

test('Whisper release control stops the active transcription and releases after an aborted turn', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jiyao-host-route-'))
  process.env.DSH_HOME = home
  const previousGrace = process.env.JIYAO_WHISPER_STOP_GRACE_MS
  process.env.JIYAO_WHISPER_STOP_GRACE_MS = '300'
  const harness = makeHarness(t, home)
  await harness.listen()
  const children = []
  try {
    const createdResponse = await harness.json(`${API}/jobs`, 'POST', {
      workspaceId: harness.workspace.id,
      uploads: [{ id: 's-0', kind: 'source', name: 'a.txt', size: 1 }],
    })
    assert.equal(createdResponse.status, 201)
    const created = await createdResponse.json()
    const upload = await harness.request(`${API}/upload?jobId=${created.job.id}&uploadId=s-0`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'x',
    })
    assert.equal(upload.status, 201)
    const start = await harness.json(`${API}/start`, 'POST', { jobId: created.job.id })
    assert.equal(start.status, 200)
    const started = await start.json()
    const sessionId = started.sessionId

    const first = await spawnFakeWhisper(home, sessionId)
    children.push(first.child)
    const listed = await waitForCondition(async () => {
      const payload = await (await harness.request(`${API}/jobs`)).json()
      return payload.whisperRuns.some(run => run.pid === first.child.pid)
    })
    assert.equal(listed, true)
    const listedPayload = await (await harness.request(`${API}/jobs`)).json()
    const listedRun = listedPayload.whisperRuns.find(run => run.pid === first.child.pid)
    assert.equal(listedRun.audioName, '访谈录音.m4a')
    assert.equal(listedRun.device, 'cuda')
    assert.equal(listedRun.progress, 0.42)

    const released = await harness.json(`${API}/whisper/release`, 'POST', {
      sessionId,
      pid: first.child.pid,
    })
    assert.equal(released.status, 200)
    const releasedJson = await released.json()
    assert.equal(releasedJson.released, 1)
    assert.equal(releasedJson.total, 1)
    assert.equal(await waitForCondition(() => first.child.exitCode !== null || first.child.signalCode !== null), true)
    const afterManual = await (await harness.request(`${API}/jobs`)).json()
    assert.equal(afterManual.whisperRuns.length, 0)
    assert.equal(afterManual.jobs[0].whisperRelease.reason, 'manual')
    assert.deepEqual(afterManual.jobs[0].whisperRelease.pids, [first.child.pid])

    const second = await spawnFakeWhisper(home, sessionId)
    children.push(second.child)
    assert.equal(await waitForCondition(async () => {
      const payload = await (await harness.request(`${API}/jobs`)).json()
      return payload.whisperRuns.some(run => run.pid === second.child.pid)
    }), true)
    await harness.emitTurnEnd(sessionId, 'aborted')
    assert.equal(await waitForCondition(() => second.child.exitCode !== null || second.child.signalCode !== null), true)
    const afterAbort = await (await harness.request(`${API}/jobs`)).json()
    assert.equal(afterAbort.whisperRuns.length, 0)
    assert.equal(afterAbort.jobs[0].whisperRelease.reason, 'session-aborted')
    assert.deepEqual(afterAbort.jobs[0].whisperRelease.pids, [second.child.pid])

    const third = await spawnFakeWhisper(home, sessionId)
    children.push(third.child)
    assert.equal(await waitForCondition(async () => {
      const payload = await (await harness.request(`${API}/jobs`)).json()
      return payload.whisperRuns.some(run => run.pid === third.child.pid)
    }), true)
    await harness.emitTurnEnd(sessionId, 'completed')
    await new Promise(resolve => setTimeout(resolve, 150))
    assert.equal(third.child.exitCode, null, 'a completed turn must not release a still-running transcript')
    await harness.json(`${API}/whisper/release`, 'POST', { sessionId, pid: third.child.pid })
  } finally {
    for (const child of children) {
      try { child.kill('SIGKILL') } catch { /* already exited */ }
    }
    if (previousGrace === undefined) delete process.env.JIYAO_WHISPER_STOP_GRACE_MS
    else process.env.JIYAO_WHISPER_STOP_GRACE_MS = previousGrace
  }
})

test('incomplete uploads block start and a draft can be discarded with its files', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jiyao-host-route-'))
  process.env.DSH_HOME = home
  const harness = makeHarness(t, home)
  await harness.listen()
  try {
    const created = await (await harness.json(`${API}/jobs`, 'POST', {
      workspaceId: harness.workspace.id,
      options: { summary: 'ask', multi: 'ask', speaker: 'ask', reference: 'ask' },
      uploads: [
        { id: 's-0', kind: 'source', name: '一.txt', size: 3 },
        { id: 's-1', kind: 'source', name: '二.txt', size: 3 },
      ],
    })).json()
    await harness.request(`${API}/upload?jobId=${created.job.id}&uploadId=s-0`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '一',
    })
    const start = await harness.json(`${API}/start`, 'POST', { jobId: created.job.id })
    assert.equal(start.status, 400)
    assert.match((await start.json()).error, /未上传完成/)
    assert.equal(harness.calls.create.length, 0)
    assert.equal(harness.calls.prompt.length, 0)
    assert.ok(fs.existsSync(created.job.dir))

    const discarded = await harness.json(`${API}/jobs/discard`, 'POST', { jobId: created.job.id })
    assert.equal(discarded.status, 200)
    assert.equal(fs.existsSync(created.job.dir), false)
    const after = await (await harness.request(`${API}/jobs`)).json()
    assert.deepEqual(after.jobs, [])
  } catch (error) {
    console.error(error)
    throw error
  }
})

test('an unsupported reasoning effort is rejected before a Session is created', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jiyao-host-route-'))
  process.env.DSH_HOME = home
  const harness = makeHarness(t, home)
  await harness.listen()
  try {
    const created = await (await harness.json(`${API}/jobs`, 'POST', {
      workspaceId: harness.workspace.id,
      model: { provider: 'provider-a', model: 'alpha', reasoningEffort: 'ultra' },
      uploads: [{ id: 's-0', kind: 'source', name: 'short.txt', size: 1 }],
    })).json()
    await harness.request(`${API}/upload?jobId=${created.job.id}&uploadId=s-0`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'x',
    })
    const start = await harness.json(`${API}/start`, 'POST', { jobId: created.job.id })
    assert.equal(start.status, 400)
    assert.match((await start.json()).error, /思考档位/)
    assert.equal(harness.calls.create.length, 0)
    assert.equal(harness.calls.prompt.length, 0)
    assert.equal(harness.modelSelections.length, 0)
  } catch (error) {
    console.error(error)
    throw error
  }
})

test('the Whisper install route starts the original installer and reports a missing runtime as an error', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jiyao-host-route-'))
  process.env.DSH_HOME = home
  const previousPython = process.env.JIYAO_WHISPER_PYTHON
  process.env.JIYAO_WHISPER_PYTHON = path.join(home, 'never-installed', 'python3')
  const harness = makeHarness(t, home)
  await harness.listen()
  try {
    const response = await harness.json(`${API}/whisper/install`, 'POST', { workspaceId: harness.workspace.id })
    assert.equal(response.status, 202)
    const started = await response.json()
    assert.equal(started.installation.state, 'running')
    let installation = started.installation
    for (let attempt = 0; attempt < 30 && installation.state === 'running'; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 100))
      const status = await harness.request(`${API}/whisper/install?id=${encodeURIComponent(started.installation.id)}`)
      assert.equal(status.status, 200)
      installation = (await status.json()).installation
    }
    assert.equal(installation.state, 'error')
    assert.ok(installation.error)
  } finally {
    if (previousPython === undefined) delete process.env.JIYAO_WHISPER_PYTHON
    else process.env.JIYAO_WHISPER_PYTHON = previousPython
  }
})

test('the Whisper model route returns device-matched recommendations and rejects unknown install models', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jiyao-host-route-'))
  process.env.DSH_HOME = home
  const previousPython = process.env.JIYAO_WHISPER_PYTHON
  delete process.env.JIYAO_WHISPER_PYTHON
  const harness = makeHarness(t, home)
  await harness.listen()
  try {
    const response = await harness.request(`${API}/whisper/models`)
    assert.equal(response.status, 200)
    const payload = await response.json()
    assert.equal(payload.schema, 'jiyao-demo3.whisper-models.v1')
    assert.equal(payload.models.length, 6)
    assert.ok(payload.models.some(model => model.id === payload.recommended && model.recommended))
    assert.ok(payload.host && payload.host.chip)
    const bad = await harness.json(`${API}/whisper/install`, 'POST', {
      workspaceId: harness.workspace.id, modelId: 'not-a-model',
    })
    assert.equal(bad.status, 400)
    assert.match((await bad.json()).error, /Whisper 模型/)
  } finally {
    if (previousPython === undefined) delete process.env.JIYAO_WHISPER_PYTHON
    else process.env.JIYAO_WHISPER_PYTHON = previousPython
  }
})

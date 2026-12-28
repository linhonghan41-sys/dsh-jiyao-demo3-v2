/**
 * dsh-jiyao-demo3-v2 — Host half.
 *
 * The bundle does three things:
 *   1. Registers the packaged jiyao-demo3-v2 instructions as a runtime DSH skill.
 *   2. Stores interview-minutes jobs created from the sidebar workbench.
 *   3. Starts a normal DSH Session for a job with a prompt carrying the user's
 *      confirmed choices, and serves the small same-origin JSON API the
 *      browser half uses.
 *
 * No model calls are made here. Once a Session accepts the prompt, the normal
 * DSH agent reads the skill and executes its Word-generation workflow.
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { scanWhisperModels } from './whisper-scan.js'

export const name = 'jiyao-demo3-v2'
export const inject = ['webServer', 'skills']

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SKILL_DIR = path.join(HERE, 'skill')
const SKILL_NAME = 'jiyao-demo3-v2'
const VERSION = '1.10.1'
const execFileAsync = promisify(execFile)
const WHISPER_MODEL_IDS = new Set(['tiny', 'base', 'small', 'medium', 'large-v3-turbo', 'large-v3'])
const API_PREFIX = '/api/jiyao-demo3-v2'
const MAX_JSON_BYTES = 128 * 1024
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024
const MAX_TITLE_LENGTH = 80
const MAX_NOTES_LENGTH = 4000
const MAX_LISTED_JOBS = 60
const FINAL_MINUTES_NAME_RE = /^.+_会议纪要_\d{6}\.docx$/u

const OPTION_VALUES = {
  summary: ['ask', 'with', 'none'],
  multi: ['ask', 'split', 'merge', 'single'],
  speaker: ['ask', 'yes', 'no'],
  reference: ['ask', 'none', 'provided'],
}

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

function dataDirectory() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'dsh-jiyao-demo3-v2')
}

function jobsFile() {
  return path.join(dataDirectory(), 'jobs.json')
}

function readSkill() {
  const file = path.join(SKILL_DIR, 'SKILL.md')
  const raw = fs.readFileSync(file, 'utf8')
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  let description = ''
  if (match) {
    const line = match[1].split(/\r?\n/).find(item => item.startsWith('description:'))
    if (line) description = line.slice('description:'.length).trim()
  }
  return {
    content: match ? match[2] : raw,
    description: description || '将中文公司访谈材料整理为可复核的 Q&A Word 纪要。',
    path: file,
    resourceBase: { kind: 'directory', path: SKILL_DIR },
  }
}

function loadJobs(ctx) {
  try {
    const parsed = JSON.parse(fs.readFileSync(jobsFile(), 'utf8'))
    if (parsed && Array.isArray(parsed.jobs)) {
      return parsed.jobs.filter(job => job && typeof job.id === 'string' && typeof job.dir === 'string')
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      ctx.logger?.warn?.(`jiyao-demo3-v2: could not read job store: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return []
}

function saveJobs(jobs) {
  const file = jobsFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(temporary, JSON.stringify({ version: 1, jobs }, null, 2), { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(temporary, file)
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('content-length', Buffer.byteLength(body))
  res.end(body)
}

function sameOriginRequest(req) {
  const headers = req?.headers || {}
  const site = headers['sec-fetch-site']
  if (typeof site === 'string' && site) return site === 'same-origin' || site === 'none'
  const origin = headers.origin
  if (typeof origin !== 'string' || !origin) return true
  try {
    return new URL(origin).host === String(headers.host || '')
  } catch {
    return false
  }
}

function requireSameOrigin(req) {
  if (!sameOriginRequest(req)) throw new HttpError(403, '跨站请求已拒绝')
}

function requireJson(req) {
  const type = String(req?.headers?.['content-type'] || '')
  if (!/^application\/json\s*(;|$)/i.test(type)) throw new HttpError(415, '请求格式必须是 JSON')
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
    size += buffer.length
    if (size > MAX_JSON_BYTES) throw new HttpError(413, '请求体过大')
    chunks.push(buffer)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (!text.trim()) return {}
  try {
    const parsed = JSON.parse(text)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not an object')
    }
    return parsed
  } catch {
    throw new HttpError(400, 'JSON 请求体格式无效')
  }
}

function formatLocalDate(time) {
  const date = new Date(time)
  const two = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`
}

function formatStamp(time) {
  const date = new Date(time)
  const two = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
}

function cleanTitle(value) {
  const title = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  return (title || `访谈纪要 · ${formatLocalDate(Date.now())}`).slice(0, MAX_TITLE_LENGTH)
}

function cleanNotes(value) {
  return typeof value === 'string' ? value.trim().slice(0, MAX_NOTES_LENGTH) : ''
}

function normalizedOptions(value) {
  const input = value && typeof value === 'object' ? value : {}
  const result = {}
  for (const [key, allowed] of Object.entries(OPTION_VALUES)) {
    const candidate = typeof input[key] === 'string' ? input[key] : undefined
    result[key] = allowed.includes(candidate) ? candidate : 'ask'
  }
  return result
}

function normalizedUploads(value, options) {
  if (!Array.isArray(value) || value.length === 0) throw new HttpError(400, '缺少上传文件清单')
  if (value.length > 200) throw new HttpError(400, '单次任务最多上传 200 份文件')
  const seenIds = new Set()
  let sourceCount = 0
  let referenceCount = 0
  const uploads = value.map((entry, index) => {
    if (!entry || typeof entry !== 'object') throw new HttpError(400, '上传文件清单格式无效')
    const kind = entry.kind === 'reference' ? 'reference' : 'source'
    const requestedId = typeof entry.id === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(entry.id)
      ? entry.id
      : `u${index}`
    if (seenIds.has(requestedId)) throw new HttpError(400, '上传文件清单中存在重复编号')
    seenIds.add(requestedId)
    const name = typeof entry.name === 'string' && entry.name.trim()
      ? entry.name.trim().slice(0, 240)
      : `file-${index + 1}`
    const size = Number.isFinite(Number(entry.size)) ? Math.max(0, Math.floor(Number(entry.size))) : 0
    if (size > MAX_UPLOAD_BYTES) throw new HttpError(413, `文件 ${name} 超过 1 GiB 上限`)
    if (kind === 'source') sourceCount += 1
    else referenceCount += 1
    return { id: requestedId, kind, name, size, uploaded: false }
  })
  if (sourceCount === 0) throw new HttpError(400, '请至少添加一份访谈材料')
  if (options.reference === 'provided' && referenceCount === 0) {
    throw new HttpError(400, '已选择参考转录稿，但上传文件清单里没有参考文件')
  }
  return uploads
}

function normalizedWorkspaceId(value) {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, '请先选择工作区')
  return value.trim()
}

function workspaceDirectory(ctx, workspace) {
  if (!workspace) return ''
  try {
    const environments = ctx.get?.('workspaceRegistry')?.environments
    if (environments && typeof environments.mainDirectory === 'function' && workspace.defaultEnvironmentId) {
      const directory = environments.mainDirectory(workspace.defaultEnvironmentId)
      if (typeof directory === 'string' && directory) return directory
    }
  } catch { /* fall through for legacy-shaped callers */ }
  return typeof workspace.path === 'string' ? workspace.path : ''
}

function requireWorkspace(ctx, workspaceId) {
  const id = normalizedWorkspaceId(workspaceId)
  const registry = ctx.get?.('workspaceRegistry')
  if (!registry || typeof registry.get !== 'function') {
    throw new HttpError(503, '当前配置未提供工作区服务')
  }
  const workspace = registry.get(id)
  if (!workspace) throw new HttpError(404, '所选工作区不存在或已被删除')
  return workspace
}

function publicWorkspaces(ctx) {
  const registry = ctx.get?.('workspaceRegistry')
  if (!registry || typeof registry.list !== 'function') return []
  try {
    return registry.list().map(workspace => {
      const directory = workspaceDirectory(ctx, workspace)
      return {
        workspaceId: workspace.id,
        title: workspace.title || (directory && path.basename(directory)) || directory,
        path: directory,
        sessionCount: Array.isArray(workspace.sessionIds) ? workspace.sessionIds.length : 0,
      }
    })
  } catch {
    return []
  }
}

function normalizedModelChoice(value) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, '模型参数格式无效')
  const provider = typeof value.provider === 'string' ? value.provider.trim() : ''
  const model = typeof value.model === 'string' ? value.model.trim() : ''
  if (!provider || !model) throw new HttpError(400, '请选择可用模型')
  const reasoningEffort = typeof value.reasoningEffort === 'string' && value.reasoningEffort.trim()
    ? value.reasoningEffort.trim()
    : undefined
  return { provider, model, ...(reasoningEffort === undefined ? {} : { reasoningEffort }) }
}

function normalizedWhisperModelPath(value) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string' || !path.isAbsolute(value)) throw new HttpError(400, 'Whisper 模型路径必须是绝对路径')
  const resolved = path.resolve(value)
  let stat
  try { stat = fs.statSync(resolved) } catch { throw new HttpError(400, '所选 Whisper 模型目录不存在') }
  if (!stat.isDirectory() || !fs.existsSync(path.join(resolved, 'model.bin')) || !fs.existsSync(path.join(resolved, 'config.json'))) {
    throw new HttpError(400, '所选目录不是可用的 Whisper CTranslate2 模型')
  }
  return resolved
}

function sanitizeFilename(value) {
  const normalized = String(value || 'upload.bin').replaceAll('\\', '/')
  let base = path.posix.basename(normalized)
  // Remove control characters and Windows-reserved filename punctuation.
  base = base.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_').trim()
  if (!base || base === '.' || base === '..') base = 'upload.bin'
  if (base.length > 160) {
    const extension = path.extname(base).slice(0, 24)
    base = `${base.slice(0, 160 - extension.length)}${extension}`
  }
  return base
}

function allocateInputPath(jobDir, name) {
  const inputsDir = path.join(jobDir, 'inputs')
  fs.mkdirSync(inputsDir, { recursive: true })
  const safe = sanitizeFilename(name)
  const extension = path.extname(safe)
  const stem = safe.slice(0, safe.length - extension.length)
  let candidate = path.join(inputsDir, safe)
  let index = 2
  while (fs.existsSync(candidate)) {
    candidate = path.join(inputsDir, `${stem}-${index}${extension}`)
    index += 1
  }
  return candidate
}

function publicJobs(jobs, liveById, ctx) {
  const registry = ctx && typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : undefined
  let archivedSessionIds = new Set()
  try {
    if (registry && Array.isArray(registry.archivedSessionIds)) archivedSessionIds = new Set(registry.archivedSessionIds)
  } catch { /* registry state is optional for display */ }
  const canCheckWorkspace = Boolean(registry && typeof registry.get === 'function')
  const sorted = [...jobs].sort((left, right) => (right.createdAt || 0) - (left.createdAt || 0)).slice(0, MAX_LISTED_JOBS)
  return sorted.map(job => {
    const live = liveById.get(job.id)
    let status = uploadsComplete(job) ? 'draft' : 'incomplete'
    if (job.sessionId) {
      status = 'unknown'
      if (live) {
        if (live.pendingInput?.length) status = 'waiting'
        else if (live.running || live.active || (live.queue?.length ?? 0) > 0) status = 'running'
        else status = 'idle'
      }
    }
    if (job.promptError) status = 'error'
    let workspaceMissing = false
    if (job.workspaceId && canCheckWorkspace) {
      try { workspaceMissing = !registry.get(job.workspaceId) } catch { workspaceMissing = false }
    }
    return {
      id: job.id,
      title: job.title,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      dir: job.dir,
      baseDir: job.baseDir,
      workspaceId: job.workspaceId || null,
      workspaceTitle: job.workspaceTitle || null,
      options: job.options,
      notes: job.notes,
      model: job.model || null,
      whisperModelPath: job.whisperModelPath || null,
      inputs: job.inputs.map(input => ({
        name: input.name,
        kind: input.kind,
        size: input.size,
      })),
      sessionId: job.sessionId || null,
      status,
      archived: Boolean(job.sessionId && archivedSessionIds.has(job.sessionId)),
      workspaceMissing,
      whisperRelease: job.whisperRelease || null,
      uploadComplete: uploadsComplete(job),
      promptError: job.promptError || null,
      deliverables: listDeliverables(job.dir),
    }
  })
}

function uploadsComplete(job) {
  return !Array.isArray(job.expectedUploads) || job.expectedUploads.every(slot => slot.uploaded === true)
}

function listDeliverables(root) {
  try {
    return fs.readdirSync(root, { withFileTypes: true })
      .filter(entry => entry.isFile() && FINAL_MINUTES_NAME_RE.test(entry.name))
      .map(entry => {
        const stat = fs.statSync(path.join(root, entry.name))
        return { name: entry.name, size: stat.size, updatedAt: stat.mtimeMs }
      })
      .sort((left, right) => (right.updatedAt - left.updatedAt) || left.name.localeCompare(right.name))
  } catch {
    return []
  }
}

function autoTitleFromDeliverables(job) {
  const deliverable = listDeliverables(job.dir)[0]
  if (!deliverable) return ''
  return deliverable.name.replace(/\.docx$/i, '').slice(0, MAX_TITLE_LENGTH)
}

async function syncAutoMinutesTitles(ctx, jobs) {
  const controller = ctx.get?.('sessionController')
  if (!controller || typeof controller.rename !== 'function') return
  let changed = false
  for (const job of jobs) {
    if (!job.sessionId) continue
    const title = autoTitleFromDeliverables(job)
    if (!title || job.title === title) continue
    try {
      await controller.rename({ sessionId: job.sessionId, title })
      job.title = title
      job.updatedAt = Date.now()
      changed = true
    } catch (error) {
      ctx.logger?.warn?.(`jiyao-demo3-v2: auto-title rename skipped: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (changed) {
    try { saveJobs(jobs) } catch (error) {
      ctx.logger?.warn?.(`jiyao-demo3-v2: could not save auto-title: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

function sourceInputs(job) {
  return job.inputs.filter(input => input.kind === 'source')
}

function referenceInputs(job) {
  return job.inputs.filter(input => input.kind === 'reference')
}

function buildPrompt(job) {
  const summary = {
    with: '有前置摘要，再进入分主题问答',
    none: '无前置摘要，直接进入分主题问答',
    ask: '尚未确认。请按技能用 ask_user_question 询问用户',
  }[job.options.summary]
  const multi = {
    split: '按发言人写（A）；若只换一次，就在交接处说明一次',
    merge: '同一方合成一个回答者（B）',
    single: '只有一位实质回答者，用普通 Q/A',
    ask: '尚未确认。请先根据材料判断：若有多位实质回答者，用 ask_user_question 让用户在 A/B 中选择；若只有一位，直接普通 Q/A',
  }[job.options.multi]
  const speaker = {
    yes: '需要，根据对话内容区分发言人1..N（不是声纹识别）',
    no: '不需要，所有段落记作发言人1',
    ask: '尚未确认，请按技能用 ask_user_question 询问是否需要区分发言人',
  }[job.options.speaker]
  const reference = {
    provided: `用户已提供参考转录稿，见下方「参考转录稿」路径；请按技能做 crosscheck，并把依据与处置写入 WORK/verification.json；同时仍按技能自动生成千问「音视频速读」第二参考稿。`,
    none: '用户已明确没有参考稿，不要就此再次询问；千问「音视频速读」仍按技能自动作为第二转录参考',
    ask: '尚未确认。先按技能自动用千问「音视频速读」生成第二转录并 crosscheck；只有千问失败时才用 ask_user_question 询问是否有其他模型的转录稿可做 crosscheck',
  }[job.options.reference]
  const sourceLines = sourceInputs(job).map(input => `- ${input.path}`).join('\n')
  const referenceLines = referenceInputs(job).map(input => `- ${input.path}`).join('\n') || '（未提供）'
  const notes = job.notes ? `\n【用户补充要求】\n${job.notes}\n` : ''
  const runtimeLines = []
  if (job.model) {
    runtimeLines.push(`- 会话模型：${job.model.provider} / ${job.model.model}${job.model.reasoningEffort ? `，思考档位：${job.model.reasoningEffort}` : '，思考档位：模型默认'}`)
  }
  if (job.whisperModelPath) {
    runtimeLines.push(`- 本机 Whisper 模型：${job.whisperModelPath}`)
    runtimeLines.push('  （这是整机扫描得到的可用 CTranslate2/faster-whisper 模型；若输入为音频或视频，调用 whisper_transcribe.py 时把 --model-dir 指向这个目录。它是已存在的可用模型，不要仅因它不在当前工作区就再次要求安装模型。）')
  }
  const runtimeBlock = runtimeLines.length > 0 ? ['【运行配置】', ...runtimeLines, ''] : []
  return [
    `/${SKILL_NAME}`,
    '',
    '请完整执行上述公司访谈纪要技能的流程，处理我通过「公司访谈纪要」工作台创建的这次任务。',
    '',
    `【任务名称】${job.title}`,
    `【任务目录】${job.dir}`,
    `【中间文件和最终交付都写到任务目录】推荐 WORK 为 ${path.join(job.dir, 'WORK')}。最终 Word 必须直接放在任务目录根目录，文件名按「公司名[部门名（如有）]_会议纪要_yymmdd.docx」：公司名与部门名直接连写，没有部门就只写公司名，yymmdd 是会议日期的6位数字。不要用「访谈纪要.docx」或其它文件名；公司名、部门名或日期无法确认时，与其它待确认事项同轮用 ask_user_question 询问。`,
    '',
    '【输入材料】',
    sourceLines,
    '',
    '【参考转录稿】',
    referenceLines,
    '',
    '【已确认选项】',
    `- 前置摘要：${summary}`,
    `- 多人答复：${multi}`,
    `- 是否区分发言人：${speaker}`,
    `- 参考转录稿：${reference}`,
    notes,
    ...runtimeBlock,
    '【执行约定】',
    '- 先按技能要求加载技能正文及必要的 references，按技能流程完成全部阶段。',
    '- 上面已明确的选项直接沿用，不再重复询问；仍未确认的适用事项请合并到同一轮 ask_user_question 询问。',
    '- 输入若是音频或视频：先用技能的 whisper_env.py probe 只读检查运行库；若上面已有本机 Whisper 模型路径，优先使用它并传 --model-dir，不要重复要求安装模型。本地没有可用模型或运行库时，必须先问我是否在工作区部署，我未明确同意前不得联网下载或安装。',
    '- 运行 whisper_transcribe.py 时让命令保持前台，不要用 nohup / setsid 等方式脱离；脚本会写入当前 PID 与进度。多任务同时转录时脚本会进入全局 FIFO 队列（状态 phase=queued，含 queuePosition/queueLength），一次只允许一个进程加载模型；不要因排队而重复启动，也不要绕过队列。用户停止或取消本会话后，插件会自动向本会话的 Whisper 进程发送 SIGTERM（必要时 SIGKILL）并释放模型；用户也可在「Whisper 转录队列」面板手动中断释放。被中断后继续任务时，必须重新跑完整转录，不要把不完整或上一轮的 whisper_local.json 当作本轮结果。',
    '- 输入若是音频或视频：千问「音视频速读」与本地 Whisper 必须并行开始。先用 scripts/qwen_audioread.py submit 上传同一份原始音频的副本并确认提交成功；submit 确认后立即返回，不用等转写完成，随后马上运行 whisper_transcribe.py。Whisper 完成后运行 qwen_audioread.py collect --outdir <工作区>/qwen-audioread 等待并下载，读取 qwen-audioread/qwen_local.json 作为第二参考稿，再运行 crosscheck_transcript.py。不要先等 Whisper 完成才提交千问，也不要等千问完成才启动 Whisper；run 只是同步兼容入口，不用于并行流程。首次使用需运行 qwen_audioread.py login，由用户在弹出的浏览器中扫码。若登录失效、免费额度不足或页面失败，读 qwen_audioread.json 记为「千问参考稿未取得」，继续 Whisper 主流程并照旧询问用户是否有其他参考稿；Qwen 成功后不要再问参考稿。',
    '- 不要仅在聊天中给出纪要草稿：按技能完成证据整理、初检、独立语义复核，再从技能模板生成可编辑的 Word，并做渲染检查。',
    '- 任务结束时用中文简要报告产物路径、使用的主要输入、已确认的选项，以及仍未验证的限制。',
  ].join('\n')
}

function liveStateFromState(state) {
  if (!state || typeof state !== 'object') return undefined
  return {
    running: Boolean(state.running),
    active: Boolean(state.active),
    pendingInput: Array.isArray(state.pendingInput) ? state.pendingInput : [],
    queue: Array.isArray(state.queue) ? state.queue : [],
  }
}

async function fetchLiveStates(ctx, jobs) {
  const controller = ctx.get?.('sessionController')
  const liveById = new Map()
  if (!controller || typeof controller.state !== 'function') return liveById
  await Promise.all(jobs.map(async job => {
    if (!job.sessionId) return
    try {
      const state = await controller.state({ sessionId: job.sessionId }, AbortSignal.timeout(1500))
      const live = liveStateFromState(state)
      if (live) liveById.set(job.id, live)
    } catch {
      // A removed Session or an unavailable optional service leaves the stored
      // marker in place and simply makes the status unknown.
    }
  }))
  return liveById
}

function ensureJobDir(baseDir, id, now) {
  try {
    fs.mkdirSync(baseDir, { recursive: true })
  } catch (error) {
    throw new HttpError(400, `无法创建或使用保存目录：${error instanceof Error ? error.message : String(error)}`)
  }
  let jobDir = path.join(baseDir, `jiyao-${formatStamp(now)}-${id.slice(0, 6)}`)
  let suffix = 2
  while (fs.existsSync(jobDir)) {
    jobDir = path.join(baseDir, `jiyao-${formatStamp(now)}-${id.slice(0, 6)}-${suffix}`)
    suffix += 1
  }
  try {
    fs.mkdirSync(path.join(jobDir, 'inputs'), { recursive: true })
  } catch (error) {
    throw new HttpError(400, `无法创建任务目录：${error instanceof Error ? error.message : String(error)}`)
  }
  return jobDir
}

async function validateModelChoice(ctx, choice) {
  const llm = ctx.get?.('llm')
  if (!llm || typeof llm.resolveModelInfo !== 'function') {
    throw new HttpError(503, '当前配置未提供模型服务，无法应用所选模型')
  }
  let info
  try {
    info = await llm.resolveModelInfo(choice.provider, choice.model, AbortSignal.timeout(15_000))
  } catch (error) {
    throw new HttpError(400, `所选模型不可用：${error instanceof Error ? error.message : String(error)}`)
  }
  if (choice.reasoningEffort !== undefined) {
    const efforts = Array.isArray(info?.reasoning?.efforts) ? info.reasoning.efforts : []
    if (!efforts.some(effort => effort.id === choice.reasoningEffort)) {
      throw new HttpError(400, '所选模型不支持该思考档位')
    }
  }
  return info
}

async function applyModelToSession(ctx, job) {
  if (!job.model) return
  let agent = ctx.get?.('agents')?.get?.(job.sessionId)
  if (!agent) {
    const controller = ctx.get?.('sessionController')
    if (controller && typeof controller.resolveAgent === 'function') {
      const resolved = await controller.resolveAgent(job.sessionId)
      if (resolved?.agent) agent = resolved.agent
      else if (resolved?.error) throw new HttpError(409, `无法恢复会话以设置模型：${resolved.error.message || resolved.error.code || '未知错误'}`)
    }
  }
  if (agent && typeof agent.model?.select === 'function') {
    agent.model.select(job.model)
    return
  }
  const controller = ctx.get?.('sessionController')
  if (controller && typeof controller.selectModel === 'function') {
    await controller.selectModel({ sessionId: job.sessionId, ...job.model })
    return
  }
  throw new HttpError(503, '无法将所选模型应用到所选会话')
}

async function startJob(ctx, jobs, job) {
  if (job.sessionId && job.promptAccepted) return job
  const controller = ctx.get?.('sessionController')
  if (!controller) throw new HttpError(503, '当前配置未提供会话服务，无法启动 DSH 会话')
  if (Array.isArray(job.expectedUploads)) {
    const pending = job.expectedUploads.filter(slot => !slot.uploaded)
    if (pending.length > 0) {
      throw new HttpError(400, `还有 ${pending.length} 份材料未上传完成，不能启动任务`)
    }
  }
  if (!job.inputs.some(input => input.kind === 'source')) throw new HttpError(400, '请先添加至少一份访谈材料')
  if (job.options.reference === 'provided' && !job.inputs.some(input => input.kind === 'reference')) {
    throw new HttpError(400, '已选择参考转录稿，但还没有上传参考文件')
  }
  if (job.model) await validateModelChoice(ctx, job.model)
  if (!job.promptRequestId) job.promptRequestId = randomUUID()
  try {
    if (!job.sessionId) {
      const workspace = requireWorkspace(ctx, job.workspaceId)
      const created = await controller.create({ workspaceId: workspace.id })
      job.sessionId = created.sessionId
      job.updatedAt = Date.now()
      saveJobs(jobs)
      try {
        await controller.rename({ sessionId: job.sessionId, title: job.title })
      } catch (error) {
        ctx.logger?.warn?.(`jiyao-demo3-v2: session rename skipped: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    if (!job.promptAccepted) {
      if (job.model) await applyModelToSession(ctx, job)
      await controller.prompt({
        requestId: job.promptRequestId,
        sessionId: job.sessionId,
        mode: 'queue',
        content: [{ type: 'text', text: buildPrompt(job) }],
      }, AbortSignal.timeout(30_000))
      job.promptAccepted = true
      job.promptAcceptedAt = Date.now()
      job.promptError = null
      job.updatedAt = Date.now()
      saveJobs(jobs)
    }
    return job
  } catch (error) {
    job.promptError = error instanceof Error ? error.message : String(error)
    job.updatedAt = Date.now()
    try { saveJobs(jobs) } catch { /* keep the original failure as the response */ }
    throw error
  }
}

async function handleCreateJob(ctx, jobs, req, res) {
  if (req.method !== 'POST') throw new HttpError(405, '方法不允许')
  requireSameOrigin(req)
  requireJson(req)
  const body = await readJsonBody(req)
  const workspace = requireWorkspace(ctx, body.workspaceId)
  const workspaceDirectoryPath = workspaceDirectory(ctx, workspace)
  if (!workspaceDirectoryPath) throw new HttpError(400, '所选工作区没有可用目录')
  const baseDir = path.resolve(workspaceDirectoryPath)
  try {
    if (!fs.statSync(baseDir).isDirectory()) throw new Error('not a directory')
  } catch {
    throw new HttpError(400, '所选工作区目录不存在')
  }
  const options = normalizedOptions(body.options)
  const uploads = normalizedUploads(body.uploads, options)
  const model = normalizedModelChoice(body.model)
  const whisperModelPath = normalizedWhisperModelPath(body.whisperModelPath)
  const id = randomUUID()
  const now = Date.now()
  const jobDir = ensureJobDir(baseDir, id, now)
  const job = {
    id,
    title: cleanTitle(body.title),
    createdAt: now,
    updatedAt: now,
    baseDir,
    workspaceId: workspace.id,
    workspaceTitle: workspace.title || path.basename(baseDir),
    dir: jobDir,
    options,
    notes: cleanNotes(body.notes),
    model,
    whisperModelPath,
    inputs: [],
    expectedUploads: uploads,
    sessionId: null,
    sessionTitle: null,
    promptRequestId: null,
    promptAccepted: false,
    promptError: null,
  }
  jobs.push(job)
  try {
    saveJobs(jobs)
  } catch (error) {
    jobs.pop()
    try { fs.rmSync(jobDir, { recursive: true, force: true }) } catch { /* best-effort cleanup */ }
    throw error
  }
  sendJson(res, 201, { ok: true, job: publicJobs([job], new Map(), ctx)[0] })
}

function uploadLimitError() {
  return new HttpError(413, '文件超过 1 GiB 上限')
}

async function streamUpload(req, destination) {
  const declared = Number(req.headers?.['content-length'])
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) throw uploadLimitError()
  let size = 0
  const limiter = new Transform({
    transform(chunk, _encoding, callback) {
      size += chunk.length
      if (size > MAX_UPLOAD_BYTES) callback(uploadLimitError())
      else callback(null, chunk)
    },
  })
  await pipeline(req, limiter, fs.createWriteStream(destination, { flags: 'wx' }))
  if (size === 0) throw new HttpError(400, '不能上传空文件')
  return size
}

async function handleUpload(ctx, jobs, req, res, url) {
  if (req.method !== 'POST') throw new HttpError(405, '方法不允许')
  requireSameOrigin(req)
  const jobId = url.searchParams.get('jobId') || ''
  const uploadId = url.searchParams.get('uploadId') || ''
  const job = jobs.find(item => item.id === jobId)
  if (!job) throw new HttpError(404, '任务不存在')
  if (job.sessionId) throw new HttpError(409, '任务已经开始，不能再添加材料')
  const slot = Array.isArray(job.expectedUploads)
    ? job.expectedUploads.find(item => item.id === uploadId)
    : undefined
  if (!slot) throw new HttpError(404, '上传项不存在或不属于此任务')
  if (slot.uploaded) throw new HttpError(409, '这个文件已经上传完成')
  const destination = allocateInputPath(job.dir, slot.name)
  const temporary = `${destination}.part-${randomUUID()}`
  try {
    const size = await streamUpload(req, temporary)
    fs.renameSync(temporary, destination)
    const input = {
      name: sanitizeFilename(slot.name),
      originalName: slot.name,
      kind: slot.kind,
      path: destination,
      size,
      uploadedAt: Date.now(),
    }
    job.inputs.push(input)
    slot.uploaded = true
    slot.uploadedAt = input.uploadedAt
    slot.inputName = input.name
    if (slot.kind === 'reference') job.options.reference = 'provided'
    job.updatedAt = Date.now()
    saveJobs(jobs)
    sendJson(res, 201, { ok: true, input: { name: input.name, kind: slot.kind, size } })
  } catch (error) {
    try { fs.unlinkSync(temporary) } catch { /* already absent */ }
    throw error
  }
}

async function handleDiscardJob(ctx, jobs, req, res) {
  if (req.method !== 'POST') throw new HttpError(405, '方法不允许')
  requireSameOrigin(req)
  requireJson(req)
  const body = await readJsonBody(req)
  const index = jobs.findIndex(item => item.id === body.jobId)
  if (index < 0) throw new HttpError(404, '任务不存在')
  const job = jobs[index]
  if (job.sessionId) throw new HttpError(409, '会话已经创建，不能丢弃任务；请打开会话')
  jobs.splice(index, 1)
  try {
    saveJobs(jobs)
  } catch (error) {
    jobs.splice(index, 0, job)
    throw error
  }
  try {
    fs.rmSync(job.dir, { recursive: true, force: true })
  } catch (error) {
    ctx.logger?.warn?.(`jiyao-demo3-v2: could not remove discarded task folder: ${error instanceof Error ? error.message : String(error)}`)
  }
  sendJson(res, 200, { ok: true })
}

function requireArchiveRegistry(ctx) {
  const registry = ctx.get?.('workspaceRegistry')
  if (!registry
    || typeof registry.archiveSession !== 'function'
    || typeof registry.unarchiveSession !== 'function') {
    throw new HttpError(503, '当前配置未提供工作区归档服务')
  }
  return registry
}

function archiveErrorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

async function handleArchiveJob(ctx, jobs, req, res) {
  if (req.method !== 'POST') throw new HttpError(405, '方法不允许')
  requireSameOrigin(req)
  requireJson(req)
  const body = await readJsonBody(req)
  const job = jobs.find(item => item.id === body.jobId)
  if (!job) throw new HttpError(404, '任务不存在')
  if (!job.sessionId) throw new HttpError(409, '这个任务还没有可归档的会话')
  const registry = requireArchiveRegistry(ctx)
  try {
    await registry.archiveSession(job.sessionId, { stopActivity: body.stopActivity === true })
  } catch (error) {
    throw new HttpError(409, `归档失败：${archiveErrorMessage(error)}`)
  }
  sendJson(res, 200, { ok: true, archived: true })
}

async function handleUnarchiveJob(ctx, jobs, req, res) {
  if (req.method !== 'POST') throw new HttpError(405, '方法不允许')
  requireSameOrigin(req)
  requireJson(req)
  const body = await readJsonBody(req)
  const job = jobs.find(item => item.id === body.jobId)
  if (!job) throw new HttpError(404, '任务不存在')
  if (!job.sessionId) throw new HttpError(409, '这个任务还没有可取消归档的会话')
  const registry = requireArchiveRegistry(ctx)
  try {
    await registry.unarchiveSession(job.sessionId)
  } catch (error) {
    throw new HttpError(409, `取消归档失败：${archiveErrorMessage(error)}`)
  }
  sendJson(res, 200, { ok: true, archived: false })
}

async function handleDeleteJobRecord(ctx, jobs, req, res) {
  if (req.method !== 'POST') throw new HttpError(405, '方法不允许')
  requireSameOrigin(req)
  requireJson(req)
  const body = await readJsonBody(req)
  const index = jobs.findIndex(item => item.id === body.jobId)
  if (index < 0) throw new HttpError(404, '任务不存在')
  const job = jobs[index]
  let archiveWarning = null
  if (job.sessionId) {
    const registry = ctx.get?.('workspaceRegistry')
    if (registry && typeof registry.archiveSession === 'function') {
      try {
        await registry.archiveSession(job.sessionId, { stopActivity: true })
      } catch (error) {
        archiveWarning = archiveErrorMessage(error)
      }
    } else {
      archiveWarning = '当前配置未提供工作区归档服务'
    }
  }
  jobs.splice(index, 1)
  try {
    saveJobs(jobs)
  } catch (error) {
    jobs.splice(index, 0, job)
    throw error
  }
  // The task record is removed, but the task folder and files stay recoverable on disk.
  sendJson(res, 200, { ok: true, filesKept: true, archiveWarning })
}

async function withTimeout(promise, ms, message) {
  let timer
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function publicDefaultSelection(selection) {
  if (!selection || typeof selection !== 'object') return null
  if (typeof selection.provider !== 'string' || typeof selection.model !== 'string') return null
  return {
    provider: selection.provider,
    model: selection.model,
    ...(typeof selection.reasoningEffort === 'string'
      ? { reasoningEffort: selection.reasoningEffort }
      : {}),
  }
}

function publicModelEntry(provider, info, resolved) {
  const reasoning = resolved?.reasoning
  const efforts = Array.isArray(reasoning?.efforts)
    ? reasoning.efforts.map(effort => ({
      id: String(effort.id),
      name: typeof effort.name === 'string' && effort.name ? effort.name : String(effort.id),
      ...(typeof effort.description === 'string' && effort.description ? { description: effort.description } : {}),
    }))
    : []
  return {
    provider: String(provider.id),
    providerName: typeof provider.name === 'string' && provider.name ? provider.name : String(provider.id),
    model: String(info.id),
    name: typeof info.name === 'string' && info.name ? info.name : String(info.id),
    ...(typeof info.description === 'string' && info.description ? { description: info.description } : {}),
    ...(Array.isArray(info.inputModalities) ? { inputModalities: info.inputModalities.map(String) } : {}),
    ...(Number.isFinite(resolved?.context?.contextWindow) ? { contextWindow: resolved.context.contextWindow } : {}),
    ...(Number.isFinite(resolved?.defaultMaxTokens) ? { defaultMaxTokens: resolved.defaultMaxTokens } : {}),
    reasoning: reasoning ? {
      ...(typeof reasoning.defaultEffort === 'string' ? { defaultEffort: reasoning.defaultEffort } : {}),
      efforts,
    } : null,
    resolved: Boolean(resolved),
  }
}

async function listModelCatalog(ctx) {
  const llm = ctx.get?.('llm')
  if (!llm || typeof llm.listProviders !== 'function' || typeof llm.listModels !== 'function') {
    throw new HttpError(503, '当前配置未提供模型列表服务')
  }
  const providerList = await withTimeout(Promise.resolve(llm.listProviders()), 10_000, '读取模型提供方超时')
  const providers = Array.isArray(providerList) ? providerList : []
  const failures = []
  const bundles = await Promise.all(providers.map(async (provider) => {
    const providerId = String(provider.id)
    const providerName = typeof provider.name === 'string' && provider.name ? provider.name : providerId
    let infos
    try {
      infos = await withTimeout(Promise.resolve(llm.listModels(providerId)), 15_000, '读取模型目录超时')
    } catch (error) {
      failures.push({
        provider: providerId,
        providerName,
        message: error instanceof Error ? error.message : String(error),
      })
      return []
    }
    const rows = Array.isArray(infos) ? infos : []
    const resolvedRows = await Promise.all(rows.map(async (info) => {
      try {
        const resolved = await withTimeout(
          Promise.resolve(llm.resolveModelInfo(providerId, String(info.id), AbortSignal.timeout(15_000))),
          16_000,
          '读取模型详情超时',
        )
        return publicModelEntry({ id: providerId, name: providerName }, info, resolved)
      } catch (error) {
        failures.push({
          provider: providerId,
          providerName,
          model: String(info.id),
          message: error instanceof Error ? error.message : String(error),
        })
        return publicModelEntry({ id: providerId, name: providerName }, info, null)
      }
    }))
    return resolvedRows
  }))

  let defaultSelection = null
  try {
    defaultSelection = publicDefaultSelection(ctx.get?.('agentDefaultModel')?.currentSelection?.())
  } catch {
    // A profile without a default-model service simply has no preselected row.
  }
  return {
    ok: true,
    fetchedAt: Date.now(),
    providers: providers.map(provider => ({
      id: String(provider.id),
      name: typeof provider.name === 'string' && provider.name ? provider.name : String(provider.id),
    })),
    models: bundles.flat(),
    defaultSelection,
    failures,
  }
}

async function handleModels(ctx, req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, '方法不允许')
  const payload = await listModelCatalog(ctx)
  if (req.method === 'HEAD') {
    res.statusCode = 200
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.end()
    return
  }
  sendJson(res, 200, payload)
}

async function handleWhisperScan(ctx, req, res, url) {
  if (req.method !== 'GET') throw new HttpError(405, '方法不允许')
  const workspaceId = url.searchParams.get('workspaceId') || ''
  let workspacePath
  if (workspaceId) {
    try {
      workspacePath = workspaceDirectory(ctx, requireWorkspace(ctx, workspaceId))
    } catch {
      // A deleted workspace should not prevent the machine-wide scan.
      workspacePath = undefined
    }
  }
  const result = await scanWhisperModels({ workspacePath, timeoutMs: 20_000 })
  sendJson(res, 200, result)
}

function publicWhisperInstall(record) {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    workspaceTitle: record.workspaceTitle,
    workspacePath: record.workspacePath,
    modelId: record.modelId || null,
    state: record.state,
    startedAt: record.startedAt,
    endedAt: record.endedAt || null,
    exitCode: Number.isInteger(record.exitCode) ? record.exitCode : null,
    error: record.error || null,
    logTail: record.logTail || '',
  }
}

function startWhisperInstall(ctx, installations, workspace, modelId = null) {
  const active = [...installations.values()].find(item => item.workspaceId === workspace.id && item.state === 'running')
  if (active) throw new HttpError(409, '这个工作区正在部署 Whisper，请等待当前部署完成')
  const workspaceDirectoryPath = workspaceDirectory(ctx, workspace)
  if (!workspaceDirectoryPath) throw new HttpError(400, '所选工作区没有可用目录')
  const record = {
    id: randomUUID(),
    workspaceId: workspace.id,
    workspaceTitle: workspace.title || path.basename(workspaceDirectoryPath) || workspaceDirectoryPath,
    workspacePath: workspaceDirectoryPath,
    modelId,
    state: 'running',
    startedAt: Date.now(),
    endedAt: null,
    exitCode: null,
    error: null,
    logTail: '',
  }
  installations.set(record.id, record)
  const script = path.join(SKILL_DIR, 'scripts', 'whisper_env.py')
  const python = process.env.JIYAO_WHISPER_PYTHON || 'python3'
  let child
  try {
    const args = [script, 'install', '--workspace', workspaceDirectoryPath]
    if (modelId) args.push('--model-id', modelId)
    child = spawn(python, args, {
      cwd: SKILL_DIR,
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (error) {
    record.state = 'error'
    record.endedAt = Date.now()
    record.error = error instanceof Error ? error.message : String(error)
    throw error
  }
  record.processId = child.pid || null
  const append = (chunk) => {
    record.logTail = `${record.logTail}${chunk.toString()}`.slice(-4000)
  }
  child.stdout?.on('data', append)
  child.stderr?.on('data', append)
  child.on('error', (error) => {
    if (record.state !== 'running') return
    record.state = 'error'
    record.endedAt = Date.now()
    record.error = error instanceof Error ? error.message : String(error)
  })
  child.on('close', (code) => {
    if (record.state !== 'running') return
    record.endedAt = Date.now()
    record.exitCode = Number.isInteger(code) ? code : null
    record.state = code === 0 ? 'done' : 'error'
    if (code !== 0) record.error = `whisper_env.py exited with code ${code}`
  })
  return record
}

async function handleWhisperInstall(ctx, installations, req, res, url) {
  if (req.method === 'GET') {
    const id = url.searchParams.get('id') || ''
    const record = installations.get(id)
    if (!record) throw new HttpError(404, '部署任务不存在或已过期')
    sendJson(res, 200, { ok: true, installation: publicWhisperInstall(record) })
    return
  }
  if (req.method !== 'POST') throw new HttpError(405, '方法不允许')
  requireSameOrigin(req)
  requireJson(req)
  const body = await readJsonBody(req)
  const workspace = requireWorkspace(ctx, body.workspaceId)
  const modelId = typeof body.modelId === 'string' ? body.modelId.trim() : ''
  if (modelId && !WHISPER_MODEL_IDS.has(modelId)) throw new HttpError(400, '未知的 Whisper 模型')
  const record = startWhisperInstall(ctx, installations, workspace, modelId || null)
  if (installations.size > 30) {
    for (const [id, item] of installations) {
      if (item.state === 'running' || installations.size <= 20) continue
      installations.delete(id)
    }
  }
  sendJson(res, 202, { ok: true, installation: publicWhisperInstall(record) })
}

async function handleWhisperModels(req, res) {
  if (req.method !== 'GET') throw new HttpError(405, '方法不允许')
  const script = path.join(SKILL_DIR, 'scripts', 'whisper_env.py')
  const python = process.env.JIYAO_WHISPER_PYTHON || 'python3'
  let stdout = ''
  try {
    ({ stdout } = await execFileAsync(python, [script, 'recommend'], {
      cwd: SKILL_DIR,
      timeout: 20_000,
      maxBuffer: 1024 * 1024,
    }))
  } catch (error) {
    throw new HttpError(500, `无法读取本机性能信息：${error && error.message ? error.message : String(error)}`)
  }
  let payload
  try {
    payload = JSON.parse(stdout)
  } catch {
    throw new HttpError(500, '本机模型推荐数据格式错误')
  }
  if (!payload || typeof payload.recommended !== 'string' || !Array.isArray(payload.models)) {
    throw new HttpError(500, '本机模型推荐数据不完整')
  }
  sendJson(res, 200, payload)
}

function whisperRunsDirectory() {
  return path.join(dataDirectory(), 'whisper-runs')
}

function whisperProcessInfo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null
  if (process.platform === 'win32') {
    try {
      process.kill(pid, 0)
      return { stat: '', command: 'whisper_transcribe.py' }
    } catch {
      return null
    }
  }
  try {
    const output = execFileSync('ps', ['-p', String(pid), '-o', 'stat=,command='], {
      encoding: 'utf8',
      timeout: 1500,
    }).trim()
    const line = output.split(/\r?\n/).find(Boolean) || ''
    const separator = line.search(/\s/)
    if (separator < 0) return null
    const stat = line.slice(0, separator)
    const command = line.slice(separator).trim()
    if (!command || stat.startsWith('Z')) return null
    return { stat, command }
  } catch {
    return null
  }
}

function isWhisperProcess(pid) {
  const info = whisperProcessInfo(pid)
  return Boolean(info && info.command.includes('whisper_transcribe.py'))
}

function readWhisperRuns() {
  let entries
  try {
    entries = fs.readdirSync(whisperRunsDirectory(), { withFileTypes: true })
  } catch {
    return []
  }
  const runs = []
  const now = Date.now()
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    const stateFile = path.join(whisperRunsDirectory(), entry.name)
    let stat
    try { stat = fs.statSync(stateFile) } catch { continue }
    if (now - stat.mtimeMs > 7 * 24 * 60 * 60 * 1000) continue
    let run
    try { run = JSON.parse(fs.readFileSync(stateFile, 'utf8')) } catch { continue }
    if (!run || !Number.isInteger(run.pid) || run.pid <= 0) continue
    if (!['queued', 'starting', 'loading', 'transcribing', 'finishing'].includes(run.phase)) continue
    if (!isWhisperProcess(run.pid)) continue
    runs.push({ ...run, stateFile })
  }
  return runs.sort((left, right) => (left.startedAt || 0) - (right.startedAt || 0))
}

function publicWhisperRun(run) {
  return {
    pid: run.pid,
    sessionId: run.sessionId || null,
    audioName: run.audioName || (run.audio ? path.basename(run.audio) : ''),
    device: run.device || null,
    computeType: run.computeType || null,
    phase: run.phase,
    queuePosition: Number.isFinite(run.queuePosition) ? run.queuePosition : null,
    queueLength: Number.isFinite(run.queueLength) ? run.queueLength : null,
    progress: Number.isFinite(run.progress) ? Math.max(0, Math.min(1, run.progress)) : null,
    processedSeconds: Number.isFinite(run.processedSeconds) ? run.processedSeconds : null,
    durationSeconds: Number.isFinite(run.durationSeconds) ? run.durationSeconds : null,
    segments: Number.isFinite(run.segments) ? run.segments : 0,
    startedAt: run.startedAt || null,
    updatedAt: run.updatedAt || null,
  }
}

function whisperStopGraceMs() {
  const configured = Number(process.env.JIYAO_WHISPER_STOP_GRACE_MS)
  return Number.isFinite(configured) && configured >= 100 && configured <= 10000 ? configured : 2500
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function stopWhisperRun(run, reason) {
  const began = Date.now()
  const marker = run.stateFile.replace(/\.json$/, '.stop')
  try {
    fs.writeFileSync(marker, JSON.stringify({ at: began, reason }), { encoding: 'utf8', mode: 0o600 })
  } catch { /* a signal is the primary stop channel */ }
  if (isWhisperProcess(run.pid)) {
    try { process.kill(run.pid, 'SIGTERM') } catch { /* it may have just exited */ }
  }
  const graceDeadline = began + whisperStopGraceMs()
  while (Date.now() < graceDeadline && isWhisperProcess(run.pid)) await sleep(100)
  let forced = false
  if (isWhisperProcess(run.pid)) {
    try { process.kill(run.pid, 'SIGKILL') } catch { /* it may have just exited */ }
    forced = true
    const killDeadline = Date.now() + 800
    while (Date.now() < killDeadline && isWhisperProcess(run.pid)) await sleep(100)
  }
  const released = !isWhisperProcess(run.pid)
  if (released) {
    try { fs.unlinkSync(marker) } catch { /* already gone */ }
  }
  return {
    pid: run.pid,
    sessionId: run.sessionId || null,
    released,
    forced,
    durationMs: Date.now() - began,
  }
}

async function releaseWhisperRuns(ctx, jobs, selector, reason) {
  const allRuns = readWhisperRuns()
  const runs = allRuns.filter(run => selector.sessionId
    ? run.sessionId === selector.sessionId
    : selector.pid
      ? run.pid === selector.pid
      : false)
  if (runs.length === 0) {
    return { total: 0, released: 0, unreleasedPids: [], forced: false, durationMs: 0 }
  }
  const results = await Promise.all(runs.map(run => stopWhisperRun(run, reason)))
  const bySession = new Map()
  for (const result of results) {
    if (!result.released || !result.sessionId) continue
    if (!bySession.has(result.sessionId)) bySession.set(result.sessionId, [])
    bySession.get(result.sessionId).push(result)
  }
  for (const [sessionId, sessionResults] of bySession) {
    const job = jobs.find(item => item.sessionId === sessionId)
    if (!job) continue
    job.whisperRelease = {
      at: Date.now(),
      reason,
      pids: sessionResults.map(result => result.pid),
      durationMs: Math.max(...sessionResults.map(result => result.durationMs)),
      forced: sessionResults.some(result => result.forced),
    }
  }
  if (bySession.size > 0) {
    try { saveJobs(jobs) } catch (error) {
      ctx.logger?.warn?.(`jiyao-demo3-v2: could not save Whisper release record: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const unreleased = results.filter(result => !result.released)
  return {
    total: results.length,
    released: results.length - unreleased.length,
    unreleasedPids: unreleased.map(result => result.pid),
    forced: results.some(result => result.forced && result.released),
    durationMs: Math.max(...results.map(result => result.durationMs)),
  }
}

async function handleWhisperRelease(ctx, jobs, req, res) {
  if (req.method !== 'POST') throw new HttpError(405, '方法不允许')
  requireSameOrigin(req)
  requireJson(req)
  const body = await readJsonBody(req)
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
  const pid = Number.isInteger(body.pid) ? body.pid : null
  if (!sessionId && !pid) throw new HttpError(400, '缺少要释放的 Whisper 会话或进程')
  const outcome = await releaseWhisperRuns(ctx, jobs, { sessionId, pid }, 'manual')
  if (outcome.unreleasedPids.length > 0) {
    throw new HttpError(500, `Whisper 进程仍在运行：PID ${outcome.unreleasedPids.join(', ')}`)
  }
  sendJson(res, 200, { ok: true, ...outcome })
}

async function handleJobs(ctx, jobs, req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, '方法不允许')
  await syncAutoMinutesTitles(ctx, jobs)
  const visible = [...jobs].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, MAX_LISTED_JOBS)
  const liveById = await fetchLiveStates(ctx, visible)
  const payload = {
    ok: true,
    jobs: publicJobs(jobs, liveById, ctx),
    whisperRuns: readWhisperRuns().map(publicWhisperRun),
    workspaces: publicWorkspaces(ctx),
    skill: {
      name: SKILL_NAME,
      description: '将中文公司访谈材料整理为可复核的 Q&A Word 纪要',
      version: VERSION,
    },
  }
  if (req.method === 'HEAD') {
    res.statusCode = 200
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.end()
    return
  }
  sendJson(res, 200, payload)
}

function installWhisperInterruptListener(ctx, jobs) {
  if (typeof ctx.on !== 'function') return
  ctx.on('session/event', (session, event) => {
    if (!event || event.type !== 'turn/end') return
    const reason = event.data && event.data.reason
    if (!reason) return
    const sessionId = session && session.id
    if (!sessionId || !jobs.some(job => job.sessionId === sessionId)) return
    if (reason.kind === 'completed') {
      return syncAutoMinutesTitles(ctx, jobs).catch(error => {
        ctx.logger?.warn?.(`jiyao-demo3-v2: could not auto-title after completion: ${error instanceof Error ? error.message : String(error)}`)
      })
    }
    const kind = typeof reason.kind === 'string' ? reason.kind : 'interrupted'
    return Promise.all([
      releaseWhisperRuns(ctx, jobs, { sessionId }, `session-${kind}`).catch(error => {
        ctx.logger?.warn?.(`jiyao-demo3-v2: could not release Whisper after ${kind}: ${error instanceof Error ? error.message : String(error)}`)
      }),
      syncAutoMinutesTitles(ctx, jobs).catch(error => {
        ctx.logger?.warn?.(`jiyao-demo3-v2: could not auto-title after ${kind}: ${error instanceof Error ? error.message : String(error)}`)
      }),
    ])
  })
}

function contentTypeFor(file) {
  const extension = path.extname(file).toLowerCase()
  if (extension === '.docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  if (extension === '.doc') return 'application/msword'
  if (extension === '.json') return 'application/json; charset=utf-8'
  if (extension === '.txt' || extension === '.md') return 'text/plain; charset=utf-8'
  if (extension === '.pdf') return 'application/pdf'
  return 'application/octet-stream'
}

function handleDownload(jobs, req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, '方法不允许')
  const job = jobs.find(item => item.id === url.searchParams.get('jobId'))
  if (!job) throw new HttpError(404, '任务不存在')
  const requested = url.searchParams.get('path') || ''
  if (!requested || requested.includes('\0')) throw new HttpError(400, '缺少文件路径')
  const root = path.resolve(job.dir)
  const full = path.resolve(root, requested)
  if (full !== root && !full.startsWith(root + path.sep)) throw new HttpError(403, '文件不在任务目录内')
  let stat
  try { stat = fs.statSync(full) } catch { throw new HttpError(404, '文件不存在') }
  if (!stat.isFile()) throw new HttpError(404, '文件不存在')
  res.statusCode = 200
  res.setHeader('content-type', contentTypeFor(full))
  res.setHeader('content-length', stat.size)
  res.setHeader('cache-control', 'no-store')
  res.setHeader('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(full))}`)
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  fs.createReadStream(full).on('error', () => { if (!res.writableEnded) res.destroy() }).pipe(res)
}

export function apply(ctx) {
  const jobs = loadJobs(ctx)
  const startingJobIds = new Set()
  const whisperInstallations = new Map()
  const skill = readSkill()

  // A borrowed runtime skill: owned by this plugin and removed with it.
  ctx.effect(() => ctx.skills.register({
    name: SKILL_NAME,
    description: skill.description,
    content: skill.content,
    path: skill.path,
    resourceBase: skill.resourceBase,
    source: 'custom',
    provider: 'dsh-jiyao-demo3-v2',
  }))

  const route = (pathname, handler) => ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: pathname,
    handler: async (req, res) => {
      const url = new URL(req.url || '/', 'http://localhost')
      try {
        await handler(req, res, url)
      } catch (error) {
        const status = error instanceof HttpError ? error.status : 500
        const message = error instanceof Error ? error.message : String(error)
        if (status >= 500) ctx.logger?.warn?.(`jiyao-demo3-v2 route failed: ${message}`)
        if (!res.headersSent) sendJson(res, status, { ok: false, error: status === 500 ? `内部错误：${message}` : message })
        else if (!res.writableEnded) res.end()
      }
    },
  }))

  route(`${API_PREFIX}/jobs`, async (req, res) => {
    if (req.method === 'POST') {
      await handleCreateJob(ctx, jobs, req, res)
      return
    }
    await handleJobs(ctx, jobs, req, res)
  })

  route(`${API_PREFIX}/models`, async (req, res) => {
    await handleModels(ctx, req, res)
  })

  route(`${API_PREFIX}/whisper/scan`, async (req, res, url) => {
    await handleWhisperScan(ctx, req, res, url)
  })

  route(`${API_PREFIX}/whisper/models`, async (req, res) => {
    await handleWhisperModels(req, res)
  })

  route(`${API_PREFIX}/whisper/install`, async (req, res, url) => {
    await handleWhisperInstall(ctx, whisperInstallations, req, res, url)
  })

  route(`${API_PREFIX}/whisper/release`, async (req, res) => {
    await handleWhisperRelease(ctx, jobs, req, res)
  })

  route(`${API_PREFIX}/upload`, async (req, res, url) => {
    await handleUpload(ctx, jobs, req, res, url)
  })

  route(`${API_PREFIX}/jobs/discard`, async (req, res) => {
    await handleDiscardJob(ctx, jobs, req, res)
  })

  route(`${API_PREFIX}/jobs/archive`, async (req, res) => {
    await handleArchiveJob(ctx, jobs, req, res)
  })

  route(`${API_PREFIX}/jobs/unarchive`, async (req, res) => {
    await handleUnarchiveJob(ctx, jobs, req, res)
  })

  route(`${API_PREFIX}/jobs/delete`, async (req, res) => {
    await handleDeleteJobRecord(ctx, jobs, req, res)
  })

  route(`${API_PREFIX}/start`, async (req, res) => {
    if (req.method !== 'POST') throw new HttpError(405, '方法不允许')
    requireSameOrigin(req)
    requireJson(req)
    const body = await readJsonBody(req)
    const job = jobs.find(item => item.id === body.jobId)
    if (!job) throw new HttpError(404, '任务不存在')
    if (job.sessionId && job.promptAccepted) {
      sendJson(res, 200, { ok: true, sessionId: job.sessionId, job: publicJobs([job], new Map(), ctx)[0] })
      return
    }
    if (startingJobIds.has(job.id)) throw new HttpError(409, '任务正在启动，请稍候')
    startingJobIds.add(job.id)
    try {
      await startJob(ctx, jobs, job)
    } finally {
      startingJobIds.delete(job.id)
    }
    const liveById = new Map()
    sendJson(res, 200, { ok: true, sessionId: job.sessionId, job: publicJobs([job], liveById, ctx)[0] })
  })

  route(`${API_PREFIX}/download`, async (req, res, url) => {
    handleDownload(jobs, req, res, url)
  })

  installWhisperInterruptListener(ctx, jobs)
}

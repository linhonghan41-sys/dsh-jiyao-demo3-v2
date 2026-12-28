/**
 * dsh-jiyao-demo3-v2 — browser half.
 *
 * Adds the "访谈纪要" entry to the left sidebar and a workbench to the main
 * panel. All requests are same-origin requests to the Host half in index.js.
 */
window.__ModuleLoader__.load({
  id: 'dsh-jiyao-demo3-v2',
  factory(require) {
    const React = require('react')
    const { useEffect, useMemo, useRef, useState } = React
    const e = React.createElement

    const NS = 'dsh-jiyao-demo3-v2'
    const PANEL_ID = 'jiyao-demo3-v2'
    const API_PREFIX = '/api/jiyao-demo3-v2'
    const WORKSPACE_KEY = 'dsh-jiyao-demo3-v2:workspaceId'
    const INSTALL_KEY = 'dsh-jiyao-demo3-v2:whisperInstall'
    const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024
    const SOURCE_ACCEPT = '.docx,.txt,.json,.srt,.vtt,.md,audio/*,video/*'
    const REFERENCE_ACCEPT = '.docx,.txt,.json,.srt,.vtt'

    const EN = {
      'panel.title': 'Interview minutes',
      'page.title': 'Company interview minutes',
      'page.subtitle': 'Turn recordings or transcripts into traceable Q&A Word minutes.',
      'section.new': 'New minutes',
      'group.task': 'Task',
      'group.model': 'Model settings',
      'group.materials': 'Upload material',
      'group.options': 'Handling options',
      'field.workspace': 'Workspace',
      'field.workspacePlaceholder': 'Select a workspace…',
      'field.workspaceEmpty': 'No workspaces yet. Add a folder in Workspaces on the left first.',
      'error.workspace': 'Select a workspace first.',
      'field.title': 'Task name',
      'field.titleOptional': 'optional',
      'field.materialsHint': 'Add transcripts (.docx, .txt, .json, .srt, .vtt) or audio/video files. Multiple files are allowed.',
      'drop.title': 'Choose files, or drop them here',
      'drop.referenceTitle': 'Add a reference transcript',
      'file.remove': 'Remove',
      'kind.source': 'Material',
      'kind.reference': 'Reference',
      'section.reference': 'Reference transcript',
      'reference.help': 'One file only: .docx, .json, .srt, .vtt or .txt.',
      'field.summary': 'Opening summary',
      'summary.ask': 'Ask the assistant',
      'summary.with': 'With a summary',
      'summary.none': 'No summary',
      'field.multi': 'Multiple respondents',
      'multi.ask': 'Let the assistant judge and ask',
      'multi.split': 'A · Write by speaker',
      'multi.merge': 'B · Merge same side',
      'multi.single': 'Single-respondent Q/A',
      'field.speaker': 'Distinguish speakers',
      'speaker.ask': 'Ask the assistant',
      'speaker.yes': 'Yes, from content',
      'speaker.no': 'No, use speaker 1',
      'field.notes': 'Additional instructions',
      'field.notesPlaceholder': 'Optional.',
      'action.create': 'Create task and start',
      'action.working': 'Preparing…',
      'progress.create': 'Creating the task folder…',
      'progress.upload': 'Uploading material {done}/{total}…',
      'progress.start': 'Starting the DSH session…',
      'session.back': 'Back to workbench',
      'session.title': 'Interview minutes conversation',
      'session.opening': 'Opening the conversation…',
      'session.openFailed': 'Could not open the conversation: {message}',
      'error.files': 'Add at least one interview material file.',
      'error.uploadFile': 'Upload failed for {name}: {message}',
      'error.tooLarge': '“{name}” exceeds the 1 GiB upload limit.',
      'error.emptyFile': '“{name}” is empty.',
      'error.network': 'Request failed: {message}',
      'error.unknown': 'Something went wrong. Please try again.',
      'section.jobs': 'Recent tasks',
      'jobs.loading': 'Loading tasks…',
      'jobs.empty': 'No tasks yet. Fill in the form above to create the first interview minutes.',
      'jobs.refresh': 'Refresh',
      'jobs.count': '{n} task(s)',
      'jobs.loadFailed': 'Could not load tasks: {message}',
      'jobs.showArchived': 'Show archived ({n})',
      'jobs.hideArchived': 'Hide archived',
      'jobs.archivedEmpty': 'No unarchived tasks. Use “Show archived” to see the rest.',
      'job.archived': 'Archived',
      'job.archive': 'Archive',
      'job.unarchive': 'Unarchive',
      'job.archiving': 'Archiving…',
      'job.unarchiving': 'Unarchiving…',
      'job.delete': 'Delete',
      'job.deleting': 'Deleting…',
      'job.workspaceMissing': 'Workspace deleted',
      'job.archiveTitle': 'Archive this task?',
      'job.archiveBody': '“{title}” will be hidden from Recent tasks. Its conversation will also be archived.',
      'job.archiveHint': 'A running task stops first. You can restore it from “Show archived”.',
      'job.archiveAction': 'Archive',
      'job.archiveSuccess': 'Task archived. You can restore it from “Show archived”.',
      'job.unarchiveSuccess': 'Task restored to the active list.',
      'job.deleteTitle': 'Delete this task?',
      'job.deleteBody': '“{title}” will be removed from Recent tasks. Its conversation will also be archived.',
      'job.deleteHint': 'The files stay on disk, but the task cannot be restored from Recent tasks.',
      'job.deleteAction': 'Delete',
      'job.deleteSuccess': 'Task removed. Its conversation was archived; the files stay on disk.',
      'job.actionFailed': 'Action failed: {message}',
      'action.cancel': 'Cancel',
      'status.draft': 'Not started',
      'status.incomplete': 'Upload unfinished',
      'status.running': 'In progress',
      'status.waiting': 'Waiting for your answer',
      'status.idle': 'Conversation ended',
      'status.error': 'Could not start',
      'status.unknown': 'Status unavailable',
      'action.openSession': 'Open conversation',
      'action.continueStart': 'Continue starting',
      'action.discardDraft': 'Discard draft',
      'action.download': 'Download',
      'job.createdAt': 'Created {time}',
      'job.filesCount': '{n} file(s)',
      'job.noFiles': 'No material',
      'job.dirLabel': 'Location',
      'job.sessionLabel': 'Session',
      'job.deliverables': 'Deliverables',
      'action.copied': 'Copied',
      'action.copyCommand': 'Copy command',
      'field.model': 'Model',
      'field.modelPlaceholder': 'Select a model…',
      'field.modelLoading': 'Loading models…',
      'field.modelEmpty': 'No models available.',
      'field.modelFailed': 'Could not load models: {message}',
      'field.modelPartial': '{count} model(s) could not be loaded.',
      'field.reasoning': 'Reasoning effort',
      'field.reasoningUnavailable': 'This model does not offer reasoning-effort choices.',
      'field.reasoningDefault': 'Model default',
      'field.reasoningDefaultNamed': 'Model default ({name})',
      'action.refreshModels': 'Refresh models',
      'error.model': 'Choose an available model first.',
      'whisper.title': 'Local Whisper models',
      'whisper.scanning': 'Looking for Whisper models…',
      'whisper.scanningShort': 'Scanning…',
      'whisper.rescan': 'Scan again',
      'whisper.found': 'Found {n} usable Whisper model(s).',
      'whisper.none': 'No usable Whisper models found.',
      'whisper.summary': 'Checked {dirs} directories in {seconds}s.',
      'whisper.truncated': 'The scan reached its time/result limit; some locations may not have been checked.',
      'whisper.useForTask': 'Use for this task',
      'whisper.selected': 'Selected for this task',
      'whisper.installTitle': 'Install Whisper',
      'whisper.installDesc': 'Downloads faster-whisper and the selected model. This can take a few minutes.',
      'whisper.install': 'Install in workspace',
      'whisper.installing': 'Installing Whisper…',
      'whisper.installRunning': 'Installing faster-whisper and the model. This can take several minutes.',
      'whisper.installDone': 'Whisper is installed.',
      'whisper.installTarget': 'Workspace: {title}',
      'whisper.installFailed': 'Whisper installation failed: {message}',
      'whisper.installNeedsWorkspace': 'Select a workspace before installing Whisper.',
      'whisper.installLog': 'Latest log',
      'whisper.installAgain': 'Install again',
      'whisper.scanFailed': 'Whisper scan failed: {message}',
      'whisper.hostMeta': '{chip} · {gpu}-core GPU · {memory} GB memory',
      'whisper.hostMetaNoGpu': '{chip} · {memory} GB memory',
      'whisper.modelsLoading': 'Reading this Mac’s GPU and memory…',
      'whisper.modelsFailed': 'Could not read the device recommendation: {message}',
      'whisper.installModelAria': 'Whisper models to install',
      'whisper.modelChoiceTitle': 'Model',
      'whisper.recommended': 'Recommended',
      'whisper.installModelLine': 'Model: {model}',
      'whisper.fit.appleTurbo': '{chip} has {gpu} GPU cores and {memory} GB unified memory, so large-v3-turbo balances speed and Chinese accuracy.',
      'whisper.fit.appleSmall': '{chip} is better matched with a lighter model; small balances speed and Chinese accuracy.',
      'whisper.fit.generic': 'A balanced choice for this machine’s memory.',
      'whisper.fit.genericLow': 'A light choice for a low-memory machine.',
      'whisper.model.large-v3-turbo': 'Speed and accuracy balanced; best for most interviews.',
      'whisper.model.medium': 'Higher accuracy, slower than turbo.',
      'whisper.model.small': 'Light and fast; good on entry Apple chips.',
      'whisper.model.large-v3': 'Highest accuracy; slowest and largest.',
      'whisper.model.base': 'Quick drafts; lower accuracy.',
      'whisper.model.tiny': 'Fastest; lowest accuracy.',
      'whisper.activeTitle': 'Whisper transcription queue',
      'whisper.runMeta': '{audio} · {percent}% · {segments} segment(s)',
      'whisper.queueMeta': '{audio} · Queued, {position} of {total}',
      'whisper.release': 'Stop and release model',
      'whisper.releasing': 'Releasing Whisper…',
      'whisper.releaseSuccess': 'Whisper stopped and its model was released.',
      'whisper.releaseFailed': 'Could not release Whisper: {message}',
      'whisper.releaseNone': 'No active Whisper transcription was found; the model is already released.',
      'job.whisperReleased': 'Whisper model released at {time}.',
    }

    const ZH = {
      'panel.title': '访谈纪要',
      'page.title': '公司访谈纪要',
      'page.subtitle': '把录音或逐字稿，整理成可追溯的 Q&A Word 纪要。',
      'section.new': '新建纪要',
      'group.task': '任务',
      'group.model': '模型设置',
      'group.materials': '上传材料',
      'group.options': '处理方式',
      'field.workspace': '工作区',
      'field.workspacePlaceholder': '请选择工作区…',
      'field.workspaceEmpty': '还没有工作区。请先在左侧「工作区」中添加一个目录。',
      'error.workspace': '请先选择工作区。',
      'field.title': '任务名称',
      'field.titleOptional': '可选',
      'field.materialsHint': '可添加逐字稿（.docx / .txt / .json / .srt / .vtt）或录音、视频。可多选。',
      'drop.title': '选择文件，或拖到这里',
      'drop.referenceTitle': '添加参考转录稿',
      'file.remove': '移除',
      'kind.source': '访谈材料',
      'kind.reference': '参考稿',
      'section.reference': '参考转录稿',
      'reference.help': '仅限一个文件：.docx、.json、.srt、.vtt 或 .txt。',
      'field.summary': '前置摘要',
      'summary.ask': '由助手询问',
      'summary.with': '有前置摘要',
      'summary.none': '无前置摘要',
      'field.multi': '多人答复',
      'multi.ask': '由助手判断并询问',
      'multi.split': 'A · 按发言人写',
      'multi.merge': 'B · 同方合并',
      'multi.single': '普通单人 Q/A',
      'field.speaker': '区分发言人',
      'speaker.ask': '由助手询问',
      'speaker.yes': '需要，按内容判断',
      'speaker.no': '不区分，统一发言人1',
      'field.notes': '补充要求',
      'field.notesPlaceholder': '可选。',
      'action.create': '创建任务并开始',
      'action.working': '正在准备…',
      'progress.create': '正在创建任务目录…',
      'progress.upload': '正在上传材料 {done}/{total}…',
      'progress.start': '正在启动会话…',
      'session.back': '返回工作台',
      'session.title': '访谈纪要会话',
      'session.opening': '正在打开会话…',
      'session.openFailed': '无法打开会话：{message}',
      'error.files': '请至少添加一份访谈材料。',
      'error.uploadFile': '上传 {name} 失败：{message}',
      'error.tooLarge': '「{name}」超过 1 GiB 上传上限。',
      'error.emptyFile': '「{name}」是空文件。',
      'error.network': '请求失败：{message}',
      'error.unknown': '出了点问题，请重试。',
      'section.jobs': '最近任务',
      'jobs.loading': '正在读取任务…',
      'jobs.empty': '还没有任务。填写上面的表单，创建第一份访谈纪要。',
      'jobs.refresh': '刷新',
      'jobs.count': '共 {n} 个任务',
      'jobs.loadFailed': '无法读取任务：{message}',
      'jobs.showArchived': '显示已归档（{n}）',
      'jobs.hideArchived': '隐藏已归档',
      'jobs.archivedEmpty': '当前没有未归档任务。点「显示已归档」查看其余任务。',
      'job.archived': '已归档',
      'job.archive': '归档',
      'job.unarchive': '取消归档',
      'job.archiving': '正在归档…',
      'job.unarchiving': '正在取消归档…',
      'job.delete': '删除',
      'job.deleting': '正在删除…',
      'job.workspaceMissing': '工作区已删除',
      'job.archiveTitle': '归档这个任务？',
      'job.archiveBody': '“{title}”将从最近任务中隐藏，相关会话也会归档。',
      'job.archiveHint': '运行中的任务会先停止；之后可在「显示已归档」中恢复。',
      'job.archiveAction': '归档',
      'job.archiveSuccess': '任务已归档，可在「显示已归档」中恢复。',
      'job.unarchiveSuccess': '已取消归档，任务回到最近任务列表。',
      'job.deleteTitle': '删除这个任务？',
      'job.deleteBody': '“{title}”将从最近任务中移除，相关会话也会归档。',
      'job.deleteHint': '文件仍保存在磁盘，但无法从最近任务中恢复。',
      'job.deleteAction': '删除',
      'job.deleteSuccess': '任务已删除，相关会话已归档；文件仍保存在磁盘。',
      'job.actionFailed': '操作失败：{message}',
      'action.cancel': '取消',
      'status.draft': '未开始',
      'status.incomplete': '材料未传完',
      'status.running': '进行中',
      'status.waiting': '等待你的确认',
      'status.idle': '会话已结束',
      'status.error': '启动失败',
      'status.unknown': '无法读取状态',
      'action.openSession': '打开会话',
      'action.continueStart': '继续启动',
      'action.discardDraft': '移除草稿',
      'action.download': '下载',
      'job.createdAt': '创建于 {time}',
      'job.filesCount': '{n} 份材料',
      'job.noFiles': '没有材料',
      'job.dirLabel': '保存位置',
      'job.sessionLabel': '会话',
      'job.deliverables': '交付文件',
      'action.copied': '已复制',
      'action.copyCommand': '复制命令',
      'field.model': '模型',
      'field.modelPlaceholder': '请选择模型…',
      'field.modelLoading': '正在读取模型…',
      'field.modelEmpty': '没有可用模型。',
      'field.modelFailed': '无法读取模型：{message}',
      'field.modelPartial': '有 {count} 个模型读取失败。',
      'field.reasoning': '思考档位',
      'field.reasoningUnavailable': '这个模型不支持调整思考档位。',
      'field.reasoningDefault': '模型默认',
      'field.reasoningDefaultNamed': '模型默认（{name}）',
      'action.refreshModels': '刷新模型',
      'error.model': '请先选择可用模型。',
      'whisper.title': 'Whisper 本地模型',
      'whisper.scanning': '正在查找 Whisper 模型…',
      'whisper.scanningShort': '正在扫描…',
      'whisper.rescan': '重新扫描',
      'whisper.found': '找到 {n} 个可用 Whisper 模型。',
      'whisper.none': '没有找到可用的 Whisper 模型。',
      'whisper.summary': '已检查 {dirs} 个目录，用时 {seconds} 秒。',
      'whisper.truncated': '扫描达到时间或数量上限，部分位置可能未检查。',
      'whisper.useForTask': '用于本任务',
      'whisper.selected': '已选用于本任务',
      'whisper.installTitle': '安装 Whisper',
      'whisper.installDesc': '会联网下载 faster-whisper 和所选模型，可能需要几分钟。',
      'whisper.install': '安装到工作区',
      'whisper.installing': '正在安装 Whisper…',
      'whisper.installRunning': '正在安装 faster-whisper 与模型，可能需要几分钟。',
      'whisper.installDone': 'Whisper 安装完成。',
      'whisper.installTarget': '工作区：{title}',
      'whisper.installFailed': 'Whisper 安装失败：{message}',
      'whisper.installNeedsWorkspace': '请先选择工作区，再安装 Whisper。',
      'whisper.installLog': '最近安装日志',
      'whisper.installAgain': '再次安装',
      'whisper.scanFailed': 'Whisper 扫描失败：{message}',
      'whisper.hostMeta': '{chip} · {gpu} 核 GPU · {memory} GB 统一内存',
      'whisper.hostMetaNoGpu': '{chip} · {memory} GB 内存',
      'whisper.modelsLoading': '正在读取本机 GPU 与内存…',
      'whisper.modelsFailed': '无法读取设备推荐：{message}',
      'whisper.installModelAria': '可安装的 Whisper 模型',
      'whisper.modelChoiceTitle': '模型选择',
      'whisper.recommended': '推荐',
      'whisper.installModelLine': '模型：{model}',
      'whisper.fit.appleTurbo': '{chip} 配备 {gpu} 核 GPU 与 {memory} GB 统一内存，large-v3-turbo 兼顾速度与中文准确率。',
      'whisper.fit.appleSmall': '{chip} 更适合轻量模型，small 在速度与中文准确率之间更均衡。',
      'whisper.fit.generic': '适合当前机器内存的均衡选择。',
      'whisper.fit.genericLow': '内存有限，选择轻量模型。',
      'whisper.model.large-v3-turbo': '速度与准确率均衡，适合大多数访谈。',
      'whisper.model.medium': '准确率更高，速度慢于 turbo。',
      'whisper.model.small': '轻量快速，入门 Apple 芯片的均衡选择。',
      'whisper.model.large-v3': '准确率最高，速度最慢、体积最大。',
      'whisper.model.base': '适合快速预览，准确率较低。',
      'whisper.model.tiny': '速度最快，准确率最低。',
      'whisper.activeTitle': 'Whisper 转录队列',
      'whisper.runMeta': '{audio} · {percent}% · {segments} 段',
      'whisper.queueMeta': '{audio} · 排队第 {position}/{total} 位',
      'whisper.release': '停止并释放模型',
      'whisper.releasing': '正在释放 Whisper…',
      'whisper.releaseSuccess': '已停止 Whisper，模型已释放。',
      'whisper.releaseFailed': '无法释放 Whisper：{message}',
      'whisper.releaseNone': '未发现正在运行的 Whisper 转录，模型已经释放。',
      'job.whisperReleased': 'Whisper 模型已于 {time} 释放。',
    }

    const CSS = `
.jiyao-page {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  --jiyao-radius-card: 14px;
  --jiyao-radius-control: 9px;
  --jiyao-ease: cubic-bezier(0.22, 1, 0.36, 1);
  --jiyao-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.jiyao-session-page { display: flex; flex-direction: column; overflow: hidden; }
.jiyao-session-shell {
  box-sizing: border-box; width: 100%; max-width: 1120px; height: 100%; min-height: 0;
  margin: 0 auto; display: flex; flex-direction: column; gap: 12px;
  padding: calc(16px + var(--dsh-frame-top-clearance, 0px)) max(24px, calc(var(--dsh-frame-leading-clearance, 0px) + 20px)) 20px;
}
.jiyao-session-topbar { flex: none; display: flex; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.jiyao-session-heading { flex: 1 1 320px; min-width: 0; }
.jiyao-session-title { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.jiyao-session-embed {
  flex: 1; min-height: 0; min-width: 0; width: 100%; display: flex; overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-base);
}
.jiyao-session-embed > * { flex: 1; min-width: 0; min-height: 0; }
.jiyao-inner {
  box-sizing: border-box;
  width: 100%;
  max-width: 1000px;
  margin: 0 auto;
  padding: calc(16px + var(--dsh-frame-top-clearance, 0px)) max(24px, calc(var(--dsh-frame-leading-clearance, 0px) + 16px)) 56px;
}
.jiyao-inner *, .jiyao-inner *::before, .jiyao-inner *::after { box-sizing: border-box; }
.jiyao-hero { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 16px; }
.jiyao-hero-icon {
  flex: none; width: 40px; height: 40px; display: grid; place-items: center;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px;
  color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-1);
}
.jiyao-hero-copy { min-width: 0; flex: 1; }
.jiyao-title { margin: 0; font-size: 24px; font-weight: 600; letter-spacing: -0.018em; line-height: 1.25; }
.jiyao-subtitle { margin: 4px 0 0; max-width: 720px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.5; }
.jiyao-hero-note { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin-top: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
.jiyao-code { font-family: var(--jiyao-mono); font-size: 12px; padding: 2px 8px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.jiyao-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--jiyao-radius-card); background: var(--dsw-alias-bg-layer-1); padding: 20px; }
.jiyao-section-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
.jiyao-section-title { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.4; }
.jiyao-form { display: flex; flex-direction: column; gap: 0; min-width: 0; margin: 0; padding: 0; border: 0; }
.jiyao-form-block { display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 16px 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.jiyao-form-block:first-of-type { padding-top: 0; border-top: 0; }
.jiyao-options { min-width: 0; padding: 16px 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.jiyao-options-summary { display: flex; align-items: center; gap: 12px; list-style: none; cursor: pointer; border-radius: 4px; }
.jiyao-options-summary::-webkit-details-marker { display: none; }
.jiyao-options-summary::after { content: ''; flex: none; width: 7px; height: 7px; margin-left: auto; border-right: 1.5px solid var(--dsw-alias-label-secondary); border-bottom: 1.5px solid var(--dsw-alias-label-secondary); transform: rotate(45deg); transition: transform 160ms var(--jiyao-ease); }
.jiyao-options[open] > .jiyao-options-summary { margin-bottom: 12px; }
.jiyao-options[open] > .jiyao-options-summary::after { transform: rotate(-135deg); }
.jiyao-options-summary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.jiyao-group-title { margin: 0; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 600; line-height: 1.4; }
.jiyao-form[disabled] { opacity: 0.7; }
.jiyao-grid-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 24px; align-items: start; }
.jiyao-field { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.jiyao-select { cursor: pointer; }
.jiyao-select:disabled { cursor: not-allowed; opacity: 0.65; }
.jiyao-link-btn { flex: none; padding: 0; border: 0; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 12px; line-height: 1.55; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.jiyao-link-btn:hover:not(:disabled) { text-decoration-thickness: 2px; }
.jiyao-link-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; border-radius: 4px; }
.jiyao-link-btn:disabled { cursor: default; opacity: 0.5; }
.jiyao-model-refresh { align-self: flex-start; }
.jiyao-label { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 13px; font-weight: 500; line-height: 1.4; }
.jiyao-label-optional { color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 400; }
.jiyao-help { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums; line-height: 1.55; }
.jiyao-input, .jiyao-textarea {
  width: 100%; min-height: 36px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--jiyao-radius-control);
  padding: 8px 12px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13px; line-height: 1.5; outline: none; transition: border-color 120ms var(--jiyao-ease), box-shadow 120ms var(--jiyao-ease);
}
.jiyao-input::placeholder, .jiyao-textarea::placeholder { color: var(--dsw-alias-label-secondary); }
.jiyao-input:hover, .jiyao-textarea:hover { border-color: var(--dsw-alias-border-l2); }
.jiyao-input:focus-visible, .jiyao-select:focus-visible, .jiyao-textarea:focus-visible {
  border-color: var(--dsw-alias-brand-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent);
}
.jiyao-textarea { min-height: 80px; resize: vertical; }
.jiyao-input-row { display: flex; align-items: stretch; gap: 8px; min-width: 0; }
.jiyao-input-row > .jiyao-input { min-width: 0; flex: 1; }
.jiyao-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; flex: none;
  min-height: 36px; padding: 8px 12px; border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--jiyao-radius-control); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13px; font-weight: 500; line-height: 1.3; cursor: pointer; transition: border-color 120ms var(--jiyao-ease), background-color 120ms var(--jiyao-ease), color 120ms var(--jiyao-ease), opacity 120ms var(--jiyao-ease);
}
.jiyao-btn:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.jiyao-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.jiyao-btn:disabled { cursor: not-allowed; opacity: 0.48; }
.jiyao-btn-primary { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.jiyao-btn-primary:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); opacity: 0.9; }
.jiyao-btn-open { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-label-primary); }
.jiyao-btn-open:hover:not(:disabled) { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 48%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 13%, var(--dsw-alias-bg-layer-1)); }
.jiyao-btn-large { min-height: 40px; padding: 8px 20px; font-size: 14px; }
.jiyao-drop {
  position: relative; display: flex; align-items: center; gap: 12px; min-width: 0;
  padding: 16px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 12px;
  background: var(--dsw-alias-bg-base); cursor: pointer; transition: border-color 120ms var(--jiyao-ease), background-color 120ms var(--jiyao-ease);
}
.jiyao-drop:hover { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); }
.jiyao-drop[aria-disabled='true'] { cursor: default; opacity: 0.7; }
.jiyao-drop:has(.jiyao-visually-hidden:focus-visible) { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.jiyao-drop-icon { flex: none; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.jiyao-drop-copy { flex: 1; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.jiyao-drop-title { font-size: 13px; font-weight: 500; line-height: 1.4; }
.jiyao-drop-help { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }
.jiyao-visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.jiyao-files { display: flex; flex-direction: column; gap: 8px; }
.jiyao-file { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 8px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); }
.jiyao-file-icon { flex: none; color: var(--dsw-alias-label-secondary); display: grid; place-items: center; }
.jiyao-file-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.jiyao-file-size { flex: none; color: var(--dsw-alias-label-secondary); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.jiyao-file-remove { flex: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; border-radius: 6px; padding: 4px 8px; cursor: pointer; }
.jiyao-file-remove:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.jiyao-file-remove:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.jiyao-fieldset { display: flex; flex-direction: column; gap: 8px; min-width: 0; margin: 0; padding: 0; border: 0; }
.jiyao-legend { display: block; margin: 0; padding: 0; font-size: 13px; font-weight: 500; line-height: 1.4; }
.jiyao-choice-group { display: flex; flex-wrap: wrap; gap: 8px; }
.jiyao-choice { position: relative; display: flex; }
.jiyao-choice-input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.jiyao-choice-pill {
  display: inline-flex; align-items: center; min-height: 36px; padding: 8px 12px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary);
  font-size: 12px; line-height: 1.35; transition: border-color 120ms var(--jiyao-ease), background-color 120ms var(--jiyao-ease), color 120ms var(--jiyao-ease);
}
.jiyao-choice:hover .jiyao-choice-pill { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.jiyao-choice-input:checked + .jiyao-choice-pill { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-base)); color: var(--dsw-alias-label-primary); font-weight: 500; }
.jiyao-choice-input:focus-visible + .jiyao-choice-pill { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.jiyao-submit-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-top: 0; padding-top: 16px; border-top: 1px solid var(--dsw-alias-border-l1); }
.jiyao-submit-note { display: flex; align-items: center; gap: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; min-height: 20px; }
.jiyao-alert { display: flex; align-items: flex-start; gap: 8px; margin-top: 12px; padding: 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, var(--dsw-alias-border-l1)); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, transparent); color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.jiyao-alert-info { border-color: var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.jiyao-whisper-section { margin-top: 16px; }
.jiyao-whisper-summary { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px 12px; margin-bottom: 8px; font-size: 13px; font-variant-numeric: tabular-nums; line-height: 1.5; }
.jiyao-whisper-stats { color: var(--dsw-alias-label-secondary); font-family: var(--jiyao-mono); font-size: 12px; font-variant-numeric: tabular-nums; }
.jiyao-whisper-list { display: flex; flex-direction: column; gap: 8px; max-height: 280px; overflow: auto; padding-right: 2px; }
.jiyao-whisper-row { display: flex; align-items: flex-start; gap: 12px; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); cursor: pointer; }
.jiyao-whisper-row:hover { border-color: var(--dsw-alias-border-l2); }
.jiyao-whisper-row--selected { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, var(--dsw-alias-bg-base)); }
.jiyao-whisper-row input { flex: none; margin-top: 4px; accent-color: var(--dsw-alias-brand-primary); }
.jiyao-whisper-row:focus-within { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.jiyao-whisper-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.jiyao-whisper-name { font-size: 13px; font-weight: 500; line-height: 1.4; overflow-wrap: anywhere; }
.jiyao-whisper-path { color: var(--dsw-alias-label-secondary); font-family: var(--jiyao-mono); font-size: 11px; line-height: 1.5; overflow-wrap: anywhere; }
.jiyao-whisper-meta { color: var(--dsw-alias-label-secondary); font-size: 11px; font-variant-numeric: tabular-nums; line-height: 1.4; }
.jiyao-whisper-scanning { padding: 12px 0 4px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.55; }
.jiyao-whisper-install { display: flex; flex-direction: column; gap: 12px; margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--dsw-alias-border-l1); }
.jiyao-whisper-install-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.jiyao-whisper-install-head > div { flex: 1 1 420px; min-width: 0; }
.jiyao-whisper-install-title { margin: 0 0 4px; font-size: 13px; font-weight: 600; line-height: 1.45; }
.jiyao-whisper-install-status { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.jiyao-fit { display: flex; flex-direction: column; gap: 4px; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, var(--dsw-alias-bg-base)); }
.jiyao-install-details { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); }
.jiyao-install-summary { display: flex; align-items: center; gap: 12px; padding: 12px; list-style: none; cursor: pointer; border-radius: 10px; }
.jiyao-install-summary::-webkit-details-marker { display: none; }
.jiyao-install-summary::after { content: ''; flex: none; width: 7px; height: 7px; border-right: 1.5px solid var(--dsw-alias-label-secondary); border-bottom: 1.5px solid var(--dsw-alias-label-secondary); transform: rotate(45deg); transition: transform 160ms var(--jiyao-ease); }
.jiyao-install-details[open] > .jiyao-install-summary::after { transform: rotate(-135deg); }
.jiyao-install-summary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.jiyao-install-summary-title { color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 500; line-height: 1.4; }
.jiyao-install-summary-model { margin-left: auto; color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums; line-height: 1.4; }
.jiyao-install-details-body { display: flex; flex-direction: column; gap: 12px; padding: 12px; border-top: 1px solid var(--dsw-alias-border-l1); }
.jiyao-install-details-body .jiyao-fit { padding: 0; border: 0; border-radius: 0; background: none; }
.jiyao-fit-host { color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 500; line-height: 1.4; }
.jiyao-fit-reason { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.jiyao-install-models { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.jiyao-install-model { display: flex; align-items: flex-start; gap: 8px; min-width: 0; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); cursor: pointer; }
.jiyao-install-model:hover { border-color: var(--dsw-alias-border-l2); }
.jiyao-install-model--selected { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, var(--dsw-alias-bg-base)); }
.jiyao-install-model:focus-within { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.jiyao-install-model input { flex: none; margin-top: 2px; accent-color: var(--dsw-alias-brand-primary); }
.jiyao-install-model-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.jiyao-install-model-name { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 500; line-height: 1.4; }
.jiyao-fit-tag { display: inline-flex; padding: 1px 6px; border-radius: 4px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-base)); color: var(--dsw-alias-label-primary); font-size: 11px; font-weight: 500; line-height: 1.4; }
.jiyao-install-model-meta { color: var(--dsw-alias-label-secondary); font-size: 11px; font-variant-numeric: tabular-nums; line-height: 1.4; }
.jiyao-install-model-note { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.45; }
.jiyao-install-log { margin: 0; padding: 12px; max-height: 150px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); font-family: var(--jiyao-mono); font-size: 11px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.jiyao-whisper-active { margin-top: 16px; padding: 16px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, var(--dsw-alias-border-l1)); border-radius: 14px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 6%, var(--dsw-alias-bg-layer-1)); }
.jiyao-whisper-active-head { margin-bottom: 4px; }
.jiyao-whisper-active-title { margin: 0 0 4px; font-size: 14px; font-weight: 600; line-height: 1.45; }
.jiyao-whisper-run { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 12px; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); }
.jiyao-whisper-run-meta { flex: 1 1 320px; min-width: 0; color: var(--dsw-alias-label-primary); font-family: var(--jiyao-mono); font-size: 12px; font-variant-numeric: tabular-nums; line-height: 1.5; overflow-wrap: anywhere; }
.jiyao-jobs-section { margin-top: 28px; padding-top: 24px; border-top: 1px solid var(--dsw-alias-border-l1); }
.jiyao-section-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.jiyao-jobs-actions { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 12px; }
.jiyao-count { color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.jiyao-job-list { display: flex; flex-direction: column; gap: 8px; }
.jiyao-job { position: relative; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); padding: 16px; min-width: 0; }
.jiyao-job--archived { background: var(--dsw-alias-bg-base); }
.jiyao-job-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.jiyao-job-badges { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; flex: none; }
.jiyao-job-title { margin: 0; min-width: 0; font-size: 14px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.jiyao-job-open { padding: 0; border: 0; background: none; color: inherit; font: inherit; line-height: inherit; text-align: left; cursor: pointer; overflow-wrap: anywhere; }
.jiyao-job-open::after { content: ''; position: absolute; inset: 0; border-radius: 12px; }
.jiyao-job-open:hover { text-decoration: underline; text-underline-offset: 2px; }
.jiyao-job-open:focus-visible { outline: none; }
.jiyao-job-open:focus-visible::after { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.jiyao-job-open:disabled { cursor: default; text-decoration: none; }
.jiyao-job-actions, .jiyao-job-location, .jiyao-deliverables { position: relative; z-index: 1; }
.jiyao-status { flex: none; padding: 4px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-base); font-size: 11px; line-height: 1.45; white-space: nowrap; }
.jiyao-status--waiting { color: var(--dsw-alias-label-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 15%, var(--dsw-alias-bg-base)); }
.jiyao-status--error { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, transparent); }
.jiyao-job-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; margin-top: 8px; color: var(--dsw-alias-label-secondary); font-family: var(--jiyao-mono); font-size: 12px; font-variant-numeric: tabular-nums; line-height: 1.5; }
.jiyao-job-warning { margin: 8px 0 0; color: var(--dsw-alias-state-warn-primary); font-size: 12px; line-height: 1.5; }
.jiyao-job-location { margin-top: 8px; }
.jiyao-job-location > summary { display: inline-flex; align-items: center; gap: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; list-style: none; cursor: pointer; border-radius: 4px; }
.jiyao-job-location > summary::-webkit-details-marker { display: none; }
.jiyao-job-location > summary::after { content: ''; width: 6px; height: 6px; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: rotate(45deg); transition: transform 160ms var(--jiyao-ease); }
.jiyao-job-location[open] > summary::after { transform: rotate(-135deg); }
.jiyao-job-location > summary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.jiyao-job-path { margin-top: 4px; color: var(--dsw-alias-label-secondary); font-family: var(--jiyao-mono); font-size: 11px; line-height: 1.55; overflow-wrap: anywhere; }
.jiyao-deliverables { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; margin-top: 8px; font-size: 12px; font-variant-numeric: tabular-nums; line-height: 1.5; }
.jiyao-deliverables-label { color: var(--dsw-alias-label-secondary); }
.jiyao-download { color: var(--dsw-alias-brand-primary); text-decoration: none; overflow-wrap: anywhere; }
.jiyao-download:hover { text-decoration: underline; }
.jiyao-download:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; border-radius: 4px; }
.jiyao-job-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.jiyao-job-manage { display: flex; flex-wrap: wrap; gap: 8px; margin-left: auto; }
.jiyao-btn-danger { border-color: var(--dsw-alias-border-l1); color: var(--dsw-alias-state-error-primary); }
.jiyao-btn-danger:hover:not(:disabled) { border-color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, var(--dsw-alias-bg-layer-1)); }
.jiyao-job-error { margin: 8px 0 0; color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.jiyao-job-released { margin: 8px 0 0; color: var(--dsw-alias-state-success-primary); font-size: 12px; font-variant-numeric: tabular-nums; line-height: 1.5; }
.jiyao-empty { padding: 24px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 12px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.6; text-align: center; }
.jiyao-dialog-backdrop {
  position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center;
  padding: 20px; background: color-mix(in srgb, var(--dsw-alias-bg-base) 72%, transparent);
}
.jiyao-dialog {
  box-sizing: border-box; width: min(480px, 100%); max-height: 90vh; overflow: auto; padding: 24px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 16px; background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 18px 48px color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent);
}
.jiyao-dialog-title { margin: 0 0 8px; font-size: 16px; font-weight: 600; line-height: 1.45; }
.jiyao-dialog-body { margin: 0 0 8px; font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
.jiyao-dialog-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
@media (max-width: 720px) {
  .jiyao-inner { padding-left: max(16px, calc(var(--dsh-frame-leading-clearance, 0px) + 12px)); padding-right: 16px; padding-bottom: 44px; }
  .jiyao-grid-two { grid-template-columns: 1fr; }
  .jiyao-install-models { grid-template-columns: 1fr; }
  .jiyao-card { padding: 16px; }
  .jiyao-hero { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 12px; row-gap: 8px; }
  .jiyao-hero-icon { width: 40px; height: 40px; border-radius: 12px; }
  .jiyao-title { font-size: 22px; }
  .jiyao-input-row { flex-direction: column; }
  .jiyao-submit-row { align-items: stretch; }
  .jiyao-submit-row .jiyao-btn-primary { width: 100%; }
  .jiyao-job-manage { margin-left: 0; }
  .jiyao-job-actions > .jiyao-btn { flex: 1 1 auto; }
}
@media (prefers-reduced-motion: reduce) {
  .jiyao-page *, .jiyao-page *::before, .jiyao-page *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; scroll-behavior: auto !important; }
}
`

    function Icon({ size = 16, children }) {
      return e('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
      }, children)
    }

    function PageGlyph({ size = 26 }) {
      return e(Icon, { size }, [
        e('path', { key: 'a', d: 'M8 3.75h6.2L18.5 8v11.25a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V4.75a1 1 0 0 1 1-1Z' }),
        e('path', { key: 'b', d: 'M14 3.75V8.5h4.25' }),
        e('path', { key: 'c', d: 'M11.2 11v4M8.8 12.15v1.7M13.6 11.7v2.6M16 12.15v1.7' }),
      ])
    }

    function PanelIcon({ size = 16 }) {
      return e(Icon, { size }, [
        e('path', { key: 'a', d: 'M7.5 3.75h6L17.25 7.5v12.75h-10V3.75Z' }),
        e('path', { key: 'b', d: 'M13.25 3.75V7.5h4' }),
        e('path', { key: 'c', d: 'M9 11.1h5.8M9 14.1h5.8M9 17.1h3.6' }),
      ])
    }

    function FileIcon({ size = 16 }) {
      return e(Icon, { size }, [
        e('path', { key: 'a', d: 'M7.2 3.9h6L16.8 7.5v12.6H7.2V3.9Z' }),
        e('path', { key: 'b', d: 'M12.9 3.9v3.9h3.9' }),
      ])
    }

    function ArrowIcon({ size = 16 }) {
      return e(Icon, { size }, [
        e('path', { key: 'a', d: 'M5 12h13M13 6.8l5.2 5.2-5.2 5.2' }),
      ])
    }

    function copyText(text) {
      if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
      const input = document.createElement('textarea')
      input.value = text
      input.style.position = 'fixed'
      input.style.opacity = '0'
      document.body.appendChild(input)
      input.select()
      document.execCommand('copy')
      input.remove()
      return Promise.resolve()
    }

    async function apiRequest(suffix, init) {
      let response
      try {
        response = await fetch(API_PREFIX + suffix, init)
      } catch (error) {
        throw new Error(error && error.message ? error.message : 'network error')
      }
      const text = await response.text()
      let payload
      try { payload = text ? JSON.parse(text) : {} } catch { payload = undefined }
      if (!response.ok) {
        throw new Error(payload && typeof payload.error === 'string' ? payload.error : `HTTP ${response.status}`)
      }
      if (!payload || typeof payload !== 'object') throw new Error('invalid server response')
      return payload
    }

    function formatBytes(bytes) {
      if (!Number.isFinite(bytes) || bytes < 0) return ''
      if (bytes < 1024) return `${bytes} B`
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
      if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
      return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
    }

    function formatHostMemory(value) {
      const number = Number(value)
      if (!Number.isFinite(number) || number <= 0) return '—'
      return Number.isInteger(number) ? String(number) : number.toFixed(1)
    }

    function fileKey(file) {
      return `${file.name}:${file.size}:${file.lastModified}:${Math.random().toString(36).slice(2)}`
    }

    function addFilesToList(fileList, setter) {
      const files = Array.from(fileList || [])
      if (files.length === 0) return
      setter(previous => previous.concat(files.map(file => ({ key: fileKey(file), file }))))
    }

    function replaceSingleFile(fileList, setter) {
      const file = Array.from(fileList || [])[0]
      if (file) setter([{ key: fileKey(file), file }])
    }

    function Segmented({ name, value, onChange, options }) {
      return e('div', { className: 'jiyao-choice-group' }, options.map(option =>
        e('label', { className: 'jiyao-choice', key: option.value },
          e('input', {
            className: 'jiyao-choice-input',
            type: 'radio',
            name,
            value: option.value,
            checked: value === option.value,
            onChange: () => onChange(option.value),
          }),
          e('span', { className: 'jiyao-choice-pill' }, option.label),
        ),
      ))
    }

    function FileList({ items, onRemove, removeLabel }) {
      if (!items.length) return null
      return e('div', { className: 'jiyao-files' }, items.map(item =>
        e('div', { className: 'jiyao-file', key: item.key },
          e('span', { className: 'jiyao-file-icon' }, e(FileIcon)),
          e('span', { className: 'jiyao-file-name', title: item.file.name }, item.file.name),
          e('span', { className: 'jiyao-file-size' }, formatBytes(item.file.size)),
          e('button', {
            className: 'jiyao-file-remove',
            type: 'button',
            onClick: () => onRemove(item.key),
            'aria-label': `${removeLabel}: ${item.file.name}`,
          }, removeLabel),
        ),
      ))
    }

    function DropZone({ title, help, onFiles, multiple = true, accept, inputId, invalid = false, describedBy, disabled = false }) {
      const [dragging, setDragging] = useState(false)
      return e('label', {
        className: 'jiyao-drop',
        'aria-disabled': disabled ? true : undefined,
        onDragOver: (event) => { if (disabled) return; event.preventDefault(); setDragging(true) },
        onDragLeave: () => setDragging(false),
        onDrop: (event) => {
          event.preventDefault()
          setDragging(false)
          if (disabled) return
          const files = Array.from(event.dataTransfer?.files || [])
          if (multiple) onFiles(files)
          else if (files.length) onFiles(files.slice(0, 1))
        },
        style: dragging ? { borderColor: 'var(--dsw-alias-brand-primary)' } : undefined,
      },
        e('input', {
          id: inputId,
          className: 'jiyao-visually-hidden',
          type: 'file',
          multiple,
          accept,
          disabled,
          'aria-invalid': invalid ? true : undefined,
          'aria-describedby': describedBy,
          onChange: (event) => {
            const files = Array.from(event.target.files || [])
            if (multiple) onFiles(files)
            else if (files.length) onFiles(files.slice(0, 1))
            event.target.value = ''
          },
        }),
        e('span', { className: 'jiyao-drop-icon' }, e(FileIcon)),
        e('span', { className: 'jiyao-drop-copy' },
          e('span', { className: 'jiyao-drop-title' }, title),
          e('span', { className: 'jiyao-drop-help' }, help),
        ),
      )
    }

    function StatusPill({ status, label }) {
      const suffix = status === 'waiting' || status === 'incomplete' ? ' jiyao-status--waiting' : ' jiyao-status--error'
      return e('span', { className: `jiyao-status${suffix}`, 'aria-live': 'polite' }, label)
    }

    function makeTranslator(locale) {
      const snapshot = locale.getSnapshot()
      const bound = locale.bind(NS)
      const zh = String(snapshot?.active || '').toLowerCase().startsWith('zh')
      return (key, values) => {
        let text
        try { text = bound(key) } catch { text = key }
        if (typeof text !== 'string' || text === key) text = (zh ? ZH : EN)[key] ?? key
        if (values) {
          text = text.replace(/\{(\w+)\}/g, (_match, name) => {
            const value = values[name]
            return value === undefined ? `{${name}}` : String(value)
          })
        }
        return text
      }
    }

    function useTranslator(locale) {
      const [revision, setRevision] = useState(0)
      useEffect(() => locale.subscribe(() => setRevision(value => value + 1)), [locale])
      return useMemo(() => makeTranslator(locale), [locale, revision])
    }

    function modelChoiceFor(model, preferredEffort) {
      if (!model) return null
      const efforts = Array.isArray(model.reasoning?.efforts) ? model.reasoning.efforts : []
      const effortIds = new Set(efforts.map(effort => effort.id))
      const lowEffort = efforts.find(effort => String(effort.id).toLowerCase() === 'low')?.id
      const fallbackEffort = lowEffort || model.reasoning?.defaultEffort || ''
      let reasoningEffort = preferredEffort === undefined ? fallbackEffort : preferredEffort
      if (reasoningEffort && !effortIds.has(reasoningEffort)) reasoningEffort = fallbackEffort
      return { provider: model.provider, model: model.model, reasoningEffort: reasoningEffort || '' }
    }

    function modelKeyOf(choice) {
      return choice ? JSON.stringify([choice.provider, choice.model]) : ''
    }

    function formatCount(value) {
      try { return Number(value).toLocaleString() } catch { return String(value) }
    }

    function JiyaoWorkbench({ locale, sessions, SessionProvider, renderSlot }) {
      const t = useTranslator(locale)
      const [workspaceId, setWorkspaceId] = useState('')
      const [workspaces, setWorkspaces] = useState([])
      const [title, setTitle] = useState('')
      const [sourceFiles, setSourceFiles] = useState([])
      const [referenceFiles, setReferenceFiles] = useState([])
      const [summary, setSummary] = useState('with')
      const [multi, setMulti] = useState('merge')
      const [speaker, setSpeaker] = useState('yes')
      const [notes, setNotes] = useState('')
      const [busy, setBusy] = useState('')
      const [uploadDone, setUploadDone] = useState(0)
      const [formError, setFormError] = useState('')
      const [jobs, setJobs] = useState([])
      const [jobsLoading, setJobsLoading] = useState(true)
      const [jobsLoadError, setJobsLoadError] = useState('')
      const [jobActionError, setJobActionError] = useState('')
      const [startingId, setStartingId] = useState('')
      const [discardingId, setDiscardingId] = useState('')
      const [taskAction, setTaskAction] = useState(null)
      const [confirmJobAction, setConfirmJobAction] = useState(null)
      const [jobNotice, setJobNotice] = useState('')
      const [showArchived, setShowArchived] = useState(false)
      const [copied, setCopied] = useState(false)
      const [modelCatalog, setModelCatalog] = useState({ models: [], providers: [], defaultSelection: null, fetchedAt: 0, failures: [] })
      const [modelsLoading, setModelsLoading] = useState(true)
      const [modelsError, setModelsError] = useState('')
      const [modelChoice, setModelChoice] = useState(null)
      const [whisperScan, setWhisperScan] = useState(null)
      const [whisperScanning, setWhisperScanning] = useState(false)
      const [whisperScanError, setWhisperScanError] = useState('')
      const [whisperChoice, setWhisperChoice] = useState('')
      const [whisperModelCatalog, setWhisperModelCatalog] = useState(null)
      const [whisperModelsLoading, setWhisperModelsLoading] = useState(true)
      const [whisperModelsError, setWhisperModelsError] = useState('')
      const [whisperInstallModel, setWhisperInstallModel] = useState('')
      const [whisperInstall, setWhisperInstall] = useState(null)
      const [whisperInstallError, setWhisperInstallError] = useState('')
      const [whisperRuns, setWhisperRuns] = useState([])
      const [whisperReleasing, setWhisperReleasing] = useState('')
      const [activeSessionId, setActiveSessionId] = useState('')
      const [activeSessionReference, setActiveSessionReference] = useState(null)
      const [sessionOpenError, setSessionOpenError] = useState('')
      const jobsRequestSeq = useRef(0)
      const modelsRequestSeq = useRef(0)
      const whisperScanSeq = useRef(0)

      useEffect(() => {
        try {
          const saved = window.localStorage.getItem(WORKSPACE_KEY)
          if (saved) setWorkspaceId(saved)
        } catch { /* storage can be unavailable in sandboxed documents */ }
      }, [])

      useEffect(() => {
        if (!workspaceId) return
        try { window.localStorage.setItem(WORKSPACE_KEY, workspaceId) } catch { /* best effort */ }
      }, [workspaceId])

      useEffect(() => {
        try {
          const raw = window.localStorage.getItem(INSTALL_KEY)
          if (!raw) return
          const saved = JSON.parse(raw)
          if (saved && typeof saved.id === 'string' && typeof saved.state === 'string') setWhisperInstall(saved)
        } catch { /* ignore a damaged saved install notice */ }
      }, [])

      useEffect(() => {
        if (!whisperInstall) return
        try { window.localStorage.setItem(INSTALL_KEY, JSON.stringify(whisperInstall)) } catch { /* best effort */ }
      }, [whisperInstall])

      useEffect(() => {
        if (!activeSessionId || !sessions) {
          setActiveSessionReference(null)
          return undefined
        }
        let disposed = false
        let reference
        try {
          reference = sessions.retain(activeSessionId, {
            source: 'jiyaoEmbedded',
            facets: { conversation: true },
          })
          setActiveSessionReference(reference)
          setSessionOpenError('')
          Promise.resolve(reference.ready).catch(error => {
            if (!disposed) setSessionOpenError(error && error.message ? error.message : String(error))
          })
        } catch (error) {
          setActiveSessionReference(null)
          setSessionOpenError(error && error.message ? error.message : String(error))
        }
        return () => {
          disposed = true
          if (reference) reference.release()
        }
      }, [activeSessionId, sessions])

      useEffect(() => {
        if (!confirmJobAction) return undefined
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setConfirmJobAction(null)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [confirmJobAction])

      const loadJobs = React.useCallback(async (quiet) => {
        const requestSeq = ++jobsRequestSeq.current
        if (!quiet) setJobsLoading(true)
        try {
          const payload = await apiRequest('/jobs', { method: 'GET' })
          if (requestSeq === jobsRequestSeq.current) {
            setJobs(Array.isArray(payload.jobs) ? payload.jobs : [])
            setWhisperRuns(Array.isArray(payload.whisperRuns) ? payload.whisperRuns : [])
            if (Array.isArray(payload.workspaces)) {
              setWorkspaces(payload.workspaces)
              setWorkspaceId(current => current && !payload.workspaces.some(item => item.workspaceId === current) ? '' : current)
            }
            setJobsLoadError('')
          }
        } catch (error) {
          if (requestSeq === jobsRequestSeq.current) {
            setJobsLoadError(error && error.message ? error.message : String(error))
          }
        } finally {
          if (!quiet) setJobsLoading(false)
        }
      }, [])

      const loadModels = React.useCallback(async () => {
        const requestSeq = ++modelsRequestSeq.current
        setModelsLoading(true)
        try {
          const payload = await apiRequest('/models', { method: 'GET' })
          if (requestSeq !== modelsRequestSeq.current) return
          const models = Array.isArray(payload.models) ? payload.models : []
          setModelCatalog({
            models,
            providers: Array.isArray(payload.providers) ? payload.providers : [],
            defaultSelection: payload.defaultSelection || null,
            fetchedAt: Number(payload.fetchedAt) || Date.now(),
            failures: Array.isArray(payload.failures) ? payload.failures : [],
          })
          setModelsError('')
          setModelChoice(previous => {
            if (previous) {
              const existing = models.find(model => model.provider === previous.provider && model.model === previous.model)
              if (existing) {
                const effortIds = new Set((existing.reasoning?.efforts || []).map(effort => effort.id))
                if (!previous.reasoningEffort || effortIds.has(previous.reasoningEffort)) return previous
                return modelChoiceFor(existing)
              }
            }
            const preferred = payload.defaultSelection
              ? models.find(model => model.provider === payload.defaultSelection.provider && model.model === payload.defaultSelection.model)
              : null
            return modelChoiceFor(preferred || models[0] || null)
          })
        } catch (error) {
          if (requestSeq === modelsRequestSeq.current) {
            setModelsError(error && error.message ? error.message : String(error))
          }
        } finally {
          if (requestSeq === modelsRequestSeq.current) setModelsLoading(false)
        }
      }, [])

      const loadWhisperScan = React.useCallback(async () => {
        const requestSeq = ++whisperScanSeq.current
        setWhisperScanning(true)
        try {
          const payload = await apiRequest('/whisper/scan', { method: 'GET' })
          if (requestSeq !== whisperScanSeq.current) return
          setWhisperScan(payload)
          setWhisperScanError('')
          setWhisperChoice(previous => {
            const models = Array.isArray(payload.models) ? payload.models : []
            return previous && models.some(model => model.path === previous) ? previous : (models[0]?.path || '')
          })
        } catch (error) {
          if (requestSeq === whisperScanSeq.current) {
            setWhisperScanError(error && error.message ? error.message : String(error))
          }
        } finally {
          if (requestSeq === whisperScanSeq.current) setWhisperScanning(false)
        }
      }, [])

      const loadWhisperModels = React.useCallback(async () => {
        setWhisperModelsLoading(true)
        try {
          const payload = await apiRequest('/whisper/models', { method: 'GET' })
          setWhisperModelCatalog(payload)
          setWhisperModelsError('')
          setWhisperInstallModel(previous => (payload.models || []).some(model => model.id === previous)
            ? previous
            : (payload.recommended || (payload.models || [])[0]?.id || ''))
        } catch (error) {
          setWhisperModelsError(error && error.message ? error.message : String(error))
        } finally {
          setWhisperModelsLoading(false)
        }
      }, [])

      useEffect(() => {
        void loadJobs(false)
        const interval = window.setInterval(() => {
          if (document.visibilityState === 'visible') void loadJobs(true)
        }, 4000)
        const onFocus = () => { void loadJobs(true) }
        window.addEventListener('focus', onFocus)
        return () => {
          window.clearInterval(interval)
          window.removeEventListener('focus', onFocus)
        }
      }, [loadJobs])

      useEffect(() => {
        void loadModels()
      }, [loadModels])

      useEffect(() => {
        void loadWhisperScan()
      }, [loadWhisperScan])

      useEffect(() => {
        void loadWhisperModels()
      }, [loadWhisperModels])

      useEffect(() => {
        if (!whisperInstall || whisperInstall.state !== 'running') return undefined
        let cancelled = false
        let timer
        const tick = async () => {
          try {
            const payload = await apiRequest(`/whisper/install?id=${encodeURIComponent(whisperInstall.id)}`, { method: 'GET' })
            if (cancelled) return
            setWhisperInstall(payload.installation)
            if (payload.installation.state === 'running') timer = window.setTimeout(tick, 2000)
            else if (payload.installation.state === 'done') void loadWhisperScan()
          } catch (error) {
            if (cancelled) return
            const message = error && error.message ? error.message : String(error)
            if (message.includes('部署任务不存在或已过期')) {
              setWhisperInstall(null)
              try { window.localStorage.removeItem(INSTALL_KEY) } catch { /* best effort */ }
              return
            }
            setWhisperInstall(previous => previous ? { ...previous, state: 'error', error: message } : previous)
          }
        }
        timer = window.setTimeout(tick, 1500)
        return () => {
          cancelled = true
          window.clearTimeout(timer)
        }
      }, [whisperInstall?.id, whisperInstall?.state, loadWhisperScan])

      const handleCreate = async () => {
        if (busy || startingId || discardingId) return
        if (!workspaceId) {
          setFormError(t('error.workspace'))
          window.requestAnimationFrame(() => document.getElementById('jiyao-workspace')?.focus())
          return
        }
        if (!modelChoice) {
          setFormError(t('error.model'))
          window.requestAnimationFrame(() => document.getElementById('jiyao-model')?.focus())
          return
        }
        if (sourceFiles.length === 0) {
          setFormError(t('error.files'))
          window.requestAnimationFrame(() => document.getElementById('jiyao-source-files')?.focus())
          return
        }
        const uploads = sourceFiles.map((item, index) => ({
          id: `s-${index}`,
          kind: 'source',
          file: item.file,
          name: item.file.name,
          size: item.file.size,
        })).concat(referenceFiles.map((item, index) => ({
          id: `r-${index}`,
          kind: 'reference',
          file: item.file,
          name: item.file.name,
          size: item.file.size,
        })))
        const tooLarge = uploads.find(upload => upload.size > MAX_UPLOAD_BYTES)
        if (tooLarge) { setFormError(t('error.tooLarge', { name: tooLarge.name })); return }
        const empty = uploads.find(upload => upload.size === 0)
        if (empty) { setFormError(t('error.emptyFile', { name: empty.name })); return }
        setFormError('')
        setBusy('create')
        setUploadDone(0)
        let jobId = ''
        let uploadPhase = false
        try {
          const created = await apiRequest('/jobs', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              title,
              workspaceId,
              notes,
              options: { summary, multi, speaker, reference: referenceFiles.length ? 'provided' : 'none' },
              model: {
                provider: modelChoice.provider,
                model: modelChoice.model,
                ...(modelChoice.reasoningEffort ? { reasoningEffort: modelChoice.reasoningEffort } : {}),
              },
              whisperModelPath: whisperChoice || null,
              uploads: uploads.map(({ id, kind, name, size }) => ({ id, kind, name, size })),
            }),
          })
          jobId = created.job.id
          let done = 0
          for (const upload of uploads) {
            uploadPhase = true
            setBusy('upload')
            setUploadDone(done)
            const query = new URLSearchParams({ jobId, uploadId: upload.id })
            let response
            try {
              response = await fetch(`${API_PREFIX}/upload?${query.toString()}`, {
                method: 'POST',
                headers: { 'content-type': upload.file.type || 'application/octet-stream' },
                body: upload.file,
              })
            } catch (error) {
              throw new Error(t('error.uploadFile', {
                name: upload.name,
                message: error && error.message ? error.message : String(error),
              }))
            }
            let payload
            try { payload = await response.json() } catch { payload = undefined }
            if (!response.ok) {
              throw new Error(t('error.uploadFile', {
                name: upload.name,
                message: payload && payload.error ? payload.error : `HTTP ${response.status}`,
              }))
            }
            done += 1
            setUploadDone(done)
          }
          uploadPhase = false
          setBusy('start')
          const started = await apiRequest('/start', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jobId }),
          })
          await loadJobs(true)
          openSession(started.sessionId)
          // 任务已经创建并启动：清空本次材料，避免下一批上传继承旧文件。
          setTitle('')
          setSourceFiles([])
          setReferenceFiles([])
          setNotes('')
          setUploadDone(0)
          setFormError('')
        } catch (error) {
          const message = error && error.message ? error.message : String(error)
          if (jobId && uploadPhase) {
            try {
              await apiRequest('/jobs/discard', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ jobId }),
              })
            } catch { /* the incomplete draft remains discardable from the list */ }
            setFormError(message)
          } else {
            setFormError(t('error.network', { message }))
          }
          await loadJobs(true)
        } finally {
          setBusy('')
        }
      }

      const continueStart = async (jobId) => {
        if (startingId || busy || discardingId) return
        setStartingId(jobId)
        setJobActionError('')
        try {
          const started = await apiRequest('/start', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jobId }),
          })
          await loadJobs(true)
          openSession(started.sessionId)
        } catch (error) {
          setJobActionError(t('error.network', { message: error && error.message ? error.message : String(error) }))
          await loadJobs(true)
        } finally {
          setStartingId('')
        }
      }

      const discardDraft = async (jobId) => {
        if (busy || startingId || discardingId) return
        setDiscardingId(jobId)
        setJobActionError('')
        try {
          await apiRequest('/jobs/discard', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jobId }),
          })
          await loadJobs(true)
        } catch (error) {
          setJobActionError(t('error.network', { message: error && error.message ? error.message : String(error) }))
          await loadJobs(true)
        } finally {
          setDiscardingId('')
        }
      }

      const openSession = (sessionId) => {
        if (!sessionId) return
        setSessionOpenError('')
        setActiveSessionId(sessionId)
      }

      const askJobAction = (kind, job) => {
        setJobActionError('')
        setJobNotice('')
        setConfirmJobAction({ kind, jobId: job.id })
      }

      const runJobAction = async (kind, job) => {
        if (!job || taskAction) return
        setTaskAction({ jobId: job.id, kind })
        setJobActionError('')
        setJobNotice('')
        try {
          if (kind === 'archive') {
            await apiRequest('/jobs/archive', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ jobId: job.id, stopActivity: true }),
            })
            setJobNotice(t('job.archiveSuccess'))
          } else if (kind === 'unarchive') {
            await apiRequest('/jobs/unarchive', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ jobId: job.id }),
            })
            setJobNotice(t('job.unarchiveSuccess'))
          } else if (kind === 'delete') {
            const payload = await apiRequest('/jobs/delete', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ jobId: job.id }),
            })
            setJobNotice(payload.archiveWarning
              ? `${t('job.deleteSuccess')} ${payload.archiveWarning}`
              : t('job.deleteSuccess'))
          } else {
            return
          }
          await loadJobs(true)
        } catch (error) {
          setJobActionError(t('job.actionFailed', {
            message: error && error.message ? error.message : String(error),
          }))
          await loadJobs(true)
        } finally {
          setTaskAction(null)
        }
      }

      const copyCommand = async () => {
        try {
          await copyText('/jiyao-demo3-v2')
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1600)
        } catch { /* clipboard may be unavailable */ }
      }

      const busyLabel = busy === 'create'
        ? t('progress.create')
        : busy === 'upload'
          ? t('progress.upload', { done: Math.min(uploadDone + 1, sourceFiles.length + referenceFiles.length), total: sourceFiles.length + referenceFiles.length })
          : busy === 'start'
            ? t('progress.start')
            : ''

      const timeFormat = useMemo(() => {
        try { return new Intl.DateTimeFormat(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }
        catch { return null }
      }, [])

      const formatJobTime = (value) => {
        try { return timeFormat ? timeFormat.format(new Date(value)) : new Date(value).toLocaleString() }
        catch { return '' }
      }

      const modelGroups = useMemo(() => {
        const groups = new Map()
        for (const model of modelCatalog.models || []) {
          if (!groups.has(model.provider)) groups.set(model.provider, { id: model.provider, name: model.providerName || model.provider, models: [] })
          groups.get(model.provider).models.push(model)
        }
        return Array.from(groups.values())
      }, [modelCatalog.models])
      const selectedModel = useMemo(
        () => modelChoice
          ? (modelCatalog.models || []).find(model => model.provider === modelChoice.provider && model.model === modelChoice.model) || null
          : null,
        [modelCatalog.models, modelChoice],
      )
      const reasoningOptions = selectedModel?.reasoning?.efforts || []
      const defaultEffortInfo = reasoningOptions.find(effort => effort.id === selectedModel?.reasoning?.defaultEffort)
      const defaultReasoningLabel = defaultEffortInfo
        ? t('field.reasoningDefaultNamed', { name: defaultEffortInfo.name })
        : t('field.reasoningDefault')
      const whisperModels = Array.isArray(whisperScan?.models) ? whisperScan.models : []
      const whisperCoverage = whisperScan?.coverage || null
      const whisperRecommendation = whisperModelCatalog
      const whisperCandidates = Array.isArray(whisperRecommendation?.models) ? whisperRecommendation.models : []
      const whisperHost = whisperRecommendation?.host || null
      const archivedJobCount = jobs.filter(job => job.archived).length
      const visibleJobs = jobs
        .filter(job => showArchived || !job.archived)
        .slice()
        .sort((left, right) => Number(Boolean(left.archived)) - Number(Boolean(right.archived))
          || (right.createdAt || 0) - (left.createdAt || 0))
      const confirmJob = confirmJobAction ? jobs.find(job => job.id === confirmJobAction.jobId) : null

      const selectModel = (event) => {
        let parsed
        try { parsed = JSON.parse(event.target.value) } catch { return }
        if (!Array.isArray(parsed)) return
        const model = (modelCatalog.models || []).find(item => item.provider === parsed[0] && item.model === parsed[1])
        if (model) setModelChoice(modelChoiceFor(model))
        setFormError('')
      }

      const selectReasoning = (event) => {
        const value = event.target.value
        setModelChoice(previous => previous ? { ...previous, reasoningEffort: value } : previous)
        setFormError('')
      }

      const installWhisper = async () => {
        if (whisperInstall?.state === 'running') return
        if (!workspaceId) {
          setWhisperInstallError(t('whisper.installNeedsWorkspace'))
          return
        }
        setWhisperInstallError('')
        try {
          const payload = await apiRequest('/whisper/install', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ workspaceId, ...(whisperInstallModel ? { modelId: whisperInstallModel } : {}) }),
          })
          setWhisperInstall(payload.installation)
        } catch (error) {
          setWhisperInstallError(t('whisper.installFailed', {
            message: error && error.message ? error.message : String(error),
          }))
        }
      }

      const releaseWhisperRun = async (run) => {
        if (whisperReleasing) return
        setWhisperReleasing(run.sessionId || `pid:${run.pid}`)
        setJobActionError('')
        setJobNotice('')
        try {
          const payload = await apiRequest('/whisper/release', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId: run.sessionId || null, pid: run.pid }),
          })
          if (payload.released > 0) {
            setJobNotice(t('whisper.releaseSuccess', { ms: Number(payload.durationMs) || 0 }))
          } else {
            setJobNotice(t('whisper.releaseNone'))
          }
          await loadJobs(true)
        } catch (error) {
          setJobActionError(t('whisper.releaseFailed', {
            message: error && error.message ? error.message : String(error),
          }))
          await loadJobs(true)
        } finally {
          setWhisperReleasing('')
        }
      }

      if (activeSessionId) {
        const activeReference = activeSessionReference && activeSessionReference.sessionId === activeSessionId
          ? activeSessionReference
          : null
        const activeJob = jobs.find(job => job.sessionId === activeSessionId)
        return e('div', { className: 'jiyao-page jiyao-session-page' },
          e('style', null, CSS),
          e('main', { className: 'jiyao-session-shell' },
            e('div', { className: 'jiyao-session-topbar' },
              e('button', {
                type: 'button',
                className: 'jiyao-btn',
                onClick: () => {
                  setActiveSessionId('')
                  setSessionOpenError('')
                },
              }, t('session.back')),
              e('div', { className: 'jiyao-session-heading' },
                e('h1', { className: 'jiyao-session-title' }, activeJob?.title || t('session.title')),
              ),
            ),
            sessionOpenError
              ? e('div', { className: 'jiyao-alert', role: 'alert' }, t('session.openFailed', { message: sessionOpenError }))
              : null,
            e('div', { className: 'jiyao-session-embed' },
              activeReference && SessionProvider && renderSlot
                ? e(SessionProvider, { session: activeReference }, renderSlot('jiyao-demo3-v2.session', {}))
                : e('div', { className: 'jiyao-empty' }, t('session.opening')),
            ),
          ),
        )
      }

      return e('div', { className: 'jiyao-page' },
        e('style', null, CSS),
        e('main', { className: 'jiyao-inner' },
          e('header', { className: 'jiyao-hero' },
            e('div', { className: 'jiyao-hero-icon' }, e(PageGlyph, { size: 28 })),
            e('div', { className: 'jiyao-hero-copy' },
              e('h1', { className: 'jiyao-title' }, t('page.title')),
              e('p', { className: 'jiyao-subtitle' }, t('page.subtitle')),
              e('div', { className: 'jiyao-hero-note' },
                e('code', { className: 'jiyao-code' }, '/jiyao-demo3-v2'),
                e('button', {
                  type: 'button',
                  className: 'jiyao-file-remove',
                  onClick: copyCommand,
                }, copied ? t('action.copied') : t('action.copyCommand')),
              ),
            ),
          ),

          e('section', { className: 'jiyao-card', 'aria-labelledby': 'jiyao-new-title' },
            e('div', { className: 'jiyao-section-head' },
              e('div', null,
                e('h2', { className: 'jiyao-section-title', id: 'jiyao-new-title' }, t('section.new')),
              ),
            ),
            e('fieldset', { className: 'jiyao-form', disabled: Boolean(busy), 'aria-busy': busy ? 'true' : undefined },
              e('legend', { className: 'jiyao-visually-hidden' }, t('section.new')),
              e('div', { className: 'jiyao-form-block' },
                e('h3', { className: 'jiyao-group-title' }, t('group.task')),
                e('div', { className: 'jiyao-field' },
                  e('label', { className: 'jiyao-label', htmlFor: 'jiyao-workspace' }, t('field.workspace')),
                e('select', {
                  id: 'jiyao-workspace',
                  className: 'jiyao-input jiyao-select',
                  value: workspaceId,
                  onChange: event => {
                    setWorkspaceId(event.target.value)
                    setFormError('')
                    setWhisperInstallError('')
                  },
                  disabled: workspaces.length === 0,
                  'aria-invalid': formError === t('error.workspace') ? true : undefined,
                  'aria-describedby': formError === t('error.workspace') ? 'jiyao-form-error' : undefined,
                },
                  e('option', { value: '' }, t('field.workspacePlaceholder')),
                  workspaces.map(item => e('option', { key: item.workspaceId, value: item.workspaceId }, `${item.title} — ${item.path}`)),
                ),
                workspaces.length ? null : e('p', { className: 'jiyao-help' }, t('field.workspaceEmpty')),
              ),

              e('div', { className: 'jiyao-field' },
                e('label', { className: 'jiyao-label', htmlFor: 'jiyao-title' },
                  t('field.title'),
                  e('span', { className: 'jiyao-label-optional' }, t('field.titleOptional')),
                ),
                e('input', {
                  id: 'jiyao-title',
                  className: 'jiyao-input',
                  value: title,
                  onChange: event => { setTitle(event.target.value); setFormError('') },
                  maxLength: 80,
                }),
                ),
              ),

              e('div', { className: 'jiyao-form-block' },
                e('h3', { className: 'jiyao-group-title' }, t('group.model')),
                e('div', { className: 'jiyao-grid-two' },
                  e('div', { className: 'jiyao-field', 'aria-busy': modelsLoading ? 'true' : undefined },
                  e('label', { className: 'jiyao-label', htmlFor: 'jiyao-model' }, t('field.model')),
                  e('select', {
                    id: 'jiyao-model',
                    className: 'jiyao-input jiyao-select',
                    value: modelChoice ? modelKeyOf(modelChoice) : '',
                    onChange: selectModel,
                    disabled: modelsLoading || (modelCatalog.models || []).length === 0,
                    'aria-invalid': formError === t('error.model') ? true : undefined,
                    'aria-describedby': formError === t('error.model') ? 'jiyao-form-error' : undefined,
                  },
                    e('option', { value: '', disabled: true },
                      modelsLoading
                        ? t('field.modelLoading')
                        : (modelCatalog.models || []).length ? t('field.modelPlaceholder') : t('field.modelEmpty'),
                    ),
                    modelGroups.map(group => e('optgroup', { key: group.id, label: group.name },
                      group.models.map(model => e('option', {
                        key: `${model.provider}:${model.model}`,
                        value: modelKeyOf(model),
                      }, model.name)),
                    )),
                  ),
                  e('button', {
                    type: 'button',
                    className: 'jiyao-link-btn jiyao-model-refresh',
                    onClick: () => { void loadModels() },
                    disabled: modelsLoading,
                    'aria-busy': modelsLoading ? 'true' : undefined,
                  }, modelsLoading ? t('field.modelLoading') : t('action.refreshModels')),
                  modelsError
                    ? e('div', { className: 'jiyao-alert', role: 'alert' }, t('field.modelFailed', { message: modelsError }))
                    : null,
                  (modelCatalog.failures || []).length
                    ? e('p', { className: 'jiyao-help' }, t('field.modelPartial', { count: modelCatalog.failures.length }))
                    : null,
                ),
                e('div', { className: 'jiyao-field' },
                  e('label', { className: 'jiyao-label', htmlFor: 'jiyao-reasoning' }, t('field.reasoning')),
                  e('select', {
                    id: 'jiyao-reasoning',
                    className: 'jiyao-input jiyao-select',
                    value: modelChoice?.reasoningEffort || '',
                    onChange: selectReasoning,
                    disabled: !selectedModel || reasoningOptions.length === 0,
                  },
                    e('option', { value: '' }, reasoningOptions.length === 0 ? t('field.reasoningUnavailable') : defaultReasoningLabel),
                    reasoningOptions.map(effort => e('option', { key: effort.id, value: effort.id }, effort.name)),
                  ),
                ),
                ),
              ),

              e('div', { className: 'jiyao-form-block' },
                e('h3', { className: 'jiyao-group-title' }, t('group.materials')),
                e('div', { className: 'jiyao-field' },
                e(DropZone, {
                  title: t('drop.title'),
                  help: t('field.materialsHint'),
                  inputId: 'jiyao-source-files',
                  accept: SOURCE_ACCEPT,
                  disabled: Boolean(busy),
                  invalid: sourceFiles.length === 0 && formError === t('error.files'),
                  describedBy: formError === t('error.files') ? 'jiyao-form-error' : undefined,
                  onFiles: (files) => {
                    addFilesToList(files, setSourceFiles)
                    setFormError('')
                  },
                }),
                e(FileList, {
                  items: sourceFiles,
                  removeLabel: t('file.remove'),
                  onRemove: (key) => {
                    setSourceFiles(previous => previous.filter(item => item.key !== key))
                    setFormError('')
                  },
                }),
                ),
              ),

              e('details', { className: 'jiyao-options' },
                e('summary', { className: 'jiyao-options-summary jiyao-group-title' }, t('group.options')),
                e('div', { className: 'jiyao-grid-two' },
                  e('fieldset', { className: 'jiyao-fieldset' },
                    e('legend', { className: 'jiyao-legend' }, t('field.summary')),
                    e(Segmented, {
                      name: 'jiyao-summary',
                      value: summary,
                      onChange: value => { setSummary(value); setFormError('') },
                      options: [
                        { value: 'ask', label: t('summary.ask') },
                        { value: 'none', label: t('summary.none') },
                        { value: 'with', label: t('summary.with') },
                      ],
                    }),
                  ),
                  e('fieldset', { className: 'jiyao-fieldset' },
                    e('legend', { className: 'jiyao-legend' }, t('field.multi')),
                    e(Segmented, {
                      name: 'jiyao-multi',
                      value: multi,
                      onChange: value => { setMulti(value); setFormError('') },
                      options: [
                        { value: 'ask', label: t('multi.ask') },
                        { value: 'split', label: t('multi.split') },
                        { value: 'merge', label: t('multi.merge') },
                        { value: 'single', label: t('multi.single') },
                      ],
                    }),
                  ),
                  e('fieldset', { className: 'jiyao-fieldset' },
                    e('legend', { className: 'jiyao-legend' }, t('field.speaker')),
                    e(Segmented, {
                      name: 'jiyao-speaker',
                      value: speaker,
                      onChange: value => { setSpeaker(value); setFormError('') },
                      options: [
                        { value: 'ask', label: t('speaker.ask') },
                        { value: 'yes', label: t('speaker.yes') },
                        { value: 'no', label: t('speaker.no') },
                      ],
                    }),
                  ),
                  e('fieldset', { className: 'jiyao-fieldset' },
                    e('legend', { className: 'jiyao-legend' }, t('section.reference')),
                    e(DropZone, {
                      title: t('drop.referenceTitle'),
                      help: t('reference.help'),
                      multiple: false,
                      accept: REFERENCE_ACCEPT,
                      inputId: 'jiyao-reference-files',
                      disabled: Boolean(busy),
                      onFiles: (files) => {
                        replaceSingleFile(files, setReferenceFiles)
                        setFormError('')
                      },
                    }),
                    e(FileList, {
                      items: referenceFiles,
                      removeLabel: t('file.remove'),
                      onRemove: (key) => {
                        setReferenceFiles(previous => previous.filter(item => item.key !== key))
                        setFormError('')
                      },
                    }),
                  ),
                ),
              ),

              e('div', { className: 'jiyao-form-block' },
                e('div', { className: 'jiyao-field' },
                  e('label', { className: 'jiyao-label', htmlFor: 'jiyao-notes' }, t('field.notes')),
                e('textarea', {
                  id: 'jiyao-notes',
                  className: 'jiyao-textarea',
                  value: notes,
                  onChange: event => { setNotes(event.target.value); setFormError('') },
                  placeholder: t('field.notesPlaceholder'),
                  maxLength: 4000,
                }),
                ),
              ),

              formError ? e('div', { id: 'jiyao-form-error', className: 'jiyao-alert', role: 'alert' }, formError) : null,
              e('div', { className: 'jiyao-submit-row' },
                e('div', { className: 'jiyao-submit-note', role: 'status' },
                  busy ? busyLabel : '',
                ),
                e('button', {
                  type: 'button',
                  className: 'jiyao-btn jiyao-btn-primary jiyao-btn-large',
                  disabled: Boolean(busy),
                  onClick: handleCreate,
                }, busy ? t('action.working') : t('action.create'), e(ArrowIcon)),
              ),
            ),
          ),

          e('section', { className: 'jiyao-card jiyao-whisper-section', 'aria-labelledby': 'jiyao-whisper-title' },
            e('div', { className: 'jiyao-section-head' },
              e('div', null,
                e('h2', { className: 'jiyao-section-title', id: 'jiyao-whisper-title' }, t('whisper.title')),
              ),
              e('button', {
                type: 'button',
                className: 'jiyao-btn',
                onClick: () => { void loadWhisperScan() },
                disabled: whisperScanning || Boolean(busy),
              }, whisperScanning ? t('whisper.scanningShort') : t('whisper.rescan')),
            ),
            whisperScanError
              ? e('div', { className: 'jiyao-alert', role: 'alert' }, t('whisper.scanFailed', { message: whisperScanError }))
              : null,
            whisperScanning && !whisperScan
              ? e('div', { className: 'jiyao-whisper-scanning', role: 'status' }, t('whisper.scanning'))
              : whisperScan
                ? e(React.Fragment, null,
                    e('div', { className: 'jiyao-whisper-summary', role: 'status' },
                      e('strong', null, whisperModels.length ? t('whisper.found', { n: whisperModels.length }) : t('whisper.none')),
                      whisperCoverage
                        ? e('span', { className: 'jiyao-whisper-stats' },
                            t('whisper.summary', {
                              dirs: formatCount(whisperCoverage.directoriesVisited || 0),
                              seconds: ((whisperScan.durationMs || 0) / 1000).toFixed(1),
                            }),
                          )
                        : null,
                    ),
                    whisperCoverage?.truncated ? e('p', { className: 'jiyao-help' }, t('whisper.truncated')) : null,
                    whisperModels.length
                      ? e('div', { className: 'jiyao-whisper-list', role: 'radiogroup', 'aria-label': t('whisper.title') }, whisperModels.map(model => {
                          const selected = whisperChoice === model.path
                          return e('label', {
                            key: model.id,
                            className: `jiyao-whisper-row${selected ? ' jiyao-whisper-row--selected' : ''}`,
                          },
                            e('input', {
                              type: 'radio',
                              name: 'jiyao-whisper-model',
                              value: model.path,
                              checked: selected,
                              disabled: Boolean(busy),
                              onChange: () => { setWhisperChoice(model.path); setWhisperInstallError('') },
                            }),
                            e('span', { className: 'jiyao-whisper-copy' },
                              e('span', { className: 'jiyao-whisper-name' },
                                `${model.name}${selected ? ` · ${t('whisper.selected')}` : ''}`,
                              ),
                              e('span', { className: 'jiyao-whisper-path' }, model.path),
                              e('span', { className: 'jiyao-whisper-meta' },
                                formatBytes(model.sizeBytes) + (model.relativeToWorkspace ? ` · ${model.relativeToWorkspace}` : ''),
                              ),
                            ),
                          )
                        }))
                      : null,
                  )
                : null,
            e('div', { className: 'jiyao-whisper-install' },
              e('div', { className: 'jiyao-whisper-install-head' },
                e('div', null,
                  e('h3', { className: 'jiyao-whisper-install-title' }, t('whisper.installTitle')),
                  e('p', { className: 'jiyao-help' }, t('whisper.installDesc')),
                ),
                e('button', {
                  type: 'button',
                  className: 'jiyao-btn',
                  onClick: () => { void installWhisper() },
                  disabled: whisperInstall?.state === 'running' || !workspaceId || Boolean(busy) || whisperModelsLoading,
                }, whisperInstall?.state === 'running'
                  ? t('whisper.installing')
                  : whisperInstall?.state === 'done' ? t('whisper.installAgain') : t('whisper.install')),
              ),
              whisperModelsLoading
                ? e('div', { className: 'jiyao-whisper-scanning', role: 'status' }, t('whisper.modelsLoading'))
                : whisperModelsError
                  ? e('div', { className: 'jiyao-alert', role: 'alert' }, t('whisper.modelsFailed', { message: whisperModelsError }))
                  : whisperCandidates.length
                    ? e('details', { className: 'jiyao-install-details' },
                        e('summary', { className: 'jiyao-install-summary' },
                          e('span', { className: 'jiyao-install-summary-title' }, t('whisper.modelChoiceTitle')),
                          e('span', { className: 'jiyao-install-summary-model' },
                            `${whisperInstallModel || whisperRecommendation?.recommended || ''}${whisperCandidates.find(model => model.id === whisperInstallModel)?.recommended ? ` · ${t('whisper.recommended')}` : ''}`,
                          ),
                        ),
                        e('div', { className: 'jiyao-install-details-body' },
                          e('div', { className: 'jiyao-fit' },
                            whisperHost
                              ? e('span', { className: 'jiyao-fit-host' },
                                  whisperHost.gpuCores > 0
                                    ? t('whisper.hostMeta', { chip: whisperHost.chip, gpu: whisperHost.gpuCores, memory: formatHostMemory(whisperHost.memoryGb) })
                                    : t('whisper.hostMetaNoGpu', { chip: whisperHost.chip, memory: formatHostMemory(whisperHost.memoryGb) }),
                                )
                              : null,
                            whisperRecommendation?.reasonKey
                              ? e('p', { className: 'jiyao-fit-reason', id: 'jiyao-whisper-fit-reason' },
                                  t(whisperRecommendation.reasonKey, whisperRecommendation.reasonParams || {}),
                                )
                              : null,
                          ),
                          e('div', {
                            className: 'jiyao-install-models',
                            role: 'radiogroup',
                            'aria-label': t('whisper.installModelAria'),
                            'aria-describedby': whisperRecommendation?.reasonKey ? 'jiyao-whisper-fit-reason' : undefined,
                          }, whisperCandidates.map(model => {
                            const selected = whisperInstallModel === model.id
                            return e('label', {
                              key: model.id,
                              className: `jiyao-install-model${selected ? ' jiyao-install-model--selected' : ''}`,
                            },
                              e('input', {
                                type: 'radio',
                                name: 'jiyao-install-model',
                                value: model.id,
                                checked: selected,
                                disabled: whisperInstall?.state === 'running' || Boolean(busy),
                                onChange: () => { setWhisperInstallModel(model.id); setWhisperInstallError('') },
                              }),
                              e('span', { className: 'jiyao-install-model-copy' },
                                e('span', { className: 'jiyao-install-model-name' },
                                  model.id,
                                  model.recommended ? e('span', { className: 'jiyao-fit-tag' }, t('whisper.recommended')) : null,
                                ),
                                e('span', { className: 'jiyao-install-model-meta' }, `${formatBytes(model.sizeBytes)} · ${model.params}`),
                                e('span', { className: 'jiyao-install-model-note' }, t(`whisper.model.${model.id}`)),
                              ),
                            )
                          })),
                        ),
                      )
                    : null,
              whisperInstallError
                ? e('div', { className: 'jiyao-alert', role: 'alert' }, whisperInstallError)
                : null,
              whisperInstall
                ? e('div', { className: 'jiyao-whisper-install-status', role: 'status' },
                    e('div', null,
                      whisperInstall.state === 'running'
                        ? t('whisper.installRunning')
                        : whisperInstall.state === 'done'
                          ? t('whisper.installDone')
                          : t('whisper.installFailed', { message: whisperInstall.error || '' }),
                    ),
                    whisperInstall.workspaceTitle
                      ? e('div', { className: 'jiyao-help' }, t('whisper.installTarget', { title: whisperInstall.workspaceTitle }))
                      : null,
                    whisperInstall.modelId
                      ? e('div', { className: 'jiyao-help' }, t('whisper.installModelLine', { model: whisperInstall.modelId }))
                      : null,
                  )
                : null,
              whisperInstall && (whisperInstall.logTail || whisperInstall.state === 'error')
                ? e('pre', {
                    className: 'jiyao-install-log',
                    'aria-label': t('whisper.installLog'),
                  }, whisperInstall.logTail || '')
                : null,
            ),
          ),

          whisperRuns.length
            ? e('section', {
                className: 'jiyao-whisper-active',
                'aria-labelledby': 'jiyao-whisper-active-title',
                'aria-live': 'polite',
              },
                e('div', { className: 'jiyao-whisper-active-head' },
                  e('h2', { className: 'jiyao-whisper-active-title', id: 'jiyao-whisper-active-title' }, t('whisper.activeTitle')),
                ),
                whisperRuns.map(run => {
                  const key = run.sessionId || `pid:${run.pid}`
                  const percent = Number.isFinite(run.progress)
                    ? Math.max(0, Math.min(100, Math.round(run.progress * 100)))
                    : 0
                  const meta = run.phase === 'queued'
                    ? t('whisper.queueMeta', {
                        audio: run.audioName || '—',
                        pid: run.pid,
                        position: run.queuePosition || 1,
                        total: run.queueLength || 1,
                      })
                    : t('whisper.runMeta', {
                        audio: run.audioName || '—',
                        pid: run.pid,
                        device: run.device || '—',
                        computeType: run.computeType || '—',
                        percent,
                        segments: run.segments || 0,
                      })
                  return e('div', { className: 'jiyao-whisper-run', key },
                    e('div', { className: 'jiyao-whisper-run-meta' }, meta),
                    e('button', {
                      type: 'button',
                      className: 'jiyao-btn jiyao-btn-danger',
                      disabled: Boolean(whisperReleasing),
                      onClick: () => { void releaseWhisperRun(run) },
                    }, whisperReleasing === key ? t('whisper.releasing') : t('whisper.release')),
                  )
                }),
              )
            : null,

          e('section', { className: 'jiyao-jobs-section', 'aria-labelledby': 'jiyao-jobs-title' },
            e('div', { className: 'jiyao-section-heading' },
              e('div', null,
                e('h2', { className: 'jiyao-section-title', id: 'jiyao-jobs-title' }, t('section.jobs')),
              ),
              e('div', { className: 'jiyao-jobs-actions' },
                archivedJobCount > 0
                  ? e('button', {
                      type: 'button',
                      className: 'jiyao-link-btn',
                      'aria-pressed': showArchived,
                      disabled: Boolean(busy),
                      onClick: () => setShowArchived(value => !value),
                    }, showArchived ? t('jobs.hideArchived') : t('jobs.showArchived', { n: archivedJobCount }))
                  : null,
                e('span', { className: 'jiyao-count', 'aria-live': 'polite' }, t('jobs.count', { n: jobs.length })),
                e('button', {
                  type: 'button',
                  className: 'jiyao-btn',
                  onClick: () => { void loadJobs(false) },
                  disabled: jobsLoading || Boolean(busy) || Boolean(startingId) || Boolean(discardingId) || Boolean(taskAction),
                }, t('jobs.refresh')),
              ),
            ),
            jobsLoadError ? e('div', { className: 'jiyao-alert', role: 'alert' }, t('jobs.loadFailed', { message: jobsLoadError })) : null,
            jobActionError ? e('div', { className: 'jiyao-alert', role: 'alert' }, jobActionError) : null,
            jobNotice ? e('div', { className: 'jiyao-alert jiyao-alert-info', role: 'status' }, jobNotice) : null,
            jobsLoading && jobs.length === 0
              ? e('div', { className: 'jiyao-empty' }, t('jobs.loading'))
              : jobsLoadError && jobs.length === 0
                ? null
                : visibleJobs.length === 0
                  ? e('div', { className: 'jiyao-empty' }, jobs.length === 0 ? t('jobs.empty') : t('jobs.archivedEmpty'))
                  : e('div', { className: 'jiyao-job-list' }, visibleJobs.map(job => {
                    const status = job.status || 'unknown'
                    const sourceCount = job.inputs.filter(input => input.kind === 'source').length
                    const canOpen = Boolean(job.sessionId) && !job.archived
                    const attention = status === 'waiting' || status === 'incomplete' || status === 'error' || status === 'unknown'
                    const canContinue = Boolean(job.uploadComplete) && (!job.sessionId || status === 'error') && !job.archived
                    const actionsLocked = Boolean(busy) || Boolean(startingId) || Boolean(discardingId) || Boolean(taskAction)
                    const thisTaskAction = taskAction && taskAction.jobId === job.id ? taskAction.kind : ''
                    return e('article', { className: `jiyao-job${job.archived ? ' jiyao-job--archived' : ''}`, key: job.id },
                      e('div', { className: 'jiyao-job-head' },
                        e('h3', { className: 'jiyao-job-title' },
                          canOpen
                            ? e('button', {
                                type: 'button',
                                className: 'jiyao-job-open',
                                disabled: actionsLocked,
                                onClick: () => openSession(job.sessionId),
                              }, job.title)
                            : job.title,
                        ),
                        attention
                          ? e('div', { className: 'jiyao-job-badges' },
                              e(StatusPill, { status, label: t(`status.${status}`) }),
                            )
                          : null,
                      ),
                      e('div', { className: 'jiyao-job-meta' },
                        e('span', null, t('job.createdAt', { time: formatJobTime(job.createdAt) })),
                        e('span', null, sourceCount ? t('job.filesCount', { n: sourceCount }) : t('job.noFiles')),
                      ),
                      job.workspaceMissing
                        ? e('p', { className: 'jiyao-job-warning' }, t('job.workspaceMissing'))
                        : null,
                      e('details', { className: 'jiyao-job-location' },
                        e('summary', null, t('job.dirLabel')),
                        e('div', { className: 'jiyao-job-path' }, job.dir),
                      ),
                      job.deliverables && job.deliverables.length
                        ? e('div', { className: 'jiyao-deliverables' },
                            e('span', { className: 'jiyao-deliverables-label' }, t('job.deliverables')),
                            job.deliverables.map(file => {
                              const query = new URLSearchParams({ jobId: job.id, path: file.name })
                              return e('a', {
                                className: 'jiyao-download',
                                key: file.name,
                                href: `${API_PREFIX}/download?${query.toString()}`,
                                download: pathBasename(file.name),
                              }, `${pathBasename(file.name)} · ${formatBytes(file.size)}`)
                            }),
                          )
                        : null,
                      job.promptError ? e('p', { className: 'jiyao-job-error' }, job.promptError) : null,
                      job.whisperRelease
                        ? e('p', { className: 'jiyao-job-released', role: 'status' },
                            t('job.whisperReleased', {
                              time: formatJobTime(job.whisperRelease.at),
                              pids: Array.isArray(job.whisperRelease.pids) ? job.whisperRelease.pids.join(', ') : '',
                            }),
                          )
                        : null,
                      e('div', { className: 'jiyao-job-actions' },
                        canOpen
                          ? e('button', {
                              type: 'button',
                              className: 'jiyao-btn jiyao-btn-open',
                              disabled: actionsLocked,
                              onClick: () => openSession(job.sessionId),
                            }, e(ArrowIcon), t('action.openSession'))
                          : null,
                        canContinue
                          ? e('button', {
                              type: 'button',
                              className: 'jiyao-btn',
                              disabled: actionsLocked,
                              onClick: () => continueStart(job.id),
                            }, startingId === job.id ? t('action.working') : t('action.continueStart'))
                          : null,
                        !job.sessionId
                          ? e('button', {
                              type: 'button',
                              className: 'jiyao-btn',
                              disabled: actionsLocked,
                              onClick: () => discardDraft(job.id),
                            }, discardingId === job.id ? t('action.working') : t('action.discardDraft'))
                          : null,
                        job.sessionId
                          ? e('div', { className: 'jiyao-job-manage' },
                              job.archived
                                ? e('button', {
                                    type: 'button',
                                    className: 'jiyao-btn',
                                    disabled: actionsLocked,
                                    onClick: () => { void runJobAction('unarchive', job) },
                                  }, thisTaskAction === 'unarchive' ? t('job.unarchiving') : t('job.unarchive'))
                                : e('button', {
                                    type: 'button',
                                    className: 'jiyao-btn',
                                    disabled: actionsLocked,
                                    onClick: () => askJobAction('archive', job),
                                  }, thisTaskAction === 'archive' ? t('job.archiving') : t('job.archive')),
                              e('button', {
                                type: 'button',
                                className: 'jiyao-btn jiyao-btn-danger',
                                disabled: actionsLocked,
                                onClick: () => askJobAction('delete', job),
                              }, thisTaskAction === 'delete' ? t('job.deleting') : t('job.delete')),
                            )
                          : null,
                      ),
                    )
                  })),
          ),
          confirmJob
            ? e('div', {
                className: 'jiyao-dialog-backdrop',
                onMouseDown: (event) => {
                  if (event.target === event.currentTarget) setConfirmJobAction(null)
                },
              },
                e('div', {
                  className: 'jiyao-dialog',
                  role: 'dialog',
                  'aria-modal': 'true',
                  'aria-labelledby': 'jiyao-job-dialog-title',
                  'aria-describedby': 'jiyao-job-dialog-body',
                },
                  e('h2', { className: 'jiyao-dialog-title', id: 'jiyao-job-dialog-title' },
                    confirmJobAction.kind === 'delete' ? t('job.deleteTitle') : t('job.archiveTitle')),
                  e('p', { className: 'jiyao-dialog-body', id: 'jiyao-job-dialog-body' },
                    confirmJobAction.kind === 'delete'
                      ? t('job.deleteBody', { title: confirmJob.title })
                      : t('job.archiveBody', { title: confirmJob.title })),
                  e('p', { className: 'jiyao-help' },
                    confirmJobAction.kind === 'delete' ? t('job.deleteHint') : t('job.archiveHint')),
                  e('div', { className: 'jiyao-dialog-actions' },
                    e('button', {
                      type: 'button',
                      className: 'jiyao-btn',
                      autoFocus: true,
                      onClick: () => setConfirmJobAction(null),
                    }, t('action.cancel')),
                    e('button', {
                      type: 'button',
                      className: confirmJobAction.kind === 'delete' ? 'jiyao-btn jiyao-btn-danger' : 'jiyao-btn jiyao-btn-primary',
                      onClick: () => {
                        const action = confirmJobAction
                        setConfirmJobAction(null)
                        void runJobAction(action.kind, confirmJob)
                      },
                    }, confirmJobAction.kind === 'delete' ? t('job.deleteAction') : t('job.archiveAction')),
                  ),
                ),
              )
            : null,
        ),
      )
    }

    function pathBasename(name) {
      const normalized = String(name || '').replaceAll('\\', '/')
      const parts = normalized.split('/')
      return parts[parts.length - 1] || normalized
    }

    class JiyaoErrorBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error, info) {
        try { console.error('[dsh-jiyao-demo3-v2] workbench render failed', error, info) } catch { /* logging is best effort */ }
      }

      render() {
        if (!this.state.error) return this.props.children
        const detail = this.state.error?.stack || this.state.error?.message || String(this.state.error)
        return e('div', { className: 'jiyao-page' },
          e('style', null, CSS),
          e('main', { className: 'jiyao-inner' },
            e('div', { className: 'jiyao-alert', role: 'alert' },
              e('div', null,
                e('strong', null, '工作台渲染失败'),
                e('pre', {
                  style: {
                    margin: '8px 0 0',
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                    fontSize: '12px',
                  },
                }, detail),
              ),
            ),
          ),
        )
      }
    }

    function JiyaoFixedChatConversationView(props) {
      return e(React.Fragment, null, props.renderSlot('conversation.session', { view: 'chat' }))
    }

    function JiyaoEmbeddedConversation(props) {
      const { sessionId, useSession, useConversation, useSessions, renderFactorySlot, openWorkspace } = props
      const session = useSession(value => value)
      const conversation = useConversation(value => value)
      const active = conversation.activeTargets.size > 0
        || (!session.blank && !session.awaitingFirstTurn)
        || session.running
      const shellPhase = active ? 'active' : session.promptAttempted ? 'engaging' : 'blank'
      const summaryBlank = useSessions(state => state.byId[sessionId]?.blank)
      const settling = shellPhase === 'blank' && session.openState === 'loading' && summaryBlank !== true
      const hero = shellPhase === 'blank' && (session.openState === 'open' || summaryBlank === true)
      const phase = settling ? 'settling' : hero ? 'hero' : 'active'
      return renderFactorySlot('conversation.content', {
        variant: 'embedded',
        phase,
        hero,
        onWorkspaceSelected: openWorkspace,
      }, {
        slots: { views: JiyaoFixedChatConversationView },
      })
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }))
      const slotRegistrations = [
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 26,
          label: () => {
            try { return ctx.locale.bind(NS)('panel.title') } catch { return '访谈纪要' }
          },
        }, PanelIcon)),
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          children: {
            'jiyao-demo3-v2.session': {
              kind: 'single',
              scope: 'session',
              inject: {
                openWorkspace: (workspaceId, adopt) => ctx.uiWorkspace.openWorkspace(workspaceId, adopt),
              },
            },
          },
        }, function JiyaoPanelPage(props) {
          return e(JiyaoErrorBoundary, null,
            e(JiyaoWorkbench, {
              locale: ctx.locale,
              sessions: ctx.sessions,
              SessionProvider: props.SessionProvider,
              renderSlot: props.renderSlot,
            }),
          )
        })),
        ctx.slots.inject('jiyao-demo3-v2.session', () => ctx.slots.register({
          name: 'jiyao-demo3-v2.session',
        }, JiyaoEmbeddedConversation)),
      ]
      ctx.effect(() => () => {
        for (const dispose of slotRegistrations.splice(0)) {
          try { dispose() } catch { /* already disposed */ }
        }
      })
    }

    return {
      inject: ['slots', 'locale', 'uiWorkspace', 'sessions'],
      apply,
    }
  },
})

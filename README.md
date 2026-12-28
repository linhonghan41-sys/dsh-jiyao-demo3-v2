# 公司访谈纪要工作台

[![CI](https://github.com/linhonghan41-sys/dsh-jiyao-demo3-v2/actions/workflows/ci.yml/badge.svg)](https://github.com/linhonghan41-sys/dsh-jiyao-demo3-v2/actions/workflows/ci.yml)

`dsh-jiyao-demo3-v2` 是一个 [DeepSeek Harness](https://github.com/deepseek-ai)（DSH）插件：在侧栏提供一个访谈纪要工作台，把录音、逐字稿和参考转录稿整理成可追溯、可复核的 Q&A Word 纪要。

An interview-minutes workbench for DeepSeek Harness: local Whisper transcription, a parallel Qianwen second transcript, evidence-based Q&A Word output, and an embedded DSH conversation.


## 功能

- **侧栏工作台**：在 DSH 左侧栏点击「访谈纪要」，新建任务、选择工作区、模型和材料，不需要离开当前页面。
- **内嵌会话**：任务启动后，DSH 会话直接显示在工作台内，可继续对话、审批和提问；会话仍归属于所选工作区。
- **模型与思考档位**：实时读取本机模型列表；思考档位默认选择 `Low`，模型不支持时回退到该模型的默认档位，也可以手动切换。
- **双转录**：音频/视频输入会并行启动本地 Whisper 和千问「音视频速读」，Whisper 完成后自动收取千问结果并做 crosscheck。
- **本地 Whisper 管理**：自动扫描整机可用的 CTranslate2 模型；没有模型时可按本机芯片自动推荐并在工作区一键安装，也可从 6 个候选模型中选择。转录进程使用全局 FIFO 队列，一次只加载一个模型。
- **任务归档**：最近任务支持下载交付文件、打开会话、归档、取消归档和删除；任务卡整行可点击打开会话。
- **规范命名**：终稿自动识别为 `公司名[部门名（如有）]_会议纪要_yymmdd.docx`，并同步更新任务标题和会话标题。

## 环境要求

- DSH `^0.4.0-rc.1`（Desktop 或兼容的 Web 配置），需要 `webServer`、`skills`、`sessionController`、`workspaceRegistry`（含 `environments.mainDirectory()`）以及客户端的 `slots`、`locale`、`uiWorkspace`、`sessions` 服务。
- Python 3.9+（仅使用标准库即可运行大部分 skill 脚本）。
- 音频转录需要 `faster-whisper` 和 CTranslate2 格式的 Whisper 模型；可以在工作台里安装到工作区，也可以使用本机已有模型。
- 千问第二转录需要 Playwright 与 Chrome；首次使用时由用户在弹出的浏览器中扫码登录。

## 安装

1. 克隆本仓库到本地：

   ```bash
   git clone https://github.com/linhonghan41-sys/dsh-jiyao-demo3-v2.git
   ```

2. 在 DSH 中安装这个目录：打开 **插件 → 添加插件**，选择克隆下来的目录；或者让助手使用 `plugin_manager` 的 `install_bundle`，目标填该目录的绝对路径。
3. 在侧栏确认出现「访谈纪要」入口。如果入口没有出现，到 **插件** 页面确认 `dsh-jiyao-demo3-v2` 已启用。

> 本插件通过 `link:` 方式安装时，修改源码后调用 `plugin_manager` 的 `set_plugin` 重新启用即可加载最新文件。

## 使用

1. 在左侧栏点击 **访谈纪要**。
2. 在 **任务** 中选择工作区和可选的任务名称。
3. 在 **模型设置** 中选择模型与思考档位；点击 **刷新模型** 会重新读取本机模型列表。
4. 在 **上传材料** 中添加逐字稿（`.docx`、`.txt`、`.json`、`.srt`、`.vtt`）或录音、视频文件，可多选。
5. 展开 **处理方式**（默认折叠）可以调整：
   - **前置摘要**：默认「有前置摘要」。
   - **多人答复**：默认「B · 同方合并」。
   - **区分发言人**：默认「需要，按内容判断」。
   - **参考转录稿**：直接上传一个可选文件。不上传就按没有参考稿处理，不会报错也不会再询问；上传后会自动作为 crosscheck 参考稿。
6. 在 **补充要求** 中填写可选说明。
7. 点击 **创建任务并开始**。插件会在所选工作区下创建 `jiyao-<日期>-<时间>-<短ID>/` 目录，把材料副本保存到 `inputs/`，然后启动 DSH 会话并在工作台内打开。

任务启动后，本次上传的材料、任务名称和补充要求会清空，方便继续下一批；工作区、模型和思考档位会保留。

### 不通过界面使用

同一个 skill 也注册在 DSH 技能目录中。可以在任意对话里输入 `/jiyao-demo3-v2`，然后说明目标，例如只做逐字稿、核查已有纪要或修订纪要。

## 音频处理流程

### 本地 Whisper

- 工作台打开时自动扫描本机可用的 Whisper 模型，显示名称、路径和大小；选中的模型路径会随任务提示词传给助手。
- 没有可用模型时，安装区会读取芯片型号、GPU 核心数和统一内存，推荐速度与中文准确率均衡的模型，并列出 6 个候选模型供选择。点击 **安装到工作区** 会在所选工作区创建 `.jiyao_whisper/`，联网安装 `faster-whisper` 和所选模型；只有点击按钮才会执行安装。
- 多个任务同时转录时使用共享 FIFO 队列，一次只允许一个进程加载模型；排队中的任务显示 `排队第 N/M 位`。
- 会话被停止或中断时，插件会终止该会话的 Whisper 进程并释放模型；也可以在 **Whisper 转录队列** 中点击 **停止并释放模型** 手动中断。中断后继续任务需要重新跑完整转录。
- 宽限期默认 2.5 秒，可用环境变量 `JIYAO_WHISPER_STOP_GRACE_MS`（100–10000 毫秒）调整。

#### 模型推荐规则

插件只安装 faster-whisper 可直接加载的 CTranslate2 模型。默认推荐策略优先选择效率与质量均衡的模型，而不是单纯追求最大模型：

| 宿主芯片 | 默认推荐 | 说明 |
| --- | --- | --- |
| Apple M1（8/16GB 统一内存） | `small` | M1 基础款内存带宽与 GPU 规模有限，轻量模型更流畅 |
| M1 Pro / Max / Ultra（16GB+） | `large-v3-turbo` | Pro 及以上芯片的 GPU 规模和带宽足以高效运行 809M 参数模型 |
| M2 / M3 / M4 / M5 基础款 8GB | `small` | 8GB 统一内存优先保证速度与稳定性 |
| M2 / M3 / M4 / M5 基础款 16GB+ | `large-v3-turbo` | 现代基础款 GPU 与 16GB+ 统一内存可均衡运行 turbo |
| M2–M5 Pro / Max / Ultra（16GB+） | `large-v3-turbo` | 优先速度与准确率平衡 |
| 非 Apple Silicon，16GB+ | `medium` | 通用均衡选择 |
| 非 Apple Silicon，8–15GB | `small` | 轻量选择 |
| 非 Apple Silicon，<8GB | `base` | 低内存选择 |

每个宿主都可以在 `tiny`、`base`、`small`、`medium`、`large-v3-turbo`、`large-v3` 六个候选中改选。模型体积和速度/质量是相对排序：`tiny` 约 75MB、`base` 约 145MB、`small` 约 484MB、`medium` 约 1.53GB、`large-v3-turbo` 约 1.54GB、`large-v3` 约 3.09GB。

本机（Apple M5、8 核 GPU、16GB 统一内存、`ctranslate2 4.9.4`）用 `large-v3-turbo` 的实际转录记录在长录音上约为 4–8 倍实时；`detect_devices()` 在 Apple Silicon 上优先尝试 MPS，失败会回退 CPU int8。

### 千问「音视频速读」

音频/视频任务会按 skill 指引调用 `skill/scripts/qwen_audioread.py`：

1. `submit`：上传当前录音的副本，确认任务被接受后立即返回；
2. 同时运行本地 Whisper；
3. Whisper 完成后执行 `collect`：找回千问任务、下载转写并生成与 `whisper_local.json` 同结构的 `qwen_local.json`；
4. 自动运行 `crosscheck_transcript.py` 对照两份转录稿。

`run` 保留为同步兼容入口。同一音频 SHA256 已成功时直接复用，不重复上传。登录失效、额度不足、页面变化或下载失败时，会记录 `qwen_audioread.json` 的错误状态并继续 Whisper 主流程。

- 只使用专用浏览器配置目录 `$DSH_HOME/dsh-jiyao-demo3-v2/qwen-audioread/browser-profile`，由用户扫码登录，插件不接触密码。
- 上传到千问云端前需要用户同意，许可记录在 `consent.json`。
- 可用环境变量：`JIYAO_QWEN_AUDIOREAD_HOME`、`JIYAO_QWEN_BROWSER_CHANNEL`。

## 任务、归档与删除

- **打开会话**：点击任务卡的任意位置即可打开内嵌会话；下载链接、保存位置、归档和删除按钮保持独立可点。
- **归档**：从最近任务中隐藏，并把对应的 DSH 会话归档；运行中的任务会先停止。可在 **显示已归档** 中恢复。
- **删除**：从 `jobs.json` 移除任务记录并归档对应会话；任务文件夹和文件仍保留在磁盘上。
- 工作区被删除后，相关任务会显示警告，但不会擅自删除文件或会话。

## 数据与隐私

插件状态保存在本机 `$DSH_HOME/dsh-jiyao-demo3-v2/`（默认 `~/.dsh/dsh-jiyao-demo3-v2/`）：

- `jobs.json`：任务清单；
- `whisper-runs/`：转录进程状态与 FIFO 队列；
- `qwen-audioread/`：千问浏览器配置目录、上传许可和 Playwright 环境。

上传的材料副本保存在各任务目录的 `inputs/` 下。插件不会发送遥测，也不会把材料发送到除所选 DSH 会话模型和用户同意的千问云端之外的第三方。

## 开发与测试

```bash
# 静态检查与打包约束
python3 -B tests/test_bundle_static.py

# 宿主路由与 Whisper 扫描测试
node --test tests/host_routes.test.mjs tests/whisper_scan.test.mjs

# skill 单元测试
python3 -B -m unittest discover -s skill/tests -q
```

在 DSH Desktop 里可以用内置 Node 运行：

```bash
ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test tests/host_routes.test.mjs tests/whisper_scan.test.mjs
```

## 项目结构

```text
client.js              侧栏工作台与内嵌会话（浏览器端）
index.js               宿主端：路由、任务、会话、Whisper 与千问桥接
whisper-scan.js        整机 Whisper 模型扫描
locale/                中英文界面元数据
cordis.patch.yml       DSH bundle patch
skill/                 公司访谈纪要 skill（指令、脚本、模板、测试）
tests/                 宿主与静态测试
```

## 已知限制

- 界面只提供「新制 Q&A Word 纪要」主路径；仅逐字稿、核查、修订已有纪要等分支请直接在对话中使用 `/jiyao-demo3-v2`。
- 页面本身不执行转录或生成 Word，任务完成情况取决于打开的 DSH 会话。
- 千问是网页产品而非公开 API，页面结构变化可能导致该路参考稿失败；失败不会阻塞 Whisper 主流程。
- 整机扫描在 macOS 使用 Spotlight，其他平台使用目录遍历，速度可能更慢。

## 更新日志

见 [CHANGELOG.md](CHANGELOG.md)。

## 参与贡献

欢迎提交 issue 和 pull request，详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

[MIT](LICENSE)

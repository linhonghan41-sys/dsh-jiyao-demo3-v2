# 转录、交叉核验与发言人区分

本文件补充 SKILL.md 的「音频输入」步骤，不替代原有 V2 生成与复核流程。

命令里的 `<工作区>` 是本次任务工作区（用于放模型、转录文件和中间产物）的绝对路径，不是本技能安装目录；`scripts/...` 和 `references/...` 相对技能目录。先将占位符替换为实际绝对路径再运行。

## 1. 本地 Whisper 模型检查

```bash
python3 scripts/whisper_env.py probe --workspace "<工作区>"
```

该命令只读：会报告本地已发现的模型、运行库状态、CPU 线程数和 CUDA / Apple MPS 是否可用，以及推荐设备。候选路径包含当前工作区的 `.jiyao_whisper/models`、`whisper/models`、`models`，以及常见的 Hugging Face 本地快照缓存；也可加 `--model-dir <目录>` 指定自定义本地模型目录。

- `model_ready` 表示找到 CTranslate2 格式的 Whisper 模型（目录中有 `model.bin` 和 `config.json`）。
- `runtime_ready` 表示当前 Python 或工作区虚拟环境能 `import faster_whisper`。
- `ready` 只有模型和运行库都可用才为 true；缺任一项，按 SKILL.md 先询问用户是否部署。
- `devices.recommended` 给出 `device` 与 `compute_type`：CUDA → float16，Apple MPS → float16，CPU → int8。

### 缺模型时，得到同意后安装

```bash
python3 scripts/whisper_env.py install --workspace "<工作区>"
```

安装只写入当前工作区的 `.jiyao_whisper/`：独立虚拟环境、模型目录及 `manifest.json`。默认仓库/模型可用 `--repo-id`、`--model-name` 覆盖。**这条命令会联网并占用空间，只能在用户明确同意后运行。** 已找到可用模型时不要重复安装。安装结束后，用返回的 `venv_python` 继续运行后续脚本（Windows 下对应 `venv\Scripts\python.exe`）。

## 2. 本地转录

```bash
<venv_python> scripts/whisper_transcribe.py <音频> --workspace "<工作区>" \
  --language zh --vad --output <工作区>/whisper_local.json
```

- `--device auto`（默认）按 CUDA → Apple MPS → CPU 的顺序；也可显式指定 `cuda`、`mps`、`cpu`。只有 GPU 初始化/运行失败才回退 CPU，失败原因记入 `device_fallback_reason`。
- `--language zh` 适合中文访谈；不能确定语言时用 `auto`。
- 输出带 `schema`、`audio_name`、`duration`、`language`、`model`、`device_requested`、`device_used`、`compute_type_used`、`device_fallback_reason` 和 `segments`（`start`、`end`、`text`，可选 `words`）的 JSON。以 `device_used` 实际值为准。
- 如用户停止任务或想重跑，可换一个新的输出文件；不要覆盖用户的其他资料。
- 中断与释放：脚本在 `$DSH_HOME/dsh-jiyao-demo3-v2/whisper-runs/run-<pid>.json` 持续记录 PID、会话 ID、设备、分段进度和 `modelReleased`。当会话被停止/中断时，插件会自动向对应进程写停止标记并发送 SIGTERM，宽限后仍存活再发送 SIGKILL；脚本收到信号（或 `*.stop` 标记）后写入 `phase: interrupted`，在 `finally` 中清空模型并调用 gc 与 torch 的 CUDA/MPS 缓存回收。工作台的「Whisper 转录队列」面板也有「中断并释放 Whisper」按钮。不要在 `nohup` 等无法被这种机制管理的方式下长期脱离；被中断后继续任务必须重新完整转录，不要读取未写完的 `whisper_local.json`。
- **跨任务 FIFO 队列：** 所有 `whisper_transcribe.py` 进程共用 `$DSH_HOME/dsh-jiyao-demo3-v2/whisper-runs/queue` 的全局队列。启动时先登记排队票（`queuedAt`），以文件锁 `active.lock` 取得唯一模型槽；按排队票先后轮候，一次只允许一个进程加载模型。等待时运行状态为 `phase: queued`，含从 1 开始的 `queuePosition` 和 `queueLength`；排队本身不加载模型、不占显存。前一项完成或被中断后会立即释放槽位，队首自动接棒。不要因为看到排队就重跑或并行启动第二份转录；中断排队中的任务会注销它的票。

## 2.5 千问「音视频速读」自动第二转录

网页入口：https://www.qianwen.com/discover/audioread 。它是登录态下的浏览器产品，不是公开 API；用 Playwright + 专用浏览器配置目录做桥接。用户已同意把录音副本上传到千问云端（本机许可记录：`$DSH_HOME/dsh-jiyao-demo3-v2/qwen-audioread/consent.json`）。

本机已建专用环境 `$DSH_HOME/dsh-jiyao-demo3-v2/qwen-audioread/venv` 并安装了 Playwright；`qwen_audioread.py` 发现当前 `python3` 没有 Playwright 时会自动 re-exec 到它。需要重建时的命令：

```bash
uv venv "$DSH_HOME/dsh-jiyao-demo3-v2/qwen-audioread/venv" --python 3.11
uv pip install --python "$DSH_HOME/dsh-jiyao-demo3-v2/qwen-audioread/venv/bin/python" playwright
# 本机已有 Chrome 时自动用 Chrome channel；否则再运行：
"$DSH_HOME/dsh-jiyao-demo3-v2/qwen-audioread/venv/bin/python" -m playwright install chromium
python3 scripts/qwen_audioread.py login   # 弹出千问页面，由用户扫码登录
python3 scripts/qwen_audioread.py check
```

任务内并发调用（先 submit，立即跑 Whisper，Whisper 完成后再 collect；同一浏览器配置目录的队列只保护 submit/collect 的浏览器阶段，不保护云端处理）：

```bash
# 第一步：上传并提交，确认任务被接受后立即返回，不等待转写完成
python3 scripts/qwen_audioread.py submit "<原始音频>" \
  --outdir "<工作区>/qwen-audioread" --language zh --speaker yes
# 第二步：立即运行 Whisper（见上面第 2 节），不要等千问结果
# 第三步：Whisper 完成后，按已保存的 recordTitle/beforeRecordCount 找回并下载千问转写
python3 scripts/qwen_audioread.py collect --outdir "<工作区>/qwen-audioread"
```

`submit` 成功时 `qwen_audioread.json` 状态为 `submitted`，写入 recordTitle 和 beforeRecordCount（此时 transcriptUrl 可能尚未出现）。`collect` 会先用这份基线在「最近记录」找回新记录并写入 transcriptUrl，再重新打开详情页、等待「导出」按钮、下载原文 `.docx` 并生成 `qwen_local.json`。`run` 仍保留为同步兼容入口（相当于 submit + collect），仅在简单/调试场景使用，不应把日常双转录流程写成先等 Whisper 再调 run。
- `--language`：`zh`=中文、`en`=英语、`ja`=日语、`yue`=粤语、`mixed`=中英文自由说；中英混杂时用 `mixed`。`--speaker` 只能用 `yes` / `no` / `auto`，跟随用户已经确认的「是否区分发言人」；`yes` 选网页的「多人讨论」，`no` 选「暂不体验」。翻译一栏固定选择「不翻译」。
- 成功产物：`qwen-audioread/qwen_local.json`（和 `whisper_local.json` 兼容的 `segments`，每条有 `start`、`end`、`text`）、`qwen_local.txt`、`raw/` 里的原始下载文件、`qwen_audioread.json`（状态、音频 SHA256、下载文件、警告等）。把 `qwen_local.json` 作为 `crosscheck_transcript.py --reference` 输入。
- 页面限制（页面自身提示）：单个音频/视频最长 6 小时，单次最多 50 个文件；此处只上传当前任务的一份源录音的副本，不改原文件。
- 若 `qwen_audioread.json` 的 `status` 不是 `success`（常见：`login_required`、`needs_playwright`、`timeout`、`no_consent`、`failed`）：如实记录「千问参考稿未取得」，不要声称已经完成双转录；继续 Whisper 主流程，并照旧询问用户是否另有参考稿。不要反复盲目重试上传。登录失效时让用户重新运行 `login`。
- 同一份音频（按 SHA256）已有 `status: success` 的记录时脚本直接复用，不重复上传；确需重传时显式加 `--force`。
- 千问导出的转写按「发言人块」组织，只有块开始时间（`start`），没有逐句结束时间（`end` 保持 null）；不要据此计算 `low_similarity`。以 `crosscheck.json` 的 `clause_check`、numeric、latin_terms 为主：`clause_check` 会把块内文本再按标点切成句来对齐，块开始时间只参与相近性排序。

## 3. 补充参考稿 crosscheck（Qwen 成功后不再问有没有参考稿）

如果千问音视频速读已成功产出 `qwen_local.json`，先直接与 Whisper 做 crosscheck，不再询问用户有没有参考稿。用户另有参考稿时可再做第三方对照：


仅当千问自动第二转录失败或用户主动提供其他参考稿时，才问：

> 本地 Whisper 转录已完成。是否有其他模型的转录结果可以做 crosscheck 参考？可以上传文件或给出文件路径；没有也可以继续。

用户同意时：

```bash
python3 scripts/crosscheck_transcript.py \
  --local <工作区>/whisper_local.json \
  --reference <参考转录稿> \
  --outdir <工作区>/crosscheck
```

支持参考稿：`.docx`（识别「发言人N 时间」段头）、`.json`（segments/turns/items）、`.srt`、`.vtt`、`.txt`。输出：

- `crosscheck.json`：`numeric.local_only`、`numeric.reference_only`、`latin_terms`、`low_similarity` 及统计。
- `crosscheck.md`：候选差异清单；含局部差异、未配对片段与时间重叠低相似段。高相似段也可能存在数字和极性差异。

**使用原则**

1. 本地 Whisper 转录是主稿；参考稿仅用于核对，不能整篇覆盖，也不能因为「另一个模型也这么说」就当成真。
2. 逐项复核关键专名、数字、百分比、金额、日期、单位，以及否定词「不/没/未」和限定词「可能/预计」。
3. 能由同文上下文确定的规范名或数字写法可采纳；关键冲突不能凭文本决定时，回听原音频或请用户裁定。
4. 将发现、依据和处置写到 `WORK/verification.json`。不要把候选清单直接抄进正式纪要；正式纪要中的事实仍要有最终逐字稿的 T 号引用。
5. 用户说没有参考稿时，记录「无参考稿」，不要继续纠缠这一步。

## 4. 是否区分发言人

在转录完成后（或选择提问的同轮）问：「是否需要根据对话内容区分发言人？」。

- **不区分**：所有段落统一用「发言人1」。用 `build_transcript_docx.py` 时不传 `--assignments`。
- **区分**：通读完整转录，基于对话内容做智能判断。可用信号：问答结构、直接称呼、自述代词、轮次衔接、话题转向和全篇称呼的一致性。不得声称为声纹识别，不凭语气硬猜姓名或身份。无法确认的段落并入相邻说话人，并给稳定编号 `发言人1`… .
- 若一段里明显有多位说话者，先按语义切成两个相邻说话人；不确定时宁可保留一个编号，不要虚构。

### speaker_assignments.json

```json
{
  "speakers": ["发言人1", "发言人2"],
  "assignments": [
    {"start_segment": 1, "end_segment": 12, "speaker": "发言人1"},
    {"start_segment": 13, "end_segment": 18, "speaker": "发言人2"}
  ]
}
```

- `start_segment` / `end_segment` 为 transcript JSON 中 1-based 的 segment 序号。
- 必须按顺序首尾相接，不重叠、不遗漏，覆盖全部段。`speakers` 使用「发言人N」格式，才能被原 `prepare_work.py` 的段头正则读取。
- 有些连续问答实际上是同一方，不要把角色分得太碎；先保证说话人编号稳定，再在后续多人答复问题中沿用用户的选择。

### 生成带发言人的 DOCX

```bash
python3 scripts/build_transcript_docx.py <工作区>/whisper_local.json \
  --assignments <工作区>/speaker_assignments.json \
  --out <工作区>/逐字稿.docx
```

生成的 DOCX 每段由「发言人N 时间」+ 正文组成；无 assignments 时每段自动标「发言人1」。然后：

```bash
python3 scripts/prepare_work.py <工作区>/逐字稿.docx WORK
```

后续按 SKILL.md 原来的 V2 路径：角色/facts → minutes → 初检 → review → build_minutes → 逐页渲染。

## 5. 返回信息中的状态

- 说明模型来自本地复用还是工作区新安装；说明实际 `device_used`（如回退 CPU，给出原因）。
- 有参考稿时说明是否做了 crosscheck、报告位置和需人工确认的冲突；没参考稿就明确说没有。
- 说明是否做了发言人区分，以及用的编号。不要复述用户的敏感信息，不要把本场原文写进 skill 或报告模板的示例。

## Demo3 V2 局部复核

先读 crosscheck.json 的 clause_check。以分句为单位，保留年月、主体和指标，用占位符屏蔽金额，优先按相同上下文配对，重复候选参考顺序、时间和相似度。无时间轴时使用位置和文本。conflicts 标出双方原句、原段序号、时间、数值及状态。未配对片段必须另查，不能据此断言缺失。切句不同、时间漂移或多次重复同一指标可能造成错配。特别注意中文数词、双重否定、隐喻以及跨句代词。

对每个候选，读前后两段，分别还原主体、指标、期间、数值、单位、事实状态和条件。确认上下文指同一事实后比较。不能按相同数字直接归属。逐条处理错配、同义改写、实质冲突和未配对内容。金额调换、否定反转、预测变实际或限定丢失时回听。按本技能原规则记录依据。脚本不修改原稿，报告无差异也不代表全文一致。

## 同一段多人

混合使用区间和 parts。按原始段序号从1开始。单段 parts 删除顶层 speaker，至少两项，允许同一人再次插话。每项 text 从原段截取，拼回须等于去首尾空白后的原段，保留内部空格及标点。示例原段为“什么时候？明年。确定吗？”。

```json
{"speakers":["发言人1","发言人2"],"assignments":[
 {"start_segment":1,"end_segment":1,"parts":[
   {"speaker":"发言人1","text":"什么时候？"},
   {"speaker":"发言人2","text":"明年。"},
   {"speaker":"发言人1","text":"确定吗？"}]},
 {"start_segment":2,"end_segment":3,"speaker":"发言人2"}]}
```

各子轮次共用原段起点，不推算秒数。生成后对照 turns.json 检查先问后答、插话和角色延续。问号可能是反问，不凭标点强拆。无法确定时保留原段并登记疑点。

## 长稿按需分块

准备 turns.json 后运行 `python3 scripts/chunk_turns.py WORK`。每块约6500字，单个超长轮次保留完整。chunks 目录文件按编号读取。before 和 after 各最多两轮，只供上下文使用。只摘录 core，按原 T 号和全局发言人编号保留证据，必要时跨界回看。每轮只属于一个核心块。遇到跨块问题、修正前文的数字、延后说明的条件，登记关联 T 号后统一核对。合并为一个 facts.json 再拟正文，按主体、指标和时期去重，分歧不得合并。核对所有核心范围连续且已处理。切块不代表多模型并行，也不能保证缩短总耗时。上游改动后使用新工作目录。

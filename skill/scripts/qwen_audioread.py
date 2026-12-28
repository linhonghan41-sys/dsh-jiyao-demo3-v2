#!/usr/bin/env python3
"""Automate Qianwen's web-only 音视频速读 page for a second transcript.

The page is a logged-in browser product, not a public API.  This bridge uses
Playwright with a persistent profile.  It never reads passwords: a user signs
in once with a QR code in the visible login window.  After that, `run` uploads
a copy of the recording, waits for the cloud transcript, downloads it, and
normalises a qwen_local.json that crosscheck_transcript.py can read.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
import shutil
import sys
import time
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from xml.etree import ElementTree as ET


AUDIOREAD_URL = 'https://www.qianwen.com/discover/audioread'
LOGIN_URL = 'https://www.qianwen.com/chat'
SCHEMA = 'jiyao-demo3.qwen-audioread.v1'
TRANSCRIPT_SCHEMA = 'jiyao-demo3.transcript.v1'
DEFAULT_TIMEOUT_SECONDS = 6 * 60 * 60
POLL_MS = 2500

LANGUAGE_LABELS = {
    'zh': '中文',
    'en': '英语',
    'ja': '日语',
    'yue': '粤语',
    'mixed': '中英文自由说',
}
SPEAKER_CHOICES = ('auto', 'yes', 'no')
START_LABELS = ('开始转写', '开始速读', '开始识别', '开始处理', '立即开始', '确认', '确定')
DOWNLOAD_LABELS = (
    '下载逐字稿', '下载原文', '下载文本', '导出逐字稿', '导出文本',
    '下载转写', '下载转录', '下载 Word', '下载TXT', '下载',
)
COPY_LABELS = ('复制全文', '复制逐字稿', '复制原文', '复制文本', '复制')
SUCCESS_HINTS = ('转写完成', '转录完成', '识别完成', '处理完成', '速读完成', '查看逐字稿', '查看原文', '查看转录')
FAILURE_HINTS = ('转写失败', '转录失败', '识别失败', '处理失败', '解析失败', '文件过大', '时长超过')


class QwenAudioreadError(RuntimeError):
    def __init__(self, message, status='failed'):
        super().__init__(message)
        self.status = status


def now_iso():
    return datetime.now(timezone.utc).astimezone().isoformat(timespec='seconds')


def state_dir():
    configured = os.environ.get('JIYAO_QWEN_AUDIOREAD_HOME')
    if configured:
        return Path(configured).expanduser()
    dsh_home = os.environ.get('DSH_HOME') or str(Path.home() / '.dsh')
    return Path(dsh_home) / 'dsh-jiyao-demo3-v2' / 'qwen-audioread'


def default_profile_dir():
    return state_dir() / 'browser-profile'


def venv_python():
    return state_dir() / 'venv' / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')


def _maybe_reexec_in_venv():
    """Use the dedicated Playwright venv even when invoked through the global python3 shim."""
    try:
        if importlib.util.find_spec('playwright') is not None:
            return
    except Exception:
        pass
    candidate = venv_python()
    try:
        if candidate.is_file() and Path(sys.prefix).resolve() != (state_dir() / 'venv').resolve():
            os.execv(str(candidate), [str(candidate), str(Path(__file__).resolve()), *sys.argv[1:]])
    except OSError:
        pass


def _chrome_available():
    if shutil.which('google-chrome') or shutil.which('google-chrome-stable') or shutil.which('chromium'):
        return True
    return Path('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome').is_file()


def _launch_context(pw, profile, headless):
    """Launch a persistent context, preferring the already-installed Chrome channel."""
    configured = os.environ.get('JIYAO_QWEN_BROWSER_CHANNEL')
    channel = configured or ('chrome' if _chrome_available() else None)
    kwargs = {'headless': headless, 'accept_downloads': True}
    if channel:
        kwargs['channel'] = channel
    try:
        return pw.chromium.launch_persistent_context(str(profile), **kwargs)
    except Exception as exc:
        if channel:
            try:
                kwargs.pop('channel', None)
                return pw.chromium.launch_persistent_context(str(profile), **kwargs)
            except Exception:
                pass
        raise QwenAudioreadError('无法启动千问浏览器：%s。请确认 Chrome 可用，或运行专用环境 python -m playwright install chromium。' % exc) from exc


def consent_path():
    return state_dir() / 'consent.json'


def write_upload_consent():
    target = consent_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        'cloudUpload': True,
        'approvedAt': now_iso(),
        'note': 'User explicitly approved uploading a copy of recordings to qianwen.com for the 音视频速读 transcript.',
    }
    _write_json(target, payload)
    return target


def has_upload_consent():
    try:
        data = json.loads(consent_path().read_text(encoding='utf-8'))
        return data.get('cloudUpload') is True
    except (OSError, ValueError):
        return False


def _write_json(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + '.%s.tmp' % os.getpid())
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    os.replace(temporary, path)


def _sha256_file(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def _require_playwright():
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise QwenAudioreadError(
            '未安装 Playwright。本机应有专用环境 %s；可用 uv venv 建环境后 uv pip install --python <venv python> playwright（没有 Chrome 时再 <venv python> -m playwright install chromium）。' % venv_python(),
            'needs_playwright',
        ) from exc
    return sync_playwright


def _body_text(page):
    try:
        return page.locator('body').inner_text(timeout=5000) or ''
    except Exception:
        return ''


def _is_logged_in(page):
    try:
        if page.evaluate(
            """() => { const u = window._USER_ || {}; return Boolean(u.userId || u.aliyunUid || u.showName || window.empId); }"""
        ):
            return True
    except Exception:
        pass
    return '退出登录' in _body_text(page)


def _wait_for_login(page, timeout_seconds=600):
    print('[qwen-audioread] 请在弹出的千问页面登录（扫码即可，不需要提供密码）。', file=sys.stderr, flush=True)
    deadline = time.time() + timeout_seconds
    while time.time() < deadline:
        if _is_logged_in(page):
            return True
        try:
            page.wait_for_timeout(2000)
        except Exception as exc:
            raise QwenAudioreadError('等待登录时浏览器被关闭：%s' % exc, 'login_required') from exc
    raise QwenAudioreadError('等待千问登录超时。请先运行 qwen_audioread.py login 扫码登录。', 'login_required')


def _visible_click(page, label):
    """Click a visible button/link first, then an exact text node."""
    # The price page renders some button text with a gap: 「确 认」.
    core = re.sub(r'\s+', '', label)
    flexible = r'\s*'.join(re.escape(ch) for ch in core)
    try:
        for role in ('button', 'link'):
            locator = page.get_by_role(role, name=re.compile('^\s*' + flexible + '\s*$'))
            for index in range(min(locator.count(), 5)):
                candidate = locator.nth(index)
                if candidate.is_visible():
                    candidate.click(timeout=3000)
                    return True
    except Exception:
        pass
    try:
        locator = page.get_by_text(label, exact=True)
        for index in range(min(locator.count(), 5)):
            candidate = locator.nth(index)
            if candidate.is_visible():
                candidate.click(timeout=3000)
                return True
    except Exception:
        pass
    return False


def _click_any(page, labels):
    for label in labels:
        if _visible_click(page, label):
            return label
    return None


def _upload_copy(page, media):
    try:
        file_input = page.locator('input[type="file"]').first
        file_input.wait_for(state='attached', timeout=30000)
        file_input.set_input_files(str(media))
    except Exception as exc:
        raise QwenAudioreadError('未找到千问音视频速读的文件上传控件：%s' % exc) from exc
    page.wait_for_timeout(1200)


def _choose_options(page, language, speaker, warnings):
    language_label = LANGUAGE_LABELS.get(language)
    if language_label:
        if _visible_click(page, language_label):
            page.wait_for_timeout(500)
        else:
            warnings.append('未找到语言选项「%s」，沿用页面默认值' % language_label)
    if _visible_click(page, '不翻译'):
        page.wait_for_timeout(300)
    else:
        warnings.append('未找到「不翻译」选项，沿用页面默认值')
    if speaker == 'yes':
        if _click_any(page, ('多人讨论', '2人对话', '单人演讲')) is None:
            warnings.append('未找到「区分发言人」相关选项，沿用页面默认值')
    elif speaker == 'no':
        if not _visible_click(page, '暂不体验'):
            warnings.append('未找到「暂不体验」选项，沿用页面默认值')
    page.wait_for_timeout(500)


def _submit(page):
    if any(hint in _body_text(page) for hint in SUCCESS_HINTS):
        return
    label = _click_any(page, START_LABELS)
    if label is None:
        print('[qwen-audioread] 未找到开始按钮；页面可能已在上传后自动处理，继续等待。', file=sys.stderr, flush=True)
    page.wait_for_timeout(1200)


def _page_audio_duration(page, wait_ms=15000):
    deadline = time.time() + wait_ms / 1000.0
    while time.time() < deadline:
        try:
            value = page.evaluate("() => { const a = document.querySelector('audio'); return a && Number.isFinite(a.duration) ? a.duration : null; }")
            if isinstance(value, (int, float)) and value > 0:
                return float(value)
        except Exception:
            pass
        try:
            page.wait_for_timeout(500)
        except Exception:
            break
    return None


def _wait_for_new_record(page, title, before_count, timeout_seconds):
    """Wait for the just-submitted audio row in 最近记录, then open its transcript page."""
    deadline = time.time() + timeout_seconds
    while time.time() < deadline:
        text = _body_text(page)
        for hint in FAILURE_HINTS:
            if hint in text:
                raise QwenAudioreadError('千问返回失败状态：%s' % hint)
        locator = page.get_by_text(title, exact=True)
        if locator.count() > before_count:
            for index in range(locator.count()):
                item = locator.nth(index)
                try:
                    if not item.is_visible():
                        continue
                    item.scroll_into_view_if_needed()
                    item.click(timeout=5000)
                    page.wait_for_url(lambda url: '/efficiency/doc/transcripts/' in str(url), timeout=60000)
                    page.wait_for_timeout(1200)
                    return page.url
                except Exception:
                    continue
        try:
            page.wait_for_timeout(POLL_MS)
        except Exception as exc:
            raise QwenAudioreadError('等待千问记录时浏览器被关闭：%s' % exc) from exc
    raise QwenAudioreadError('等待千问转写结果超时（%s 秒）' % timeout_seconds, 'timeout')


def _download_results(page, outdir):
    """Use the transcript page's 导出 dialog (原文/.docx with speaker/time info)."""
    raw_dir = Path(outdir) / 'raw'
    raw_dir.mkdir(parents=True, exist_ok=True)
    try:
        export_buttons = page.get_by_role('button', name=re.compile(r'^\s*导出\s*$'))
        if export_buttons.count() == 0:
            raise QwenAudioreadError('千问转写页未找到「导出」按钮。')
        export_buttons.first.click(timeout=5000)
        page.wait_for_timeout(1000)
        export_buttons = page.get_by_role('button', name=re.compile(r'^\s*导出\s*$'))
        if export_buttons.count() < 2:
            raise QwenAudioreadError('千问导出弹层未出现。')
        with page.expect_download(timeout=30000) as download_info:
            export_buttons.last.click(timeout=5000)
        download = download_info.value
        filename = re.sub(r'[^\w.()\-\u4e00-\u9fff]+', '_', download.suggested_filename or 'qwen_original.docx')
        destination = raw_dir / filename
        number = 2
        while destination.exists():
            destination = raw_dir / ('%s_%s%s' % (destination.stem, number, destination.suffix))
            number += 1
        download.save_as(str(destination))
        return [destination]
    except QwenAudioreadError:
        raise
    except Exception as exc:
        try:
            (Path(outdir) / 'qwen_audioread_page.html').write_text(page.content(), encoding='utf-8')
            page.screenshot(path=str(Path(outdir) / 'qwen_audioread_failure.png'), full_page=False)
        except Exception:
            pass
        raise QwenAudioreadError('导出千问转写稿失败：%s' % exc) from exc


def _clock_seconds(value):
    parts = [int(x) for x in str(value).split(':')]
    if len(parts) == 3:
        return parts[0] * 3600 + parts[1] * 60 + parts[2]
    return parts[0] * 60 + parts[1]


def _qwen_segments_from_paragraphs(paragraphs):
    """Parse Qianwen's exported 原文 docx: 发言人 [编号] 时间 followed by text."""
    header = re.compile(r'^\s*发言人\s*(?:(\d+)\s+)?(\d{1,2}:\d{2}(?::\d{2})?)\s*$')
    segments = []
    current = None
    for raw in paragraphs:
        line = str(raw).strip()
        if not line:
            continue
        match = header.match(line)
        if match:
            if current is not None and current['text'].strip():
                segments.append(current)
            speaker = ('发言人' + match.group(1)) if match.group(1) else '发言人'
            current = {'start': _clock_seconds(match.group(2)), 'end': None, 'text': '', 'speaker': speaker}
            continue
        if current is not None:
            current['text'] = (current['text'] + ' ' + line).strip()
    if current is not None and current['text'].strip():
        segments.append(current)
    return segments


def _qwen_segments_from_docx(path):
    with zipfile.ZipFile(path) as archive:
        root = ET.fromstring(archive.read('word/document.xml'))
    paragraphs = []
    for para in root.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}p'):
        paragraphs.append(''.join(node.text or '' for node in para.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t')))
    return _qwen_segments_from_paragraphs(paragraphs)


def _segments_from_file(path):
    if Path(path).suffix.lower() == '.docx':
        try:
            qwen_segments = _qwen_segments_from_docx(path)
        except Exception:
            qwen_segments = []
        if qwen_segments:
            return qwen_segments
    # Other reference files: reuse crosscheck_transcript's tolerant loader.
    from crosscheck_transcript import load_segments
    all_segments = load_segments(path)
    cleaned = []
    for item in all_segments:
        text = str(item.get('text', '')).strip()
        if not text:
            continue
        row = {'start': item.get('start'), 'end': item.get('end'), 'text': text}
        if item.get('speaker'):
            row['speaker'] = item['speaker']
        cleaned.append(row)
    return cleaned

def _pick_transcript(downloads):
    best = None
    for path in downloads:
        try:
            segments = _segments_from_file(path)
        except Exception:
            continue
        length = sum(len(x['text']) for x in segments)
        if length > 0 and (best is None or length > best[0]):
            best = (length, path, segments)
    if best is None:
        raise QwenAudioreadError('下载文件中没有可读的转写文本')
    return best[1], best[2]


def _write_qwen_local(path, audio, audio_sha, segments, duration_seconds=None):
    payload = {
        'schema': TRANSCRIPT_SCHEMA,
        'created_at': now_iso(),
        'duration': duration_seconds,
        'source': 'qianwen-audioread',
        'audio': str(audio),
        'audio_name': Path(audio).name,
        'audio_sha256': audio_sha,
        'model': {'name': 'Qwen3-ASR / 千问音视频速读', 'provider': 'qianwen.com'},
        'device_used': 'cloud',
        'segments': segments,
    }
    _write_json(path, payload)
    text_path = Path(path).with_name('qwen_local.txt')
    text_path.write_text('\n'.join(seg['text'] for seg in segments) + '\n', encoding='utf-8')
    return payload


def _existing_success(meta_path, audio_sha):
    try:
        old = json.loads(Path(meta_path).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    if old.get('status') == 'success' and old.get('audioSha256') == audio_sha:
        if old.get('qwenLocal') and Path(old['qwenLocal']).is_file():
            return old
    return None


def cmd_login(args):
    sync_playwright = _require_playwright()
    profile = Path(args.profile_dir).expanduser()
    profile.mkdir(parents=True, exist_ok=True)
    from whisper_queue import WhisperQueueLease
    with WhisperQueueLease(profile.parent / 'browser-queue', poll_interval=0.5):
        with sync_playwright() as pw:
            context = _launch_context(pw, profile, headless=False)
            try:
                page = context.pages[0] if context.pages else context.new_page()
                page.goto(LOGIN_URL, wait_until='domcontentloaded', timeout=60000)
                page.wait_for_timeout(2000)
                if not _is_logged_in(page):
                    login_button = page.get_by_role('button', name=re.compile(r'^\s*登录\s*$'))
                    if login_button.count() == 0:
                        login_button = page.get_by_text('登录', exact=True)
                    if login_button.count() == 0:
                        raise QwenAudioreadError('千问聊天页找不到「登录」按钮，可能页面已改版。', 'login_required')
                    login_button.first.click(timeout=5000)
                    page.wait_for_timeout(1500)
                    _wait_for_login(page, args.timeout)
                print('千问已登录，登录态已保存在：%s' % profile)
            finally:
                context.close()
    return 0


def _new_audioread_meta(audio, outdir, args, audio_sha):
    return {
        'schema': SCHEMA,
        'status': 'starting',
        'audio': str(audio),
        'audioName': audio.name,
        'audioSha256': audio_sha,
        'audioBytes': audio.stat().st_size,
        'outdir': str(outdir),
        'profileDir': str(Path(args.profile_dir).expanduser()),
        'language': args.language,
        'speaker': args.speaker,
        'startedAt': now_iso(),
        'updatedAt': now_iso(),
        'qwenLocal': str(outdir / 'qwen_local.json'),
        'warnings': [],
    }


def cmd_submit(args):
    """Upload and accept the Qianwen task, then return without waiting for its transcript."""
    audio = Path(args.audio).expanduser().resolve()
    if not audio.is_file():
        raise QwenAudioreadError('音频文件不存在：%s' % audio)
    outdir = Path(args.outdir).expanduser().resolve()
    outdir.mkdir(parents=True, exist_ok=True)
    meta_path = outdir / 'qwen_audioread.json'
    audio_sha = _sha256_file(audio)
    old = _existing_success(meta_path, audio_sha)
    if old is not None and not args.force:
        print(json.dumps(old, ensure_ascii=False))
        return 0
    try:
        previous = json.loads(meta_path.read_text(encoding='utf-8')) if meta_path.exists() else None
    except (OSError, ValueError):
        previous = None
    if (isinstance(previous, dict) and not args.force and previous.get('audioSha256') == audio_sha
            and previous.get('transcriptUrl')):
        print(json.dumps(previous, ensure_ascii=False))
        return 0
    if not has_upload_consent():
        raise QwenAudioreadError('尚未获得向千问云端上传录音的许可；请确认后运行 qwen_audioread.py consent --yes。', 'no_consent')

    meta = _new_audioread_meta(audio, outdir, args, audio_sha)
    _write_json(meta_path, meta)
    try:
        sync_playwright = _require_playwright()
        from whisper_queue import WhisperQueueLease
        profile = Path(args.profile_dir).expanduser()
        profile.mkdir(parents=True, exist_ok=True)
        with WhisperQueueLease(profile.parent / 'browser-queue', poll_interval=0.5):
            with sync_playwright() as pw:
                context = _launch_context(pw, profile, headless=not args.headed)
                try:
                    page = context.pages[0] if context.pages else context.new_page()
                    page.goto(AUDIOREAD_URL, wait_until='domcontentloaded', timeout=60000)
                    page.wait_for_timeout(1200)
                    if not _is_logged_in(page):
                        raise QwenAudioreadError('千问未登录或登录态失效；请先运行 qwen_audioread.py login 扫码登录。', 'login_required')
                    record_title = Path(audio.name).stem
                    before_record_count = page.get_by_text(record_title, exact=True).count()
                    meta.update(status='uploading', uploadedAt=now_iso(), updatedAt=now_iso(),
                                recordTitle=record_title, beforeRecordCount=before_record_count)
                    _write_json(meta_path, meta)
                    _upload_copy(page, audio)
                    _choose_options(page, args.language, args.speaker, meta.setdefault('warnings', []))
                    _submit(page)
                    # Confirmation has returned: hand control back now.  The page record may only
                    # become visible after Qianwen finishes processing; collect() will wait for
                    # that record by its saved title and baseline count while Whisper runs.
                    meta.update(status='submitted', submittedAt=now_iso(), updatedAt=now_iso())
                    _write_json(meta_path, meta)
                finally:
                    context.close()
        print(json.dumps(meta, ensure_ascii=False))
        return 0
    except QwenAudioreadError as exc:
        meta.update(status=exc.status, error=str(exc), updatedAt=now_iso())
        _write_json(meta_path, meta)
        print('QWEN_AUDIOREAD_ERROR: %s' % exc, file=sys.stderr, flush=True)
        return 2
    except Exception as exc:
        meta.update(status='failed', error='%s: %s' % (type(exc).__name__, exc), updatedAt=now_iso())
        _write_json(meta_path, meta)
        print('QWEN_AUDIOREAD_ERROR: %s: %s' % (type(exc).__name__, exc), file=sys.stderr, flush=True)
        return 1


def _wait_for_transcript_page(page, timeout_seconds):
    deadline = time.time() + timeout_seconds
    while time.time() < deadline:
        text = _body_text(page)
        for hint in FAILURE_HINTS:
            if hint in text:
                raise QwenAudioreadError('千问返回失败状态：%s' % hint)
        if page.get_by_role('button', name=re.compile(r'^\s*导出\s*$')).count() > 0 and '语音转文字' in text:
            return
        page.wait_for_timeout(POLL_MS)
    raise QwenAudioreadError('等待千问转写详情页超时（%s 秒）' % timeout_seconds, 'timeout')


def cmd_collect(args):
    """Reopen the submitted transcript record, wait for it, download and write qwen_local.json."""
    outdir = Path(args.outdir).expanduser().resolve()
    meta_path = outdir / 'qwen_audioread.json'
    try:
        meta = json.loads(meta_path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        raise QwenAudioreadError('找不到已提交的千问任务；请先运行 qwen_audioread.py submit ... --outdir 同一目录。', 'not_submitted')
    if meta.get('status') == 'success' and meta.get('qwenLocal') and Path(meta['qwenLocal']).is_file():
        print(json.dumps(meta, ensure_ascii=False))
        return 0
    if not meta.get('transcriptUrl') and not meta.get('recordTitle'):
        raise QwenAudioreadError('找不到已提交的千问任务；请先运行 qwen_audioread.py submit ... --outdir 同一目录。', 'not_submitted')
    audio = Path(str(meta.get('audio', '')))
    audio_sha = meta.get('audioSha256')
    try:
        sync_playwright = _require_playwright()
        from whisper_queue import WhisperQueueLease
        profile = Path(meta.get('profileDir') or args.profile_dir).expanduser()
        with WhisperQueueLease(profile.parent / 'browser-queue', poll_interval=0.5):
            with sync_playwright() as pw:
                context = _launch_context(pw, profile, headless=not args.headed)
                try:
                    page = context.pages[0] if context.pages else context.new_page()
                    if meta.get('transcriptUrl'):
                        page.goto(str(meta['transcriptUrl']), wait_until='domcontentloaded', timeout=60000)
                    else:
                        page.goto(AUDIOREAD_URL, wait_until='domcontentloaded', timeout=60000)
                        page.wait_for_timeout(1200)
                        meta['transcriptUrl'] = _wait_for_new_record(page, meta['recordTitle'], int(meta.get('beforeRecordCount', 0)), args.timeout)
                        meta.update(updatedAt=now_iso())
                        _write_json(meta_path, meta)
                        page.goto(str(meta['transcriptUrl']), wait_until='domcontentloaded', timeout=60000)
                    meta.update(status='waiting', updatedAt=now_iso())
                    _write_json(meta_path, meta)
                    _wait_for_transcript_page(page, args.timeout)
                    duration_seconds = _page_audio_duration(page)
                    meta.update(durationSeconds=duration_seconds, updatedAt=now_iso())
                    _write_json(meta_path, meta)
                    downloads = _download_results(page, outdir)
                    meta.update(downloads=[str(x) for x in downloads], updatedAt=now_iso())
                    _write_json(meta_path, meta)
                    transcript, segments = _pick_transcript(downloads)
                    _write_qwen_local(outdir / 'qwen_local.json', audio, audio_sha, segments, duration_seconds)
                    meta.update(status='success', transcriptSource=str(transcript),
                                segmentCount=len(segments), finishedAt=now_iso(), updatedAt=now_iso())
                    _write_json(meta_path, meta)
                finally:
                    context.close()
        print(json.dumps(meta, ensure_ascii=False))
        return 0
    except QwenAudioreadError as exc:
        meta.update(status=exc.status, error=str(exc), updatedAt=now_iso())
        _write_json(meta_path, meta)
        print('QWEN_AUDIOREAD_ERROR: %s' % exc, file=sys.stderr, flush=True)
        return 2
    except Exception as exc:
        meta.update(status='failed', error='%s: %s' % (type(exc).__name__, exc), updatedAt=now_iso())
        _write_json(meta_path, meta)
        print('QWEN_AUDIOREAD_ERROR: %s: %s' % (type(exc).__name__, exc), file=sys.stderr, flush=True)
        return 1


def cmd_run(args):
    rc = cmd_submit(args)
    if rc != 0:
        return rc
    return cmd_collect(argparse.Namespace(outdir=args.outdir, timeout=args.timeout,
                                          profile_dir=args.profile_dir, headed=args.headed))

def cmd_check(_args):
    try:
        __import__('playwright')
        installed = True
    except ImportError:
        installed = False
    print(json.dumps({
        'playwrightInstalled': installed,
        'venvPython': str(venv_python()),
        'venvExists': venv_python().is_file(),
        'chromeAvailable': _chrome_available(),
        'profileDir': str(default_profile_dir()),
        'profileExists': default_profile_dir().is_dir(),
        'consent': has_upload_consent(),
    }, ensure_ascii=False, indent=2))
    return 0 if installed else 1


def cmd_consent(args):
    if not args.yes:
        print('需要 --yes 确认后才记录云端上传许可。', file=sys.stderr)
        return 2
    path = write_upload_consent()
    print('已记录向千问云端上传录音副本的许可：%s' % path)
    return 0


def main(argv=None):
    _maybe_reexec_in_venv()
    parser = argparse.ArgumentParser(description='千问「音视频速读」网页桥接：登录、上传录音副本、等待并下载第二转录稿')
    sub = parser.add_subparsers(dest='command', required=True)
    login = sub.add_parser('login', help='打开有界面的浏览器，扫码登录千问，登录态保存在专用配置目录')
    login.add_argument('--profile-dir', default=str(default_profile_dir()))
    login.add_argument('--timeout', type=int, default=600)
    login.set_defaults(func=cmd_login)
    run = sub.add_parser('run', help='兼容入口：上传音频副本，等待千问结果并生成 qwen_local.json')
    run.add_argument('audio')
    run.add_argument('--outdir', required=True)
    run.add_argument('--language', choices=tuple(LANGUAGE_LABELS), default='zh')
    run.add_argument('--speaker', choices=SPEAKER_CHOICES, default='auto')
    run.add_argument('--timeout', type=int, default=DEFAULT_TIMEOUT_SECONDS)
    run.add_argument('--profile-dir', default=str(default_profile_dir()))
    run.add_argument('--headed', action='store_true')
    run.add_argument('--force', action='store_true')
    run.set_defaults(func=cmd_run)
    submit = sub.add_parser('submit', help='只上传并提交千问任务，然后立即返回（可与 Whisper 同时运行）')
    submit.add_argument('audio')
    submit.add_argument('--outdir', required=True)
    submit.add_argument('--language', choices=tuple(LANGUAGE_LABELS), default='zh')
    submit.add_argument('--speaker', choices=SPEAKER_CHOICES, default='auto')
    submit.add_argument('--timeout', type=int, default=DEFAULT_TIMEOUT_SECONDS)
    submit.add_argument('--profile-dir', default=str(default_profile_dir()))
    submit.add_argument('--headed', action='store_true')
    submit.add_argument('--force', action='store_true')
    submit.set_defaults(func=cmd_submit)
    collect = sub.add_parser('collect', help='收取已提交的千问任务，下载并生成 qwen_local.json')
    collect.add_argument('--outdir', required=True)
    collect.add_argument('--timeout', type=int, default=DEFAULT_TIMEOUT_SECONDS)
    collect.add_argument('--profile-dir', default=str(default_profile_dir()))
    collect.add_argument('--headed', action='store_true')
    collect.set_defaults(func=cmd_collect)
    check = sub.add_parser('check', help='检查 Playwright 是否安装、登录配置目录和授权状态')
    check.set_defaults(func=cmd_check)
    consent = sub.add_parser('consent', help='记录用户同意向千问云端上传录音副本')
    consent.add_argument('--yes', action='store_true')
    consent.set_defaults(func=cmd_consent)
    args = parser.parse_args(argv)
    try:
        return args.func(args)
    except QwenAudioreadError as exc:
        print('QWEN_AUDIOREAD_ERROR: %s' % exc, file=sys.stderr, flush=True)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())

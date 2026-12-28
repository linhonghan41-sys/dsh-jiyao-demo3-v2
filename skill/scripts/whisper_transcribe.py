#!/usr/bin/env python3
"""Local faster-whisper transcription for jiyao-demo3.

Pick a CUDA/MPS GPU when available; fall back to CPU only when a GPU attempt
fails. Output JSON keeps timestamps and the runtime provenance needed for later
crosschecking and speaker assignment.
"""
from __future__ import annotations

import argparse
import datetime
import gc
import json
import os
import signal
import sys
import threading
import time
from pathlib import Path

from whisper_env import detect_devices, discover_models
from whisper_queue import QueueInterrupted, WhisperQueueLease


RUN_SCHEMA = "jiyao-demo3.whisper-run.v1"


class WhisperInterrupted(BaseException):
    """The user or host stopped this transcription; its model must be released."""

    def __init__(self, source="interrupted"):
        self.source = source
        super().__init__(source)


def _now_ms():
    return int(time.time() * 1000)


def _default_run_dir():
    configured = os.environ.get("JIYAO_WHISPER_RUN_DIR")
    if configured:
        return Path(configured).expanduser()
    dsh_home = os.environ.get("DSH_HOME")
    base = Path(dsh_home).expanduser() if dsh_home else Path.home() / ".dsh"
    return base / "dsh-jiyao-demo3-v2" / "whisper-runs"


def _default_run_state_path():
    return _default_run_dir() / ("run-%s.json" % os.getpid())


def _write_run_state(state_path, state):
    """Best-effort activity record used by the plugin's release control."""
    state["updatedAt"] = _now_ms()
    try:
        state_path = Path(state_path)
        state_path.parent.mkdir(parents=True, exist_ok=True)
        temporary = state_path.with_name(state_path.name + ".%s.tmp" % os.getpid())
        temporary.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(temporary, state_path)
    except OSError:
        pass


def _save_run_state(state, state_path):
    if state is not None and state_path is not None:
        _write_run_state(state_path, state)


def _install_interrupt_handlers(state):
    previous = {}

    def handle(signum, _frame):
        try:
            name = signal.Signals(signum).name
        except Exception:
            name = str(signum)
        state["interruptSource"] = "signal:%s" % name
        raise WhisperInterrupted("signal:%s" % name)

    for name in ("SIGINT", "SIGTERM", "SIGHUP"):
        sig = getattr(signal, name, None)
        if sig is None:
            continue
        try:
            previous[sig] = signal.signal(sig, handle)
        except (OSError, ValueError):
            pass
    return previous


def _restore_interrupt_handlers(previous):
    for sig, handler in previous.items():
        try:
            signal.signal(sig, handler)
        except (OSError, ValueError):
            pass


def _watch_stop_file(stop_file, stop_event):
    """Fallback release channel when the host cannot deliver a signal directly."""
    while not stop_event.wait(0.2):
        try:
            if stop_file.exists():
                os.kill(os.getpid(), signal.SIGTERM)
                return
        except Exception:
            return


def _release_runtime_cache():
    """Drop cached CUDA/MPS blocks owned by torch, if torch is loaded."""
    try:
        import torch
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            if hasattr(torch.cuda, "ipc_collect"):
                torch.cuda.ipc_collect()
        if (hasattr(torch, "mps") and hasattr(torch.backends, "mps")
                and torch.backends.mps.is_available() and hasattr(torch.mps, "empty_cache")):
            torch.mps.empty_cache()
    except Exception:
        pass


def _choose(args, detected):
    if args.device == "auto":
        rec = detected["recommended"]
        device, ctype = rec["device"], rec["compute_type"]
    else:
        device = args.device
        if args.compute_type != "auto":
            ctype = args.compute_type
        elif device == "cpu":
            ctype = "int8"
        else:
            ctype = "float16"
    if args.compute_type != "auto":
        ctype = args.compute_type
    return device, ctype


def _pick_model(workspace, explicit):
    if explicit:
        p = Path(explicit).expanduser().resolve()
        if not ((p / "model.bin").is_file() and (p / "config.json").is_file()):
            raise ValueError("--model-dir 不是本地 CTranslate2 Whisper 模型目录: %s" % p)
        return p
    models = discover_models(workspace)
    if not models:
        raise ValueError("未找到本地 Whisper 模型。先运行 whisper_env.py probe，再按需征得同意后 install。")
    return models[0]


def _row(seg, base, with_words):
    r = {"start": round(base + float(seg.start), 2), "end": round(base + float(seg.end), 2),
         "text": (seg.text or "").strip()}
    if with_words:
        r["words"] = [{"start": round(base + float(w.start), 2),
                        "end": round(base + float(w.end), 2), "word": w.word}
                       for w in (getattr(seg, "words", None) or [])]
    return r


def transcribe(audio, workspace, model_dir, args, run_state=None, run_state_path=None, stop_file=None):
    try:
        from faster_whisper import WhisperModel
    except ModuleNotFoundError as exc:
        raise SystemExit("缺少 faster-whisper 运行库。先运行 whisper_env.py probe，并按需征得同意后 install。") from exc

    detected = detect_devices()
    device, ctype = _choose(args, detected)
    threads = args.cpu_threads or detected["cpu"].get("threads", 1)
    if run_state is not None:
        run_state.update(device=device, computeType=ctype, cpuThreads=threads)
        _save_run_state(run_state, run_state_path)

    attempts = [(device, ctype)]
    if device != "cpu":
        attempts.append(("cpu", "int8"))

    rows = None
    info = None
    used_device = None
    used_ctype = None
    fallback = None
    model = None
    segs = None
    try:
        for i, (dev, ct) in enumerate(attempts):
            t0 = time.time()
            if run_state is not None:
                run_state.update(phase="loading", device=dev, computeType=ct, attempt=i + 1)
                _save_run_state(run_state, run_state_path)
            try:
                model = WhisperModel(str(model_dir), device=dev, compute_type=ct,
                                     cpu_threads=threads, local_files_only=True)
                print("model loaded: device=%s compute_type=%s (%.1fs)" % (dev, ct, time.time()-t0),
                      file=sys.stderr, flush=True)
                if run_state is not None:
                    run_state.update(phase="transcribing", modelLoadedAt=_now_ms())
                    _save_run_state(run_state, run_state_path)
                segs, info = model.transcribe(
                    str(audio), language=None if args.language == "auto" else args.language,
                    beam_size=args.beam_size, vad_filter=bool(args.vad),
                    word_timestamps=bool(args.word_timestamps),
                    initial_prompt=args.initial_prompt or None,
                )
                duration = float(getattr(info, "duration", 0.0) or 0.0)
                if run_state is not None:
                    run_state.update(
                        durationSeconds=round(duration, 2),
                        language=getattr(info, "language", args.language),
                        languageProbability=round(float(getattr(info, "language_probability", 0.0) or 0.0), 4),
                    )
                    _save_run_state(run_state, run_state_path)
                rows = []
                last_saved = 0.0
                for seg in segs:
                    if stop_file is not None and stop_file.exists():
                        raise WhisperInterrupted("stop-file")
                    rows.append(_row(seg, 0.0, args.word_timestamps))
                    if run_state is not None:
                        processed = float(getattr(seg, "end", 0.0) or 0.0)
                        run_state["segments"] = len(rows)
                        run_state["processedSeconds"] = round(processed, 2)
                        if duration > 0:
                            run_state["progress"] = round(min(1.0, processed / duration), 4)
                        now = time.monotonic()
                        if now - last_saved >= 0.5:
                            _save_run_state(run_state, run_state_path)
                            last_saved = now
                used_device, used_ctype = dev, ct
                break
            except WhisperInterrupted:
                raise
            except Exception as exc:  # GPU may be visible but unusable; retry CPU once.
                segs = None
                model = None
                gc.collect()
                _release_runtime_cache()
                if i + 1 < len(attempts):
                    fallback = "%s: %s" % (type(exc).__name__, exc)
                    print("GPU transcription failed, retrying on CPU: " + fallback, file=sys.stderr, flush=True)
                    if run_state is not None:
                        run_state["deviceFallbackReason"] = fallback
                    continue
                raise

        if rows is None or info is None:
            raise RuntimeError("transcription produced no result")
        if run_state is not None:
            run_state.update(phase="finishing", progress=1.0, segments=len(rows))
            _save_run_state(run_state, run_state_path)
        return {
            "schema": "jiyao-demo3.transcript.v1",
            "created_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
            "audio": str(audio),
            "audio_name": Path(audio).name,
            "duration": round(float(getattr(info, "duration", 0.0) or 0.0), 2),
            "language": getattr(info, "language", args.language),
            "language_probability": round(float(getattr(info, "language_probability", 0.0) or 0.0), 4),
            "model": {"name": model_dir.name, "dir": str(model_dir)},
            "device_requested": args.device,
            "device_used": used_device,
            "compute_type_used": used_ctype,
            "device_fallback_reason": fallback,
            "vad_filter": bool(args.vad),
            "segments": rows,
        }
    finally:
        if segs is not None:
            try:
                segs.close()
            except Exception:
                pass
            segs = None
        model = None
        gc.collect()
        _release_runtime_cache()
        if run_state is not None:
            run_state["modelReleased"] = True
            run_state["releasedAt"] = _now_ms()
            _save_run_state(run_state, run_state_path)


def main():
    ap = argparse.ArgumentParser(description="jiyao-demo3 本地 Whisper 转录")
    ap.add_argument("audio")
    ap.add_argument("--workspace", default=".")
    ap.add_argument("--model-dir", default="")
    ap.add_argument("--language", default="zh")
    ap.add_argument("--device", choices=("auto", "cuda", "mps", "cpu"), default="auto")
    ap.add_argument("--compute-type", default="auto")
    ap.add_argument("--beam-size", type=int, default=5)
    ap.add_argument("--cpu-threads", type=int, default=0)
    ap.add_argument("--vad", action="store_true", help="启用 VAD 过滤")
    ap.add_argument("--word-timestamps", action="store_true")
    ap.add_argument("--initial-prompt", default="")
    ap.add_argument("--output", default="whisper_local.json")
    ap.add_argument("--run-state", default="", help="内部使用：运行状态文件路径")
    args = ap.parse_args()

    audio = Path(args.audio)
    if not audio.is_file():
        raise SystemExit("音频文件不存在：" + str(audio))
    workspace = Path(args.workspace).expanduser().resolve()
    model_dir = _pick_model(workspace, args.model_dir)
    out = Path(args.output)
    state_path = Path(args.run_state).expanduser() if args.run_state else _default_run_state_path()
    stop_file = state_path.with_suffix(".stop")
    try:
        stop_file.unlink()
    except OSError:
        pass
    state = {
        "schema": RUN_SCHEMA,
        "pid": os.getpid(),
        "ppid": os.getppid(),
        "sessionId": os.environ.get("DSH_SESSION_ID") or None,
        "workspace": str(workspace),
        "audio": str(audio),
        "audioName": audio.name,
        "output": str(out),
        "modelDir": str(model_dir),
        "deviceRequested": args.device,
        "phase": "starting",
        "progress": 0.0,
        "segments": 0,
        "startedAt": _now_ms(),
        "modelReleased": False,
        "stopFile": str(stop_file),
    }
    _write_run_state(state_path, state)
    previous_handlers = _install_interrupt_handlers(state)
    stop_event = threading.Event()
    watcher = threading.Thread(target=_watch_stop_file, args=(stop_file, stop_event), daemon=True)
    watcher.start()
    queue_lease = None
    try:
        if stop_file.exists():
            raise WhisperInterrupted("stop-file")
        queue_lease = WhisperQueueLease(state_path.parent / "queue", stop_file=stop_file)

        def on_queue_wait(position, total):
            state.update(phase="queued", queuePosition=position, queueLength=total, queueUpdatedAt=_now_ms())
            _save_run_state(state, state_path)

        queue_lease.acquire(on_queue_wait)
        state.update(phase="starting", queuePosition=None, queueLength=None)
        _save_run_state(state, state_path)
        result = transcribe(
            audio, workspace, model_dir, args,
            run_state=state, run_state_path=state_path, stop_file=stop_file,
        )
        queue_lease.release()
        queue_lease = None
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
        state.update(phase="finished", progress=1.0, outputReady=True, finishedAt=_now_ms())
        print("转录完成：%d 段，时长 %.1f 秒，设备 %s / %s → %s" % (
            len(result["segments"]), result["duration"], result["device_used"],
            result["compute_type_used"], out))
        if result["device_fallback_reason"]:
            print("注意：GPU 转录失败，已回退 CPU，原因：" + result["device_fallback_reason"], file=sys.stderr)
    except (WhisperInterrupted, QueueInterrupted) as exc:
        state.update(phase="interrupted", finishedAt=_now_ms(), interruptedBy=str(exc), exitCode=130)
        print("Whisper 转录已中断；Whisper 模型已释放。", file=sys.stderr, flush=True)
        raise SystemExit(130)
    except Exception as exc:
        state.update(phase="error", finishedAt=_now_ms(), error="%s: %s" % (type(exc).__name__, exc))
        raise
    finally:
        if queue_lease is not None:
            queue_lease.release()
        stop_event.set()
        _restore_interrupt_handlers(previous_handlers)
        try:
            watcher.join(timeout=0.5)
        except Exception:
            pass
        if state.get("phase") not in ("finished", "interrupted", "error"):
            state["phase"] = "error"
        state["finishedAt"] = state.get("finishedAt") or _now_ms()
        state["modelReleased"] = True
        state["releasedAt"] = state.get("releasedAt") or _now_ms()
        _save_run_state(state, state_path)


if __name__ == "__main__":
    main()

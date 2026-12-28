#!/usr/bin/env python3
"""Generic local Whisper environment probe and opt-in installer for jiyao-demo3.

This script only inspects state by default. It never downloads a model unless the
caller explicitly runs the "install" subcommand after user approval.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import platform
import subprocess
import sys
import time
from pathlib import Path

WORK_DIR = ".jiyao_whisper"
DEFAULT_MODEL = "large-v3-turbo"
DEFAULT_REPO = "mobiuslabsgmbh/faster-whisper-large-v3-turbo"


def is_model_dir(path):
    """Return True when path looks like a local CTranslate2 Whisper model."""
    p = Path(path)
    return (p / "model.bin").is_file() and (p / "config.json").is_file()


def _hf_snapshot_models():
    hub = os.environ.get("HF_HUB_CACHE")
    if not hub:
        hub = str(Path.home() / ".cache" / "huggingface" / "hub")
    hp = Path(hub)
    if not hp.is_dir():
        return []
    out = []
    for repo in hp.glob("models--*"):
        snaps = repo / "snapshots"
        if snaps.is_dir():
            for snap in snaps.iterdir():
                if is_model_dir(snap):
                    out.append(snap)
    return out


def discover_models(workspace, extra_dirs=None):
    """Find candidate local Whisper model directories without running a model."""
    ws = Path(workspace).expanduser().resolve()
    candidates = []
    seen = set()

    def add(p):
        try:
            p = Path(p).expanduser().resolve()
        except OSError:
            return
        key = str(p)
        if key in seen:
            return
        seen.add(key)
        if is_model_dir(p):
            candidates.append(p)

    for root in (ws / WORK_DIR / "models", ws / "whisper" / "models", ws / "models"):
        if root.is_dir():
            add(root)
            for child in root.iterdir():
                if child.is_dir():
                    add(child)
    for d in (extra_dirs or []):
        add(d)
    for p in _hf_snapshot_models():
        add(p)
    return candidates


def _venv_python(workspace):
    venv = Path(workspace).expanduser().resolve() / WORK_DIR / "venv"
    for p in (venv / "bin" / "python", venv / "Scripts" / "python.exe"):
        if p.is_file():
            return p
    return None


def runtime_state(workspace):
    cur = importlib.util.find_spec("faster_whisper") is not None
    vp = _venv_python(workspace)
    vok = False
    if vp:
        try:
            r = subprocess.run([str(vp), "-c", "import faster_whisper"], timeout=30,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            vok = r.returncode == 0
        except Exception:
            vok = False
    return {
        "current_python_has_faster_whisper": cur,
        "workspace_venv_exists": bool(vp),
        "workspace_venv_python": str(vp) if vp else "",
        "workspace_venv_has_faster_whisper": vok,
        "ready": cur or vok,
    }


def detect_devices():
    """Return CPU/GPU availability and a recommended device for faster-whisper."""
    cuda_count = 0
    cuda_source = ""
    try:
        import ctranslate2
        if hasattr(ctranslate2, "get_cuda_device_count"):
            cuda_count = int(ctranslate2.get_cuda_device_count())
            cuda_source = "ctranslate2"
    except Exception:
        pass

    torch_cuda = False
    torch_mps = False
    try:
        import torch
        torch_cuda = bool(torch.cuda.is_available())
        if hasattr(torch.backends, "mps"):
            torch_mps = bool(torch.backends.mps.is_available())
        if torch_cuda and cuda_count == 0:
            cuda_count = 1
            cuda_source = "torch"
    except Exception:
        pass

    mps = torch_mps
    mps_source = "torch" if torch_mps else ""
    if (not mps and platform.system() == "Darwin"
            and platform.machine().lower() in ("arm64", "aarch64")):
        # Apple Silicon usually exposes MPS; the transcription runner still tries
        # the device and falls back to CPU if the local runtime cannot use it.
        mps = True
        mps_source = "platform"

    if cuda_count > 0:
        rec = {"device": "cuda", "compute_type": "float16", "reason": "CUDA GPU available"}
    elif mps:
        rec = {"device": "mps", "compute_type": "float16", "reason": "Apple MPS GPU available"}
    else:
        rec = {"device": "cpu", "compute_type": "int8", "reason": "no GPU detected"}
    return {
        "cpu": {"available": True, "threads": os.cpu_count() or 1},
        "cuda": {"available": cuda_count > 0, "count": cuda_count, "source": cuda_source},
        "mps": {"available": mps, "source": mps_source},
        "recommended": rec,
    }


def probe_environment(workspace, extra_dirs=None):
    ws = Path(workspace).expanduser().resolve()
    models = discover_models(ws, extra_dirs)
    rt = runtime_state(ws)
    dev = detect_devices()
    return {
        "workspace": str(ws),
        "model_ready": bool(models),
        "runtime_ready": bool(rt["ready"]),
        "ready": bool(models) and bool(rt["ready"]),
        "models": [{"name": p.name, "path": str(p), "bytes": (p / "model.bin").stat().st_size}
                   for p in models],
        "runtime": rt,
        "devices": dev,
    }


def _run(cmd):
    print("RUN:", " ".join(str(x) for x in cmd), file=sys.stderr, flush=True)
    subprocess.run(cmd, check=True)


def install(workspace, repo_id=DEFAULT_REPO, model_name=DEFAULT_MODEL):
    """Install faster-whisper and one model under the current workspace.

    The caller must have obtained the user's permission before invoking this.
    """
    ws = Path(workspace).expanduser().resolve()
    root = ws / WORK_DIR
    venv = root / "venv"
    model_dir = root / "models" / model_name
    root.mkdir(parents=True, exist_ok=True)

    vp = _venv_python(ws)
    if not vp:
        _run([sys.executable, "-m", "venv", str(venv)])
        vp = _venv_python(ws)
    if not vp:
        raise RuntimeError("无法创建或找到工作区虚拟环境")

    # Make sure the isolated environment has the local inference runtime.
    _run([str(vp), "-m", "pip", "install", "--upgrade", "pip"])
    _run([str(vp), "-m", "pip", "install", "faster-whisper"])

    if not is_model_dir(model_dir):
        model_dir.parent.mkdir(parents=True, exist_ok=True)
        code = ("from huggingface_hub import snapshot_download; "
                "snapshot_download(repo_id=%r, local_dir=%r)" % (repo_id, str(model_dir)))
        _run([str(vp), "-c", code])
    if not is_model_dir(model_dir):
        raise RuntimeError("模型下载后仍未找到 model.bin/config.json: " + str(model_dir))

    manifest = root / "manifest.json"
    manifest.write_text(json.dumps({
        "model_name": model_name, "repo_id": repo_id,
        "model_dir": str(model_dir), "installed_at": int(time.time()),
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    return {
        "workspace": str(ws), "venv_python": str(vp),
        "model_dir": str(model_dir), "manifest": str(manifest),
    }


def main():
    ap = argparse.ArgumentParser(description="jiyao-demo3 本地 Whisper 环境检查/安装")
    sp = ap.add_subparsers(dest="cmd", required=True)
    p = sp.add_parser("probe", help="只读检查本地模型、运行库和 CPU/GPU")
    p.add_argument("--workspace", default=".")
    p.add_argument("--model-dir", action="append", default=[])
    p.add_argument("--json-out")
    i = sp.add_parser("install", help="在用户同意后安装 faster-whisper 与模型到当前工作区")
    i.add_argument("--workspace", default=".")
    i.add_argument("--repo-id", default=DEFAULT_REPO)
    i.add_argument("--model-name", default=DEFAULT_MODEL)
    args = ap.parse_args()

    if args.cmd == "probe":
        out = probe_environment(args.workspace, args.model_dir)
        text = json.dumps(out, ensure_ascii=False, indent=2)
        if args.json_out:
            Path(args.json_out).write_text(text, encoding="utf-8")
        print(text)
        return

    out = install(args.workspace, args.repo_id, args.model_name)
    print(json.dumps(out, ensure_ascii=False, indent=2))
    print("下一步：用返回的 venv_python 运行 whisper_transcribe.py。", file=sys.stderr)


if __name__ == "__main__":
    main()

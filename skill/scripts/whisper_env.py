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
import re
import subprocess
import sys
import time
from pathlib import Path

WORK_DIR = ".jiyao_whisper"
DEFAULT_MODEL = "large-v3-turbo"
DEFAULT_REPO = "mobiuslabsgmbh/faster-whisper-large-v3-turbo"

# Models are CTranslate2/faster-whisper conversions so they can be installed and
# loaded by the existing transcription runner. Sizes are approximate download
# sizes; speed/quality ranks are relative within this catalog, not WER values.
MODEL_CATALOG = (
    {
        "id": "large-v3-turbo", "name": "large-v3-turbo",
        "repo_id": "mobiuslabsgmbh/faster-whisper-large-v3-turbo",
        "size_mb": 1540, "params": "809M", "quality": 5.0, "speed": 4.5,
    },
    {
        "id": "large-v3", "name": "large-v3",
        "repo_id": "Systran/faster-whisper-large-v3",
        "size_mb": 3090, "params": "1.55B", "quality": 6.0, "speed": 1.8,
    },
    {
        "id": "medium", "name": "medium",
        "repo_id": "Systran/faster-whisper-medium",
        "size_mb": 1530, "params": "769M", "quality": 4.4, "speed": 2.6,
    },
    {
        "id": "small", "name": "small",
        "repo_id": "Systran/faster-whisper-small",
        "size_mb": 484, "params": "244M", "quality": 3.4, "speed": 5.0,
    },
    {
        "id": "base", "name": "base",
        "repo_id": "Systran/faster-whisper-base",
        "size_mb": 145, "params": "74M", "quality": 2.2, "speed": 8.0,
    },
    {
        "id": "tiny", "name": "tiny",
        "repo_id": "Systran/faster-whisper-tiny",
        "size_mb": 75, "params": "39M", "quality": 1.2, "speed": 10.0,
    },
)
MODEL_BY_ID = {model["id"]: model for model in MODEL_CATALOG}

# Alternative ordering per recommended model: recommended first, then the most
# sensible trade-offs for that memory/GPU class.
CANDIDATE_ORDER = {
    "large-v3-turbo": ["large-v3-turbo", "medium", "small", "large-v3", "base", "tiny"],
    "small": ["small", "base", "medium", "large-v3-turbo", "tiny", "large-v3"],
    "medium": ["medium", "large-v3-turbo", "small", "large-v3", "base", "tiny"],
    "large-v3": ["large-v3", "large-v3-turbo", "medium", "small", "base", "tiny"],
    "base": ["base", "small", "tiny", "medium", "large-v3-turbo", "large-v3"],
}

# Fallback GPU core counts when system_profiler is unavailable or slow.
_ESTIMATED_GPU_CORES = {
    (1, "base"): 8, (1, "pro"): 16, (1, "max"): 32, (1, "ultra"): 48,
    (2, "base"): 10, (2, "pro"): 19, (2, "max"): 38, (2, "ultra"): 76,
    (3, "base"): 10, (3, "pro"): 18, (3, "max"): 40, (3, "ultra"): 80,
    (4, "base"): 10, (4, "pro"): 20, (4, "max"): 40,
    (5, "base"): 10, (5, "pro"): 20, (5, "max"): 40,
}

# Approximate unified-memory bandwidth in GB/s; used only for fit scoring.
_MEMORY_BANDWIDTH = {
    (1, "base"): 68, (1, "pro"): 200, (1, "max"): 400, (1, "ultra"): 800,
    (2, "base"): 100, (2, "pro"): 200, (2, "max"): 400, (2, "ultra"): 800,
    (3, "base"): 100, (3, "pro"): 150, (3, "max"): 400, (3, "ultra"): 800,
    (4, "base"): 120, (4, "pro"): 273, (4, "max"): 546,
    (5, "base"): 153, (5, "pro"): 307, (5, "max"): 600, (5, "ultra"): 800,
}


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


def _sysctl(name):
    try:
        proc = subprocess.run(["sysctl", "-n", name], timeout=3, capture_output=True, text=True)
        if proc.returncode == 0:
            return proc.stdout.strip()
    except Exception:
        pass
    return ""


def _apple_gpu_cores(chip_name):
    """Read the actual GPU core count from system_profiler on macOS."""
    try:
        proc = subprocess.run(
            ["system_profiler", "SPDisplaysDataType", "-json"],
            timeout=4, capture_output=True, text=True,
        )
        data = json.loads(proc.stdout or "{}")
        for item in data.get("SPDisplaysDataType", []):
            cores = item.get("sppci_cores")
            if isinstance(cores, int) and cores > 0:
                return cores
            if isinstance(cores, str) and cores.isdigit() and int(cores) > 0:
                return int(cores)
    except Exception:
        pass
    return 0


def _parse_chip(chip_name):
    """Return (generation, tier) from names such as 'Apple M5 Pro'."""
    name = chip_name or ""
    match = re.search(r"\bM(\d+)\b", name, re.IGNORECASE)
    generation = int(match.group(1)) if match else 0
    lower = name.lower()
    if "ultra" in lower:
        tier = "ultra"
    elif "max" in lower:
        tier = "max"
    elif "pro" in lower:
        tier = "pro"
    else:
        tier = "base"
    return generation, tier


def detect_host():
    """Detect the machine's chip, GPU cores and unified memory without a GPU run."""
    system = platform.system()
    arch = platform.machine().lower()
    apple = system == "Darwin" and arch in ("arm64", "aarch64")
    chip = ""
    gpu_cores = 0
    memory_bytes = 0
    gen, tier = 0, "base"
    if apple:
        chip = _sysctl("machdep.cpu.brand_string") or "Apple Silicon"
        raw_mem = _sysctl("hw.memsize") or ""
        try:
            memory_bytes = int(raw_mem)
        except ValueError:
            memory_bytes = 0
        gen, tier = _parse_chip(chip)
        gpu_cores = _apple_gpu_cores(chip) or _ESTIMATED_GPU_CORES.get((gen, tier), 0)
    else:
        chip = platform.processor() or platform.machine() or "Unknown CPU"
        try:
            memory_bytes = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
        except Exception:
            memory_bytes = 0
    memory_gb = round(memory_bytes / (1024 ** 3), 1) if memory_bytes else 0.0
    bandwidth = _MEMORY_BANDWIDTH.get((gen, tier), 0) if apple else 0
    return {
        "platform": system,
        "architecture": arch,
        "appleSilicon": apple,
        "chip": chip,
        "generation": gen,
        "tier": tier,
        "gpuCores": gpu_cores,
        "memoryGb": memory_gb,
        "memoryBandwidthGbps": bandwidth,
        "acceleration": "mps" if apple else "cpu",
    }


def _format_memory(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return "0"
    return str(int(number)) if number.is_integer() else ("%.1f" % number)


def recommend_models(host=None):
    """Pick a speed/quality-balanced model and order candidates for the host."""
    host = dict(host or detect_host())
    memory = float(host.get("memoryGb") or 0)
    if host.get("appleSilicon"):
        generation = int(host.get("generation") or 0)
        tier = str(host.get("tier") or "base")
        gpu = int(host.get("gpuCores") or 0)
        # M1 base (8/16 GB) is still memory-bandwidth limited; small is the
        # safer speed/quality balance. Modern base chips with 16 GB+ and all
        # Pro/Max/Ultra chips can run the 809M turbo model efficiently.
        modern = tier in ("pro", "max", "ultra") or (generation >= 2 and gpu >= 8)
        if memory >= 15.5 and modern:
            recommended = "large-v3-turbo"
            reason_key = "whisper.fit.appleTurbo"
        else:
            recommended = "small"
            reason_key = "whisper.fit.appleSmall"
    else:
        if memory >= 16:
            recommended = "medium"
            reason_key = "whisper.fit.generic"
        elif memory >= 8:
            recommended = "small"
            reason_key = "whisper.fit.generic"
        else:
            recommended = "base"
            reason_key = "whisper.fit.genericLow"
    order = CANDIDATE_ORDER.get(recommended, [m["id"] for m in MODEL_CATALOG])
    models = []
    for model_id in order:
        spec = MODEL_BY_ID[model_id]
        models.append({
            "id": spec["id"],
            "name": spec["name"],
            "repoId": spec["repo_id"],
            "sizeBytes": spec["size_mb"] * 1024 * 1024,
            "params": spec["params"],
            "recommended": model_id == recommended,
            "qualityRank": spec["quality"],
            "speedRank": spec["speed"],
        })
    return {
        "schema": "jiyao-demo3.whisper-models.v1",
        "host": host,
        "recommended": recommended,
        "reasonKey": reason_key,
        "reasonParams": {
            "chip": host.get("chip") or "",
            "gpu": host.get("gpuCores") or 0,
            "memory": _format_memory(memory),
        },
        "models": models,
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


def install(workspace, repo_id=None, model_name=None, model_id=None):
    """Install faster-whisper and one model under the current workspace.

    The caller must have obtained the user's permission before invoking this.
    """
    ws = Path(workspace).expanduser().resolve()
    recommendation = None
    if model_id:
        spec = MODEL_BY_ID.get(model_id)
        if spec is None:
            raise ValueError("未知的 Whisper 模型：%s" % model_id)
        repo_id = repo_id or spec["repo_id"]
        model_name = model_name or spec["name"]
    elif repo_id is None and model_name is None:
        recommendation = recommend_models()
        spec = MODEL_BY_ID[recommendation["recommended"]]
        repo_id = spec["repo_id"]
        model_name = spec["name"]
    else:
        repo_id = repo_id or DEFAULT_REPO
        model_name = model_name or DEFAULT_MODEL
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
        "model_id": model_id or model_name, "model_name": model_name, "repo_id": repo_id,
        "model_dir": str(model_dir), "installed_at": int(time.time()),
        "recommended": (recommendation or {}).get("recommended"),
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    return {
        "workspace": str(ws), "venv_python": str(vp),
        "model_dir": str(model_dir), "manifest": str(manifest),
        "model_id": model_id or model_name, "model_name": model_name, "repo_id": repo_id,
        "recommended": recommendation,
    }


def main():
    ap = argparse.ArgumentParser(description="jiyao-demo3 本地 Whisper 环境检查/安装")
    sp = ap.add_subparsers(dest="cmd", required=True)
    p = sp.add_parser("probe", help="只读检查本地模型、运行库和 CPU/GPU")
    p.add_argument("--workspace", default=".")
    p.add_argument("--model-dir", action="append", default=[])
    p.add_argument("--json-out")
    r = sp.add_parser("recommend", help="检查芯片 GPU/内存并推荐均衡的 Whisper 模型与候选列表")
    r.add_argument("--json-out")
    i = sp.add_parser("install", help="在用户同意后安装 faster-whisper 与模型到当前工作区")
    i.add_argument("--workspace", default=".")
    i.add_argument("--model-id", default=None)
    i.add_argument("--repo-id", default=None)
    i.add_argument("--model-name", default=None)
    args = ap.parse_args()

    if args.cmd == "probe":
        out = probe_environment(args.workspace, args.model_dir)
        text = json.dumps(out, ensure_ascii=False, indent=2)
        if args.json_out:
            Path(args.json_out).write_text(text, encoding="utf-8")
        print(text)
        return

    if args.cmd == "recommend":
        out = recommend_models()
        text = json.dumps(out, ensure_ascii=False, indent=2)
        if args.json_out:
            Path(args.json_out).write_text(text, encoding="utf-8")
        print(text)
        return

    out = install(args.workspace, args.repo_id, args.model_name, args.model_id)
    print(json.dumps(out, ensure_ascii=False, indent=2))
    print("下一步：用返回的 venv_python 运行 whisper_transcribe.py。", file=sys.stderr)


if __name__ == "__main__":
    main()

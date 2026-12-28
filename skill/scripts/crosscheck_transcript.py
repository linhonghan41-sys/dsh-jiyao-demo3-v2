#!/usr/bin/env python3
"""Crosscheck a local Whisper transcript against another model's transcript.

The report is advisory: it lists numeric / token-level candidates for review,
but never automatically rewrites the primary transcript.
"""
from __future__ import annotations

import argparse
import local_compare
import json
import re
import sys
import unicodedata
from collections import Counter
from difflib import SequenceMatcher
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
HEADER = re.compile(r"^(发言人\s*\d+)\s+(\d{1,2}:\d{2}(?::\d{2})?)$")
TIME = re.compile(r"(\d{1,2}:\d{2})(?::(\d{2}))?")


def _norm(s):
    return unicodedata.normalize("NFKC", str(s)).casefold()


def _sec(t):
    if t is None:
        return None
    if isinstance(t, (int, float)):
        return float(t)
    m = TIME.search(str(t))
    if not m:
        return None
    a = [int(x) for x in m.group(0).split(":")]
    return float(a[0] * 3600 + a[1] * 60 + a[2]) if len(a) == 3 else float(a[0] * 60 + a[1])


def _docx_paras(path):
    with ZipFile(path) as z:
        root = ET.fromstring(z.read("word/document.xml"))
    return ["".join(n.text or "" for n in p.iter(W + "t")) for p in root.iter(W + "p")]


def load_segments(path):
    """Return a list of {start,end,text}, tolerating common transcript formats."""
    p = Path(path)
    suf = p.suffix.lower()
    out = []
    if suf == ".json":
        data = json.loads(p.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            data = data.get("segments") or data.get("turns") or data.get("items") or []
        for x in data:
            if isinstance(x, str):
                out.append({"start": None, "end": None, "text": x})
            else:
                out.append({"start": _sec(x.get("start", x.get("time"))),
                            "end": _sec(x.get("end")),
                            "text": str(x.get("text", x.get("content", "")))})
    elif suf == ".docx":
        paras = _docx_paras(p)
        cur = None
        for raw in paras:
            line = raw.strip()
            m = HEADER.match(line)
            if m:
                if cur:
                    out.append(cur)
                cur = {"speaker": m.group(1), "start": _sec(m.group(2)),
                       "end": None, "text": ""}
            elif cur is not None and line:
                cur["text"] = (cur["text"] + " " + line).strip() if cur["text"] else line
        if cur:
            out.append(cur)
        if not out:
            for line in paras:
                if line.strip():
                    out.append({"start": None, "end": None, "text": line.strip()})
    elif suf in (".srt", ".vtt"):
        txt = p.read_text(encoding="utf-8", errors="replace")
        blocks = re.split(r"\n\s*\n", txt)
        for b in blocks:
            lines = [x.strip() for x in b.splitlines() if x.strip()]
            ti = next((i for i, x in enumerate(lines) if "-->" in x), None)
            if ti is None:
                continue
            a, _, z = lines[ti].partition("-->")
            out.append({"start": _sec(a), "end": _sec(z), "text": " ".join(lines[ti + 1:])})
    else:
        txt = p.read_text(encoding="utf-8", errors="replace")
        for b in re.split(r"\n\s*\n", txt):
            b = " ".join(b.split())
            if b:
                out.append({"start": None, "end": None, "text": b})
    out = [x for x in out if str(x.get("text", "")).strip()]
    if not out:
        raise ValueError("参考转录稿没有可读文本: %s" % p)
    return out


def _num_tokens(text):
    t = _norm(text).replace(",", "").replace("，", "")
    pat = re.compile(r"(?<![A-Za-z0-9])\d+(?:\.\d+)?(?:[%％])?(?:\s?(?:亿元|亿|万元|万|元|美元|年|月|日|倍|成|台|颗|片|张|层|家|个|GB|TB|MB|TOPS|T|W|V|ms|毫秒|秒|分钟|小时|nm|纳米|路|套))?")
    return Counter(re.findall(pat, t))


def _latin_terms(text):
    return set(x.casefold() for x in re.findall(r"[A-Za-z][A-Za-z0-9+./-]{1,}", _norm(text)))


def _overlap_ref(loc, refs):
    if loc.get("start") is not None and loc.get("end") is not None:
        got = [r for r in refs if r.get("start") is not None and r.get("end") is not None
               and min(loc["end"], r["end"]) > max(loc["start"], r["start"])]
        if got:
            return " ".join(r["text"] for r in got)
    return None


def _windows(local, refs):
    """Sweep time-sorted reference intervals once, retaining source order."""
    windows=[None]*len(local)
    def timed(x):
        return x.get('start') is not None and x.get('end') is not None
    ordered=sorted((r for r in refs if timed(r)),key=lambda r:r['start'])
    active=[]; cursor=0
    for i,x in sorted(((i,x) for i,x in enumerate(local) if timed(x)),key=lambda pair:pair[1]['start']):
        while cursor<len(ordered) and ordered[cursor]['start']<x['end']:
            active.append(ordered[cursor]); cursor+=1
        active=[r for r in active if r['end']>x['start']]
        windows[i]=_overlap_ref(x,active)
    return windows

def _low_similarity(local, windows):
    pairs = []
    for i, l in enumerate(local):
        rtext = windows[i]
        if rtext is None:
            continue
        a, b = _norm(l["text"]).replace(" ", ""), _norm(rtext).replace(" ", "")
        ratio = SequenceMatcher(None, a, b).ratio() if (a or b) else 1.0
        if ratio < 0.55:
            pairs.append({"segment": i + 1, "start": l.get("start"), "loc": l["text"],
                          "ref": rtext, "similarity": round(ratio, 3)})
    return pairs


def compare_segments(local, ref):
    loc_text = "\n".join(x["text"] for x in local)
    ref_text = "\n".join(x["text"] for x in ref)
    ln, rn = _num_tokens(loc_text), _num_tokens(ref_text)
    lt, rt = _latin_terms(loc_text), _latin_terms(ref_text)
    windows = _windows(local,ref)
    low = _low_similarity(local, windows)
    return {
        "clause_check": local_compare.compare(local,ref),
        "stats": {"local_segments": len(local), "reference_segments": len(ref),
                  "time_overlap_pairs": sum(x is not None for x in windows),
                  "low_similarity": len(low)},
        "numeric": {
            "local_only": [{"token": k, "count": v} for k, v in
                           sorted(ln.items(), key=lambda kv: (-kv[1], kv[0])) if v>rn[k]][:80],
            "reference_only": [{"token": k, "count": v} for k, v in
                               sorted(rn.items(), key=lambda kv: (-kv[1], kv[0])) if v>ln[k]][:80],
        },
        "latin_terms": {"local_only": sorted(lt - rt)[:120], "reference_only": sorted(rt - lt)[:120]},
        "low_similarity": low[:120],
    }


def _md(report, local_path, ref_path):
    s = report["stats"]
    out = ["# 转录稿 crosscheck 报告", "",
           "- 本地转录：%s" % local_path,
           "- 参考转录：%s" % ref_path,
           "- 本地段数：%d；参考段数：%d；有时间重叠段：%d；低相似段：%d" % (
               s["local_segments"], s["reference_segments"], s["time_overlap_pairs"], s["low_similarity"]),
           "", "> 本报告只列候选差异，不能把参考稿当作正确答案。原音频、上下文和复核记录才是裁决依据。", "",
           "## 数字/比率/单位候选", "",
           "### 本地出现较多（总次数）", ""]
    out[2:2]=local_compare.markdown(report["clause_check"])
    for x in report["numeric"]["local_only"]:
        out.append("- 「%s」×%d" % (x["token"], x["count"]))
    out += ["", "### 参考出现较多（总次数）", ""]
    for x in report["numeric"]["reference_only"]:
        out.append("- 「%s」×%d" % (x["token"], x["count"]))
    out += ["", "## 英文字母术语候选", "",
            "### 只在本地", "", ", ".join(report["latin_terms"]["local_only"]) or "（无）", "",
            "### 只在参考", "", ", ".join(report["latin_terms"]["reference_only"]) or "（无）", "",
            "## 低相似片段（按时间重叠，建议回查）", ""]
    for x in report["low_similarity"]:
        out.append("- 本地段 %d（start=%s，相似度 %s）" % (x["segment"], x["start"], x["similarity"]))
        out.append("  - 本地：%s" % x["loc"].replace("\n", " ")[:500])
        out.append("  - 参考：%s" % x["ref"].replace("\n", " ")[:500])
    out += ["", "## 处置", "",
            "对重点专名、数字、百分比、金额、日期、单位和否定词/限定词逐项复核。能由上下文确定的规范写法可采纳；无法凭文本决定的关键冲突应回听原音频或请用户裁定，并在 verification.json 记录。参考稿不是主稿。", ""]
    return "\n".join(out)


def main():
    ap = argparse.ArgumentParser(description="jiyao-demo3 本地转录与参考转录的 crosscheck")
    ap.add_argument("--local", required=True)
    ap.add_argument("--reference", required=True)
    ap.add_argument("--outdir", required=True)
    args = ap.parse_args()
    local = load_segments(args.local)
    ref = load_segments(args.reference)
    report = compare_segments(local, ref)
    print("局部分句候选差异", len(report["clause_check"]["conflicts"]))
    out = Path(args.outdir)
    out.mkdir(parents=True, exist_ok=True)
    (out / "crosscheck.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "crosscheck.md").write_text(_md(report, args.local, args.reference), encoding="utf-8")
    print("crosscheck 已写入：%s" % out)
    print("数字本地较多 %d 类 / 参考较多 %d 类；低相似段 %d" % (
        len(report["numeric"]["local_only"]), len(report["numeric"]["reference_only"]),
        report["stats"]["low_similarity"]))


if __name__ == "__main__":
    main()

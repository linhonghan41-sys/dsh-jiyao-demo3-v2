#!/usr/bin/env python3
"""Turn a Whisper JSON transcript plus optional speaker assignments into a DOCX.

The DOCX uses repeated "发言人N  时间" headers, which the unchanged
prepare_work.py reader expects. Assignment ranges are 1-based and must cover
every transcript segment exactly once.
"""
from __future__ import annotations

import argparse
import re
import json
import sys
import zipfile
from collections import Counter
from pathlib import Path
from xml.sax.saxutils import escape


def _hms(seconds):
    s = max(0, int(round(float(seconds or 0))))
    h, m, sec = s // 3600, (s % 3600) // 60, s % 60
    if h:
        return "%02d:%02d:%02d" % (h, m, sec)
    return "%02d:%02d" % (m, sec)


def load_segments(path):
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    segs = data.get("segments") if isinstance(data, dict) else data
    if not isinstance(segs, list) or not segs:
        raise ValueError("transcript JSON 没有 segments 数组")
    out = []
    for i, s in enumerate(segs, 1):
        if not isinstance(s, dict) or not str(s.get("text", "")).strip():
            raise ValueError("segment %d 缺少 text" % i)
        out.append(dict(s, text=str(s["text"]).strip()))
    return data, out


def validate_assignments(segs, assignments):
    if assignments is None:
        return None
    if isinstance(assignments, dict):
        speakers = assignments.get("speakers", [])
        ranges = assignments.get("assignments", [])
    else:
        raise ValueError("speaker assignments 必须是对象")
    if not isinstance(speakers, list) or not speakers or not all(isinstance(x, str) for x in speakers):
        raise ValueError("speaker assignments 缺少 speakers 数组")
    if any(not re.fullmatch(r"发言人[1-9][0-9]*",x) for x in speakers):
        raise ValueError("请使用发言人1、发言人2等编号")
    allowed = set(speakers)
    cursor = 1
    n = len(segs)
    for i, r in enumerate(ranges):
        try:
            a, b = int(r["start_segment"]), int(r["end_segment"])
        except Exception:
            raise ValueError("assignment %d 缺 start_segment/end_segment" % i)
        if a != cursor or b < a or b > n:
            raise ValueError("assignment %d 未连续覆盖（应为 %d，实际 %s-%s）" % (i, cursor, a, b))
        if "parts" in r:
            parts=r["parts"]
            if a!=b or "speaker" in r or not isinstance(parts,list) or len(parts)<2:
                raise ValueError("parts 仅适用于单个原始段，至少两部分，不设顶层 speaker")
            if any(not isinstance(p,dict) or p.get("speaker") not in allowed or
                   not isinstance(p.get("text"),str) or not p["text"].strip() for p in parts):
                raise ValueError("段内发言人或文字无效")
            if "".join(p["text"] for p in parts)!=segs[a-1]["text"]:
                raise ValueError("段内拆分必须逐字还原第%d段，保留标点及空格"%a)
        elif r.get("speaker") not in allowed:
            raise ValueError("assignment %d 的 speaker 不在 speakers 中" % i)
        cursor = b + 1
    if cursor != n + 1:
        raise ValueError("speaker assignments 未覆盖全部 %d 段（停在第 %d 段）" % (n, cursor))
    return {"speakers": speakers, "assignments": ranges}


def make_turns(segs, assignments=None):
    if assignments is None:
        return [{"speaker": "发言人1", "time": _hms(s.get("start", 0)), "text": s["text"]}
                for s in segs]
    out = []
    for r in assignments["assignments"]:
        block = segs[int(r["start_segment"])-1:int(r["end_segment"])]
        if "parts" in r:
            for p in r["parts"]:
                out.append({"speaker":p["speaker"],"time":_hms(block[0].get("start",0)),"text":p["text"]})
            continue
        text = "".join(x["text"] for x in block).strip()
        out.append({"speaker": r["speaker"], "time": _hms(block[0].get("start", 0)), "text": text})
    return out


def _xml_paragraph(text, bold=False, size=22):
    rpr = '<w:rPr><w:b/></w:rPr>' if bold else ''
    return ('<w:p><w:r><w:rPr><w:sz w:val="%d"/>%s</w:rPr>'
            '<w:t xml:space="preserve">%s</w:t></w:r></w:p>') % (size, rpr, escape(text))


def write_docx(path, turns, title="访谈逐字稿"):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    paras = [_xml_paragraph(title, True, 30),
             _xml_paragraph("本稿由本地 Whisper 转录生成，未经逐字人工校对。"),
             _xml_paragraph("")];
    for t in turns:
        paras.append(_xml_paragraph("%s %s" % (t["speaker"], t["time"]), True, 22))
        paras.append(_xml_paragraph(t["text"]))
        paras.append(_xml_paragraph(""))
    doc = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
           '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
           '<w:body>' + ''.join(paras) + '</w:body></w:document>')
    ct = ('<?xml version="1.0" encoding="UTF-8"?>'
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
          '<Default Extension="xml" ContentType="application/xml"/>'
          '<Override PartName="/word/document.xml" '
          'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
          '</Types>')
    rels = ('<?xml version="1.0" encoding="UTF-8"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
            'Target="word/document.xml"/></Relationships>')
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", ct)
        z.writestr("_rels/.rels", rels)
        z.writestr("word/document.xml", doc)
    return path


def main():
    ap = argparse.ArgumentParser(description="jiyao-demo3 transcript JSON → 带发言人的 DOCX")
    ap.add_argument("transcript")
    ap.add_argument("--assignments", default="")
    ap.add_argument("--out", required=True)
    ap.add_argument("--title", default="访谈逐字稿")
    args = ap.parse_args()
    data, segs = load_segments(args.transcript)
    asg = None
    if args.assignments:
        asg = validate_assignments(segs, json.loads(Path(args.assignments).read_text(encoding="utf-8")))
    turns = make_turns(segs, asg)
    write_docx(args.out, turns, args.title)
    c = Counter(t["speaker"] for t in turns)
    print("逐字稿：%s；%d 段 → %d 个轮次；%s" % (
        args.out, len(segs), len(turns), "、".join("%s=%d" % x for x in c.most_common())))


if __name__ == "__main__":
    main()

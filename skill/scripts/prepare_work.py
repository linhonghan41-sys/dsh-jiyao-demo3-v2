#!/usr/bin/env python3
"""One-shot DOCX transcript reader for the jiyao-demo3 workflow."""

import json
import re
import sys
import zipfile
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree as ET


W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
HEADER = re.compile(r"^(发言人\s*\d+)\s+(\d{1,2}:\d{2}(?::\d{2})?)$")


def read_docx_paragraphs(path):
    """Read document paragraphs in document order (including tables)."""
    try:
        with zipfile.ZipFile(path) as z:
            if z.testzip() is not None:
                raise ValueError("DOCX 压缩包损坏")
            root = ET.fromstring(z.read("word/document.xml"))
    except KeyError as exc:
        raise ValueError("DOCX 缺少 word/document.xml") from exc
    body = root.find(W + "body")
    if body is None:
        raise ValueError("DOCX 缺少正文")
    return [
        "".join(node.text or "" for node in p.iter(W + "t"))
        for p in body.iter(W + "p")
    ]


def group_turns(paragraphs):
    """Group transcript text under repeating `speaker time` header paragraphs."""
    turns = []
    current = None
    for i, raw in enumerate(paragraphs):
        line = raw.strip()
        m = HEADER.match(line)
        if m:
            if current is not None:
                turns.append(current)
            current = {
                "turn": len(turns) + 1,
                "speaker": m.group(1),
                "time": m.group(2),
                "header_para": i,
                "text": "",
            }
        elif current is not None and line:
            current["text"] = (current["text"] + " " + line).strip() if current["text"] else line
    if current is not None:
        turns.append(current)
    return turns


def prepare(source, work):
    source = Path(source)
    work = Path(work)
    if source.suffix.lower() != ".docx":
        raise ValueError("目前仅接受 DOCX 原稿；其他格式请先保留原结构再处理")
    if not source.is_file():
        raise FileNotFoundError(str(source))
    if work.exists():
        if not work.is_dir():
            raise ValueError("WORK 已存在且不是目录")
        if any(work.iterdir()):
            raise ValueError("WORK 已存在且非空；请使用新的独立工作目录")
    else:
        work.mkdir(parents=True)
    paragraphs = read_docx_paragraphs(source)
    turns = group_turns(paragraphs)
    (work / "source_paragraphs.json").write_text(
        json.dumps(paragraphs, ensure_ascii=False, indent=2), encoding="utf-8")
    (work / "turns.json").write_text(
        json.dumps(turns, ensure_ascii=False, indent=2), encoding="utf-8")
    with (work / "transcript_turns.txt").open("w", encoding="utf-8") as f:
        for t in turns:
            f.write("T%03d | %s | %s | p.%04d\n%s\n\n" % (
                t["turn"], t["speaker"], t["time"], t["header_para"], t["text"]))
    counts = Counter((t["speaker"] for t in turns))
    print("WORK:", work)
    print("段落:%d 轮次:%d 发言人:%s" % (
        len(paragraphs), len(turns),
        "、".join("%s=%d" % x for x in counts.most_common()) or "未识别"))
    print("下一步：通读 transcript_turns.txt，按 T 编号写 facts.json；原文只读一遍。")
    return paragraphs, turns


def main(argv):
    if len(argv) != 3:
        sys.exit("用法：python3 scripts/prepare_work.py 原稿.docx WORK")
    try:
        prepare(argv[1], argv[2])
    except (ValueError, OSError, zipfile.BadZipFile) as exc:
        sys.exit("准备失败：" + str(exc))


if __name__ == "__main__":
    main(sys.argv)

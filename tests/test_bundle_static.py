"""Static checks for the dsh-jiyao-demo3-v2 plugin bundle."""
from __future__ import annotations

import ast
import json
import re
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def js_string_object(source: str, name: str) -> dict[str, str]:
    """Extract a plain string-valued object literal from client.js."""
    marker = f"    const {name} = {{"
    start = source.index(marker) + len(f"    const {name} = ")
    depth = 0
    quoted = False
    escaped = False
    for index in range(start, len(source)):
        char = source[index]
        if quoted:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == "'":
                quoted = False
        elif char == "'":
            quoted = True
        elif char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                value = ast.literal_eval(source[start:index + 1])
                if not all(isinstance(item, str) for item in value.values()):
                    raise AssertionError("dictionary must contain only strings")
                return value
    raise AssertionError(f"object literal for {name} was not closed")


class BundleStaticTests(unittest.TestCase):
    def test_manifest_and_export_targets_exist(self) -> None:
        manifest = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["dsh"]["bundle"]["patch"], "./cordis.patch.yml")
        self.assertEqual(manifest["engines"]["dsh"], "^0.4.0-rc.1")
        self.assertEqual(manifest["dsh"]["client"]["platform"], "web")
        self.assertIn("whisper-scan.js", manifest["files"])
        self.assertTrue((ROOT / "whisper-scan.js").is_file())
        for target in manifest["exports"].values():
            if "*" not in target:
                self.assertTrue((ROOT / target).is_file(), target)
        for target in ("skill/SKILL.md", "skill/config/rules.json", "skill/assets/qa-only.docx"):
            self.assertTrue((ROOT / target).is_file(), target)

    def test_locale_metadata_is_present_for_both_languages(self) -> None:
        for locale in ("zh", "en"):
            metadata = json.loads((ROOT / "locale" / f"{locale}.json").read_text(encoding="utf-8"))["meta"]
            self.assertTrue(metadata["title"].strip())
            self.assertTrue(metadata["description"].strip())
            self.assertNotIn("my-decoration", metadata["description"])

    def test_client_dictionaries_have_identical_keys(self) -> None:
        source = (ROOT / "client.js").read_text(encoding="utf-8")
        english = js_string_object(source, "EN")
        chinese = js_string_object(source, "ZH")
        self.assertEqual(set(english), set(chinese))
        for key in ("panel.title", "action.create", "whisper.installDesc", "status.waiting"):
            self.assertTrue(english[key].strip())
            self.assertTrue(chinese[key].strip())

    def test_icon_is_self_contained_artwork(self) -> None:
        source = (ROOT / "icon.svg").read_text(encoding="utf-8")
        element = ET.fromstring(source)
        self.assertEqual(element.attrib.get("width"), "36")
        self.assertEqual(element.attrib.get("height"), "36")
        for forbidden in ("<style", "<text", "<image", "<script", "foreignObject"):
            self.assertNotIn(forbidden, source)

    def test_client_uses_theme_tokens_and_no_direct_harness_imports(self) -> None:
        source = (ROOT / "client.js").read_text(encoding="utf-8")
        self.assertIn("var(--dsw-alias-bg-base)", source)
        self.assertNotIn("@deepseek-ai/dsh-client-ui-primitives", source)
        self.assertNotRegex(source, r"#[0-9a-fA-F]{3,8}\b")
        self.assertNotRegex(source, r"rgba?\(")

    def test_conversation_runs_inside_the_plugin_panel(self) -> None:
        source = (ROOT / "client.js").read_text(encoding="utf-8")
        manifest = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
        self.assertNotIn("uiWorkspace.openSession", source)
        self.assertIn("renderFactorySlot('conversation.content'", source)
        self.assertIn("ctx.slots.inject('jiyao-demo3-v2.session'", source)
        self.assertIn("SessionProvider", source)
        self.assertIn("@deepseek-ai/dsh-client-ui-conversation", manifest["dsh"]["client"]["inject"])

    def test_minutes_filename_rule_is_enforced_in_host(self) -> None:
        host = (ROOT / "index.js").read_text(encoding="utf-8")
        self.assertIn("FINAL_MINUTES_NAME_RE", host)
        self.assertIn("_会议纪要_", host)
        self.assertNotIn("const FINAL_MINUTES_NAME = '访谈纪要.docx'", host)
        self.assertIn("公司名[部门名（如有）]_会议纪要_yymmdd.docx", host)

    def test_post_create_uploads_are_cleared_and_title_autofills(self) -> None:
        source = (ROOT / "client.js").read_text(encoding="utf-8")
        anchor = source.index("await loadJobs(true)\n          openSession(started.sessionId)")
        block = source[anchor:anchor + 700]
        self.assertIn("setSourceFiles([])", block)
        self.assertIn("setReferenceFiles([])", block)
        self.assertIn("setTitle('')", block)
        host = (ROOT / "index.js").read_text(encoding="utf-8")
        self.assertIn("syncAutoMinutesTitles", host)
        self.assertIn("autoTitleFromDeliverables", host)
        self.assertIn("reason.kind === 'completed'", host)

    def test_qwen_audioread_bridge_is_wired(self) -> None:
        host = (ROOT / "index.js").read_text(encoding="utf-8")
        skill = (ROOT / "skill" / "SKILL.md").read_text(encoding="utf-8")
        docs = (ROOT / "skill" / "references" / "transcription.md").read_text(encoding="utf-8")
        script = ROOT / "skill" / "scripts" / "qwen_audioread.py"
        self.assertTrue(script.is_file())
        self.assertIn("qwen_audioread.py", host)
        self.assertIn("千问「音视频速读」", host)
        self.assertIn("qwen_local.json", host)
        self.assertIn("与 Whisper 并行提交千问「音视频速读」第二转录", skill)
        self.assertIn("qwen_audioread.py submit", docs)
        self.assertIn("qwen_audioread.py collect", docs)
        self.assertIn("qwen_audioread.py login", docs)
        self.assertIn("不要等 Whisper 完成才提交千问", skill)
        self.assertIn("不要等千问完成才启动 Whisper", host)
        source = script.read_text(encoding="utf-8")
        self.assertIn("launch_persistent_context", source)
        self.assertIn("consent.json", source)
        self.assertIn("qwen_local.json", source)


    def test_whisper_queue_is_wired_through_scripts_and_ui(self) -> None:
        client = (ROOT / "client.js").read_text(encoding="utf-8")
        host = (ROOT / "index.js").read_text(encoding="utf-8")
        script = (ROOT / "skill" / "scripts" / "whisper_transcribe.py").read_text(encoding="utf-8")
        self.assertTrue((ROOT / "skill" / "scripts" / "whisper_queue.py").is_file())
        self.assertIn("WhisperQueueLease", script)
        self.assertIn("'queued'", host)
        self.assertIn("queuePosition", host)
        self.assertIn("whisper.queueMeta", client)


    def test_whisper_interrupt_release_is_wired(self) -> None:
        client = (ROOT / "client.js").read_text(encoding="utf-8")
        host = (ROOT / "index.js").read_text(encoding="utf-8")
        script = (ROOT / "skill" / "scripts" / "whisper_transcribe.py").read_text(encoding="utf-8")
        self.assertIn("/whisper/release", client)
        self.assertIn("whisperRuns", client)
        self.assertIn("ctx.on('session/event'", host)
        self.assertIn("SIGKILL", host)
        self.assertIn("WhisperInterrupted", script)
        self.assertIn("modelReleased", script)

if __name__ == "__main__":
    unittest.main()

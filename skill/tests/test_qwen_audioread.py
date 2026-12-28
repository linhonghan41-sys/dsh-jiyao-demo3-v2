import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from types import SimpleNamespace


SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import qwen_audioread as qa


class QwenAudioreadTests(unittest.TestCase):
    def test_language_labels(self):
        self.assertEqual(qa.LANGUAGE_LABELS['zh'], '中文')
        self.assertEqual(qa.LANGUAGE_LABELS['mixed'], '中英文自由说')
        self.assertIn('en', qa.LANGUAGE_LABELS)
        self.assertIn('yue', qa.LANGUAGE_LABELS)

    def test_upload_consent_is_recorded_in_configured_state_dir(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.dict(os.environ, {'JIYAO_QWEN_AUDIOREAD_HOME': d}):
            self.assertFalse(qa.has_upload_consent())
            qa.write_upload_consent()
            self.assertTrue(qa.has_upload_consent())
            self.assertTrue((Path(d) / 'consent.json').is_file())

    def test_normalizes_downloaded_text_and_writes_qwen_local(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            audio = root / 'audio.m4a'
            audio.write_bytes(b'fake-audio')
            raw = root / 'download.txt'
            raw.write_text('第一段转录。\n\n第二段转录，含数字 80%。\n', encoding='utf-8')
            segments = qa._segments_from_file(raw)
            self.assertEqual([x['text'] for x in segments], ['第一段转录。', '第二段转录，含数字 80%。'])
            target = root / 'qwen_local.json'
            payload = qa._write_qwen_local(target, audio, qa._sha256_file(audio), segments)
            saved = json.loads(target.read_text(encoding='utf-8'))
            self.assertEqual(saved['schema'], qa.TRANSCRIPT_SCHEMA)
            self.assertEqual(saved['source'], 'qianwen-audioread')
            self.assertEqual(saved['segments'][0]['text'], '第一段转录。')
            self.assertEqual(len(payload['segments']), 2)
            self.assertIn('第一段转录', (root / 'qwen_local.txt').read_text(encoding='utf-8'))

    def test_parses_qwen_docx_paragraphs_and_drops_title_metadata(self):
        segs = qa._qwen_segments_from_paragraphs([
            'clip_原文', '2026年12月25日 18:49',
            '发言人   00:00', '第一段转录。',
            '发言人2 00:12', '第二段转录。',
        ])
        self.assertEqual([x['text'] for x in segs], ['第一段转录。', '第二段转录。'])
        self.assertEqual([x['start'] for x in segs], [0, 12])
        self.assertEqual([x['speaker'] for x in segs], ['发言人', '发言人2'])
        self.assertTrue(all(x['end'] is None for x in segs))

    def test_pick_transcript_prefers_the_longest_valid_download(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            short = root / 'short.txt'; short.write_text('短。', encoding='utf-8')
            long = root / 'long.txt'; long.write_text('这是一份更完整的转写正文，包含若干专有名词和数字。', encoding='utf-8')
            bad = root / 'not-text.png'; bad.write_bytes(b'not a transcript')
            chosen, segments = qa._pick_transcript([short, bad, long])
            self.assertEqual(chosen, long)
            self.assertGreater(len(segments[0]['text']), 10)

    def test_existing_success_reuses_same_audio_and_force_does_not(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            local = root / 'qwen_local.json'; local.write_text('{}', encoding='utf-8')
            meta = {'status': 'success', 'audioSha256': 'abc', 'qwenLocal': str(local)}
            meta_path = root / 'qwen_audioread.json'
            meta_path.write_text(json.dumps(meta), encoding='utf-8')
            self.assertIsNotNone(qa._existing_success(meta_path, 'abc'))
            self.assertIsNone(qa._existing_success(meta_path, 'other'))

    def test_missing_playwright_has_actionable_error(self):
        with mock.patch.dict(sys.modules, {'playwright': None, 'playwright.sync_api': None}):
            with self.assertRaises(qa.QwenAudioreadError) as caught:
                qa._require_playwright()
            self.assertIn('playwright', str(caught.exception).lower())
            self.assertIn('venv', str(caught.exception).lower())

    def test_run_is_submit_then_collect_compatibility_entry(self):
        args = SimpleNamespace(audio='x.wav', outdir='out', language='zh', speaker='no',
                               timeout=10, profile_dir='profile', headed=False, force=False)
        with mock.patch.object(qa, 'cmd_submit', return_value=0) as submit, \
                mock.patch.object(qa, 'cmd_collect', return_value=0) as collect:
            self.assertEqual(qa.cmd_run(args), 0)
        submit.assert_called_once_with(args)
        call_args = collect.call_args.args[0]
        self.assertEqual(call_args.outdir, 'out')
        self.assertEqual(call_args.timeout, 10)
        self.assertFalse(call_args.headed)

    def test_submit_reuses_an_existing_transcript_url_without_playwright(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            audio = root / 'a.wav'; audio.write_bytes(b'x')
            out = root / 'out'; out.mkdir()
            sha = qa._sha256_file(audio)
            meta = {'status': 'submitted', 'audioSha256': sha, 'transcriptUrl': 'https://example.test/t/1'}
            (out / 'qwen_audioread.json').write_text(json.dumps(meta), encoding='utf-8')
            args = SimpleNamespace(audio=str(audio), outdir=str(out), language='zh', speaker='no',
                                   timeout=10, profile_dir=str(root / 'profile'), headed=False, force=False)
            with mock.patch.object(qa, '_require_playwright', side_effect=AssertionError('no browser needed')):
                self.assertEqual(qa.cmd_submit(args), 0)

    def test_collect_requires_submit_metadata(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(qa.QwenAudioreadError) as caught:
                qa.cmd_collect(SimpleNamespace(outdir=d, timeout=10, profile_dir=d, headed=False))
            self.assertEqual(caught.exception.status, 'not_submitted')



if __name__ == '__main__':
    unittest.main()

import json
import sys
import tempfile
import unittest
from unittest import mock
from types import ModuleType, SimpleNamespace
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))

import whisper_env
import whisper_transcribe as wt
import build_transcript_docx as btd
import crosscheck_transcript as cct
import prepare_work


class WhisperToolTests(unittest.TestCase):
    def test_stop_file_interrupts_and_marks_the_model_released(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            audio = root / 'audio.wav'
            audio.write_bytes(b'x')
            model_dir = root / 'model'
            model_dir.mkdir()
            (model_dir / 'model.bin').write_bytes(b'x')
            (model_dir / 'config.json').write_text('{}', encoding='utf-8')
            state_path = root / 'run.json'
            stop_file = root / 'run.stop'
            stop_file.write_text('stop', encoding='utf-8')
            state = {'schema': wt.RUN_SCHEMA, 'pid': 1, 'phase': 'starting'}

            class Segment:
                start = 0.0
                end = 1.0
                text = '内容'
                words = []

            class FakeModel:
                def __init__(self, *args, **kwargs):
                    pass

                def transcribe(self, *args, **kwargs):
                    info = SimpleNamespace(duration=10.0, language='zh', language_probability=0.9)
                    return iter([Segment()]), info

            fake = ModuleType('faster_whisper')
            fake.WhisperModel = FakeModel
            args = SimpleNamespace(
                language='zh', beam_size=1, vad=False, word_timestamps=False,
                initial_prompt='', device='auto', compute_type='auto', cpu_threads=0,
            )
            with mock.patch.dict(sys.modules, {'faster_whisper': fake}), \
                    mock.patch.object(wt, 'detect_devices', return_value={
                        'cpu': {'threads': 1},
                        'recommended': {'device': 'cpu', 'compute_type': 'int8'},
                    }):
                with self.assertRaises(wt.WhisperInterrupted):
                    wt.transcribe(
                        audio, root, model_dir, args,
                        run_state=state, run_state_path=state_path, stop_file=stop_file,
                    )

            self.assertTrue(state['modelReleased'])
            saved = json.loads(state_path.read_text(encoding='utf-8'))
            self.assertTrue(saved['modelReleased'])

    def test_discover_model_and_probe(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)
            md = p / '.jiyao_whisper' / 'models' / 'dummy-model'
            md.mkdir(parents=True)
            (md / 'model.bin').write_bytes(b'x')
            (md / 'config.json').write_text('{}', encoding='utf-8')
            got = whisper_env.discover_models(p)
            self.assertTrue(any(x.name == 'dummy-model' for x in got))
            info = whisper_env.probe_environment(p)
            self.assertTrue(info['model_ready'])
            self.assertIn('recommended', info['devices'])

    def test_assignment_validation_and_turns(self):
        segs = [{'start': 0, 'text': '甲。'}, {'start': 5, 'text': '乙。'},
                {'start': 10, 'text': '丙。'}]
        asg = {'speakers': ['发言人1', '发言人2'], 'assignments': [
            {'start_segment': 1, 'end_segment': 2, 'speaker': '发言人1'},
            {'start_segment': 3, 'end_segment': 3, 'speaker': '发言人2'}]}
        val = btd.validate_assignments(segs, asg)
        turns = btd.make_turns(segs, val)
        self.assertEqual([t['speaker'] for t in turns], ['发言人1', '发言人2'])
        self.assertEqual(turns[0]['text'], '甲。乙。')
        with self.assertRaises(ValueError):
            btd.validate_assignments(segs, {'speakers': ['发言人1'], 'assignments': [
                {'start_segment': 1, 'end_segment': 2, 'speaker': '发言人1'}]})

    def test_transcript_docx_gives_speaker_headers(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)
            src = p / 'transcript.json'
            out = p / 'out.docx'
            src.write_text(json.dumps({'segments': [
                {'start': 0, 'end': 2, 'text': '甲。'},
                {'start': 5, 'end': 7, 'text': '乙。'}]}, ensure_ascii=False), encoding='utf-8')
            asg = p / 'asg.json'
            asg.write_text(json.dumps({'speakers': ['发言人1', '发言人2'],
                                       'assignments': [
                {'start_segment': 1, 'end_segment': 1, 'speaker': '发言人1'},
                {'start_segment': 2, 'end_segment': 2, 'speaker': '发言人2'}]},
                                      ensure_ascii=False), encoding='utf-8')
            _, segs = btd.load_segments(src)
            val = btd.validate_assignments(segs, json.loads(asg.read_text(encoding='utf-8')))
            btd.write_docx(out, btd.make_turns(segs, val), '逐字稿')
            paras = prepare_work.read_docx_paragraphs(out)
            turns = prepare_work.group_turns(paras)
            self.assertEqual([t['speaker'] for t in turns], ['发言人1', '发言人2'])
            self.assertEqual(turns[0]['time'], '00:00')
            self.assertEqual(turns[1]['text'], '乙。')

    def test_crosscheck_flags_number_and_term(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)
            a = p / 'a.json'; b = p / 'b.json'
            a.write_text(json.dumps({'segments': [{'start': 0, 'end': 10,
                'text': '收入1.2亿元，毛利率80%。产品AB。'}]}, ensure_ascii=False), encoding='utf-8')
            b.write_text(json.dumps({'segments': [{'start': 0, 'end': 10,
                'text': '收入1.3亿元，毛利率80%。产品ABC。'}]}, ensure_ascii=False), encoding='utf-8')
            r = cct.compare_segments(cct.load_segments(a), cct.load_segments(b))
            local = {x['token'] for x in r['numeric']['local_only']}
            ref = {x['token'] for x in r['numeric']['reference_only']}
            self.assertIn('1.2亿元', local)
            self.assertIn('1.3亿元', ref)
            self.assertIn('ab', r['latin_terms']['local_only'])
            self.assertIn('abc', r['latin_terms']['reference_only'])

    def test_srt_loading(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 's.srt'
            p.write_text('1\n00:00:01,000 --> 00:00:03,000\n甲。\n\n2\n00:00:04,000 --> 00:00:05,000\n乙。\n',
                         encoding='utf-8')
            segs = cct.load_segments(p)
            self.assertEqual(len(segs), 2)
        self.assertEqual(segs[0]['text'], '甲。')

    def test_whisper_model_recommendation_by_apple_chip_class(self):
        cases = [
            ('Apple M1', 8, 8, 'small'),
            ('Apple M1', 8, 16, 'small'),
            ('Apple M1 Pro', 16, 16, 'large-v3-turbo'),
            ('Apple M2', 10, 8, 'small'),
            ('Apple M2', 10, 16, 'large-v3-turbo'),
            ('Apple M3', 10, 16, 'large-v3-turbo'),
            ('Apple M4', 10, 16, 'large-v3-turbo'),
            ('Apple M5', 8, 16, 'large-v3-turbo'),
            ('Apple M5 Pro', 20, 24, 'large-v3-turbo'),
        ]
        for chip, gpu, memory, expected in cases:
            generation, tier = whisper_env._parse_chip(chip)
            host = {'appleSilicon': True, 'chip': chip, 'generation': generation,
                    'tier': tier, 'gpuCores': gpu, 'memoryGb': memory}
            result = whisper_env.recommend_models(host)
            self.assertEqual(result['recommended'], expected, chip)
            self.assertEqual(len(result['models']), 6)
            self.assertEqual(result['models'][0]['id'], expected)
            self.assertEqual(sum(1 for m in result['models'] if m['recommended']), 1)
            self.assertTrue(all('sizeBytes' in m and 'repoId' in m for m in result['models']))

    def test_whisper_model_recommendation_fallback_and_generic_hosts(self):
        generic = whisper_env.recommend_models({
            'appleSilicon': False, 'chip': 'x86_64', 'gpuCores': 0, 'memoryGb': 16,
        })
        self.assertEqual(generic['recommended'], 'medium')
        self.assertEqual(generic['reasonKey'], 'whisper.fit.generic')
        low = whisper_env.recommend_models({
            'appleSilicon': False, 'chip': 'x86_64', 'gpuCores': 0, 'memoryGb': 4,
        })
        self.assertEqual(low['recommended'], 'base')
        self.assertEqual(len(whisper_env.recommend_models({'appleSilicon': True,
            'chip': 'Apple M2', 'generation': 2, 'tier': 'base', 'gpuCores': 10,
            'memoryGb': 16})['models']), 6)

    def test_whisper_install_uses_explicit_or_recommended_model(self):
        with tempfile.TemporaryDirectory() as d:
            fake_vp = Path(d) / 'venv-python'
            with mock.patch.object(whisper_env, '_venv_python', return_value=fake_vp), \
                    mock.patch.object(whisper_env, '_run') as run, \
                    mock.patch.object(whisper_env, 'is_model_dir', return_value=True):
                out = whisper_env.install(d, model_id='small')
            self.assertEqual(out['model_id'], 'small')
            self.assertEqual(out['model_name'], 'small')
            self.assertEqual(out['repo_id'], 'Systran/faster-whisper-small')
            manifest = json.loads((Path(d) / '.jiyao_whisper' / 'manifest.json').read_text(encoding='utf-8'))
            self.assertEqual(manifest['model_name'], 'small')
            self.assertGreaterEqual(run.call_count, 2)
        with tempfile.TemporaryDirectory() as d:
            fake_vp = Path(d) / 'venv-python'
            with mock.patch.object(whisper_env, '_venv_python', return_value=fake_vp), \
                    mock.patch.object(whisper_env, '_run'), \
                    mock.patch.object(whisper_env, 'is_model_dir', return_value=True), \
                    mock.patch.object(whisper_env, 'recommend_models', return_value={'recommended': 'small', 'host': {}}):
                out = whisper_env.install(d)
            self.assertEqual(out['model_name'], 'small')
            self.assertEqual(out['repo_id'], 'Systran/faster-whisper-small')
            self.assertEqual(out['recommended']['recommended'], 'small')
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):
                whisper_env.install(d, model_id='does-not-exist')


if __name__ == '__main__':
    unittest.main()

import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock


SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
from whisper_queue import WhisperQueueLease
import whisper_transcribe as wt

WORKER = r'''
import sys, time
from pathlib import Path
from whisper_queue import WhisperQueueLease
q = Path(sys.argv[1])
label = sys.argv[2]
hold = float(sys.argv[3])
stop = Path(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[4] else None
try:
    with WhisperQueueLease(q, stop_file=stop, poll_interval=0.03) as lease:
        print('ACQUIRED', label, time.monotonic_ns(), flush=True)
        time.sleep(hold)
    print('RELEASED', label, time.monotonic_ns(), flush=True)
except BaseException as exc:
    print('INTERRUPTED', label, type(exc).__name__, flush=True)
    raise SystemExit(3)
'''


class WhisperQueueTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.queue = self.root / 'queue'
        self.env = dict(os.environ)
        self.env['PYTHONPATH'] = str(SCRIPTS) + os.pathsep + self.env.get('PYTHONPATH', '')
        self.processes = []

    def tearDown(self):
        for process in self.processes:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=2)
        self.tmp.cleanup()

    def spawn(self, label, hold, stop=''):
        process = subprocess.Popen(
            [sys.executable, '-c', WORKER, str(self.queue), label, str(hold), stop],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=self.env,
        )
        self.processes.append(process)
        return process

    @staticmethod
    def wait_until(predicate, timeout=3.0):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if predicate():
                return True
            time.sleep(0.01)
        return False

    def test_fifo_single_slot_waits_without_overlap(self):
        first = self.spawn('first', 0.35)
        self.assertEqual(first.stdout.readline().strip().split(' ')[0], 'ACQUIRED')
        waiting = self.queue / 'waiting'
        # The first process holds the slot; a second ticket must not overlap it.
        second = self.spawn('second', 0.01)
        self.assertTrue(self.wait_until(lambda: waiting.exists() and bool(list(waiting.glob('*.json')))))
        first_tail, first_err = first.communicate(timeout=5)
        self.assertEqual(first.returncode, 0, first_err)
        second_out, second_err = second.communicate(timeout=5)
        self.assertEqual(second.returncode, 0, second_err)
        assert 'RELEASED first' in first_tail, first_tail + first_err
        self.assertIn('ACQUIRED second', second_out, second_out + second_err)
        first_release = int(first_tail.split('RELEASED first ')[1].split()[0])
        second_acquire = int(second_out.split('ACQUIRED second ')[1].split()[0])
        self.assertGreaterEqual(second_acquire, first_release)
        self.assertFalse(list(waiting.glob('*.json')))

    def test_stop_while_queued_removes_ticket(self):
        first = self.spawn('holder', 0.8)
        self.assertEqual(first.stdout.readline().strip().split(' ')[0], 'ACQUIRED')
        stop = self.root / 'queued.stop'
        second = self.spawn('waiter', 0.01, str(stop))
        waiting = self.queue / 'waiting'
        self.assertTrue(self.wait_until(lambda: waiting.exists() and bool(list(waiting.glob('*.json')))))
        stop.write_text('stop', encoding='utf-8')
        second_out, second_err = second.communicate(timeout=5)
        self.assertEqual(second.returncode, 3, second_out + second_err)
        self.assertIn('INTERRUPTED waiter', second_out)
        self.assertTrue(self.wait_until(lambda: not list(waiting.glob('*.json'))))
        first.communicate(timeout=5)
        self.assertEqual(first.returncode, 0)

    def test_main_queues_then_starts_after_holder_releases(self):
        audio = self.root / 'audio.wav'
        audio.write_bytes(b'x')
        model = self.root / 'model'
        model.mkdir()
        (model / 'model.bin').write_bytes(b'x')
        (model / 'config.json').write_text('{}', encoding='utf-8')
        state_path = self.root / 'run.json'
        out = self.root / 'out.json'
        lease = WhisperQueueLease(self.queue)
        lease.acquire()
        seen = []
        queue_seen = threading.Event()
        stop_watch = threading.Event()

        def watch():
            while not stop_watch.is_set():
                try:
                    data = json.loads(state_path.read_text(encoding='utf-8'))
                    if data.get('phase') == 'queued':
                        seen.append((data.get('queuePosition'), data.get('queueLength')))
                        queue_seen.set()
                except (OSError, ValueError):
                    pass
                time.sleep(0.01)

        watcher = threading.Thread(target=watch, daemon=True)
        watcher.start()

        def release_after_queue_seen():
            queue_seen.wait(timeout=2)
            lease.release()

        releaser = threading.Thread(target=release_after_queue_seen, daemon=True)
        releaser.start()
        phases = []

        def fake_transcribe(audio, workspace, model_dir, args, run_state=None, run_state_path=None, stop_file=None):
            phases.append(run_state.get('phase'))
            return {
                'schema': 'x', 'created_at': 'x', 'audio': str(audio), 'audio_name': audio.name,
                'duration': 1.0, 'language': 'zh', 'language_probability': 1.0,
                'model': {'name': 'm', 'dir': str(model)}, 'device_requested': 'cpu',
                'device_used': 'cpu', 'compute_type_used': 'int8', 'device_fallback_reason': '',
                'vad_filter': False, 'segments': [],
            }

        argv = ['whisper_transcribe.py', str(audio), '--model-dir', str(model),
                '--output', str(out), '--run-state', str(state_path)]
        try:
            with mock.patch.object(sys, 'argv', argv), mock.patch.object(wt, 'transcribe', fake_transcribe):
                wt.main()
        finally:
            stop_watch.set()
            watcher.join(timeout=1)
            releaser.join(timeout=2)
            lease.release()
        self.assertTrue(seen, 'main never published phase=queued while the slot was held')
        self.assertTrue(all(pos == 1 and total == 1 for pos, total in seen), seen[:5])
        self.assertEqual(phases, ['starting'])
        self.assertEqual(json.loads(state_path.read_text(encoding='utf-8'))['phase'], 'finished')
        self.assertTrue(out.is_file())


if __name__ == '__main__':
    unittest.main()

"""Global FIFO admission queue for local Whisper transcription processes.

Each transcription process takes a ticket, then asks for a single cross-process
file lock. Only the oldest live ticket may hold the lock and load a model, so
several workbench tasks can wait without competing for the same GPU / CPU.
"""
from __future__ import annotations

import errno
import json
import os
import time
import uuid
from pathlib import Path

try:
    import fcntl
except ImportError:  # Windows fallback below
    fcntl = None

try:
    import msvcrt
except ImportError:
    msvcrt = None


class QueueInterrupted(BaseException):
    """The user stopped a process while it was waiting for its turn."""


def _pid_alive(pid):
    if not isinstance(pid, int) or pid <= 0:
        return False
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False


class WhisperQueueLease:
    """FIFO admission to the single Whisper model slot shared by all tasks."""

    def __init__(self, directory, *, stop_file=None, poll_interval=0.25):
        self.directory = Path(directory)
        self.waiting_directory = self.directory / "waiting"
        self.lock_path = self.directory / "active.lock"
        self.stop_file = Path(stop_file) if stop_file else None
        self.poll_interval = max(0.02, float(poll_interval))
        self._lock_file = None
        self._ticket_path = None
        self._held = False

    def _waiting_names(self):
        names = []
        try:
            entries = list(self.waiting_directory.iterdir())
        except FileNotFoundError:
            return names
        for path in entries:
            if path.suffix != ".json":
                continue
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                pid = int(data.get("pid", 0))
            except (OSError, ValueError, TypeError):
                continue
            if not _pid_alive(pid):
                try:
                    path.unlink()
                except FileNotFoundError:
                    pass
                continue
            names.append(path.name)
        return sorted(names)

    def _create_ticket(self):
        self.waiting_directory.mkdir(parents=True, exist_ok=True)
        token = "%020d-%d-%s.json" % (time.time_ns(), os.getpid(), uuid.uuid4().hex[:8])
        target = self.waiting_directory / token
        temporary = self.waiting_directory / (token + ".tmp-%d" % os.getpid())
        payload = {"pid": os.getpid(), "token": token, "queuedAt": time.time()}
        temporary.write_text(json.dumps(payload), encoding="utf-8")
        os.replace(temporary, target)
        self._ticket_path = target

    def _try_lock(self):
        if fcntl is not None:
            try:
                fcntl.flock(self._lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                return True
            except OSError as exc:
                if exc.errno in (errno.EACCES, errno.EAGAIN, errno.EWOULDBLOCK):
                    return False
                raise
        if msvcrt is not None:
            self._lock_file.seek(0, os.SEEK_END)
            if self._lock_file.tell() == 0:
                self._lock_file.write(b"\0")
                self._lock_file.flush()
            self._lock_file.seek(0)
            try:
                msvcrt.locking(self._lock_file.fileno(), msvcrt.LK_NBLCK, 1)
                return True
            except OSError:
                return False
        raise RuntimeError("当前 Python 不支持跨进程文件锁")

    def _unlock(self):
        if self._lock_file is None:
            return
        try:
            if fcntl is not None:
                fcntl.flock(self._lock_file.fileno(), fcntl.LOCK_UN)
            elif msvcrt is not None:
                self._lock_file.seek(0)
                msvcrt.locking(self._lock_file.fileno(), msvcrt.LK_UNLCK, 1)
        except OSError:
            pass

    def acquire(self, on_wait=None):
        """Block until this process is first in the live FIFO and holds the slot.

        on_wait(position, total) is called while waiting so the caller can
        publish queue positions in its run-state file. Raising an exception
        from on_wait aborts admission and removes the ticket.
        """
        if self._held:
            return self
        self.directory.mkdir(parents=True, exist_ok=True)
        self._create_ticket()
        self._lock_file = self.lock_path.open("a+b")
        own_name = self._ticket_path.name
        try:
            while True:
                if self.stop_file is not None and self.stop_file.exists():
                    raise QueueInterrupted("stop-file")
                names = self._waiting_names()
                try:
                    position = names.index(own_name) + 1
                except ValueError:
                    position = len(names) + 1
                if on_wait is not None:
                    on_wait(position, len(names))
                if self._try_lock():
                    # Re-read after acquiring the lock: a ticket that arrived just
                    # before us must take precedence even if we won the race.
                    after = self._waiting_names()
                    try:
                        earlier = after.index(own_name)
                    except ValueError:
                        earlier = 0
                    if earlier > 0:
                        self._unlock()
                        time.sleep(self.poll_interval)
                        continue
                    self._held = True
                    try:
                        self._ticket_path.unlink()
                    except FileNotFoundError:
                        pass
                    return self
                time.sleep(self.poll_interval)
        except BaseException:
            self.release()
            raise

    def release(self):
        if self._held:
            self._held = False
            self._unlock()
        if self._lock_file is not None:
            try:
                self._lock_file.close()
            except OSError:
                pass
            self._lock_file = None
        if self._ticket_path is not None:
            try:
                self._ticket_path.unlink()
            except FileNotFoundError:
                pass
            self._ticket_path = None

    def __enter__(self):
        return self.acquire()

    def __exit__(self, exc_type, exc, tb):
        self.release()


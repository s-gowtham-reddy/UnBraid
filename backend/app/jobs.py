from __future__ import annotations

import logging
import re
import shutil
import tempfile
import threading
import time
import uuid
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .audio import analyze_stems, encode_mp3, peak_gain, write_wav
from .config import Settings
from .engine import Separator

log = logging.getLogger("unbraid")
FOLDER_PREFIX = "unbraid-session-"
HEARTBEAT = ".alive"
STALE_SECONDS = 600
JOB_ID = re.compile(r"^[0-9a-f]{32}$")
ORDER = ("vocals", "drums", "bass", "guitar", "piano", "other", "instrumental")
ACTIVE = ("queued", "processing")


class Cancelled(Exception):
    pass


class TimedOut(Exception):
    pass


class Busy(Exception):
    pass


@dataclass
class Job:
    id: str
    title: str
    mode: str
    folder: Path
    duration: float
    channels: int
    status: str = "queued"
    stage: str = "queued"
    progress: float = 0.0
    error: str | None = None
    finished_at: float | None = None
    expires_at: float | None = None
    released_at: float | None = None
    separating_since: float | None = None
    model: str | None = None
    stems: dict[str, Path] = field(default_factory=dict)
    stem_stats: dict[str, dict] = field(default_factory=dict)
    cancel: threading.Event = field(default_factory=threading.Event)
    lock: threading.Lock = field(default_factory=threading.Lock)


class JobManager:
    def __init__(self, settings: Settings, separator: Separator):
        self.settings = settings
        self.separator = separator
        self.root: Path | None = None
        self._jobs: dict[str, Job] = {}
        self._queue: deque[str] = deque()
        self._trash: list[Path] = []
        self._hits: dict[str, deque[float]] = {}
        self._condition = threading.Condition()
        self._stopping = threading.Event()
        self._threads: list[threading.Thread] = []

    def start(self) -> None:
        self.settings.work_root.mkdir(parents=True, exist_ok=True)
        self.root = Path(tempfile.mkdtemp(prefix=FOLDER_PREFIX, dir=self.settings.work_root))
        self._stopping.clear()
        self._beat()
        self._remove_stale_sessions()
        for target in (self._work, self._sweep):
            thread = threading.Thread(target=target, daemon=True, name=f"unbraid{target.__name__}")
            thread.start()
            self._threads.append(thread)

    def shutdown(self) -> None:
        self._stopping.set()
        with self._condition:
            for job in self._jobs.values():
                job.cancel.set()
            self._condition.notify_all()
        for thread in self._threads:
            thread.join(timeout=15)
        self._threads.clear()
        self._jobs.clear()
        self._queue.clear()
        if self.root:
            shutil.rmtree(self.root, ignore_errors=True)

    def admit(self, client: str) -> None:
        with self._condition:
            waiting = sum(1 for job in self._jobs.values() if job.status in ACTIVE)
            if waiting >= self.settings.max_queue:
                raise Busy("Too many songs are waiting. Try again in a few minutes.")
            limit = self.settings.rate_per_hour
            if limit:
                now = time.monotonic()
                hits = self._hits.setdefault(client, deque())
                while hits and now - hits[0] > 3600:
                    hits.popleft()
                if len(hits) >= limit:
                    raise Busy("You have reached the hourly limit for this server.")
                hits.append(now)

    def reserve(self) -> tuple[str, Path]:
        job_id = uuid.uuid4().hex
        folder = self.root / job_id
        folder.mkdir()
        return job_id, folder

    def discard(self, folder: Path) -> None:
        shutil.rmtree(folder, ignore_errors=True)
        if folder.exists():
            self._trash.append(folder)

    def submit(self, job: Job) -> Job:
        with self._condition:
            self._jobs[job.id] = job
            self._queue.append(job.id)
            self._condition.notify_all()
        return job

    def get(self, job_id: str) -> Job | None:
        if not JOB_ID.match(job_id):
            return None
        with self._condition:
            return self._jobs.get(job_id)

    def seen(self, job: Job) -> None:
        job.released_at = None

    def touch(self, job: Job) -> None:
        job.released_at = None
        if job.finished_at is not None:
            job.expires_at = min(
                time.monotonic() + self.settings.idle_seconds,
                job.finished_at + self.settings.lifetime_seconds,
            )

    def release(self, job: Job) -> None:
        job.released_at = time.monotonic()

    def delete(self, job_id: str) -> bool:
        with self._condition:
            job = self._jobs.pop(job_id, None)
            if job is None:
                return False
            job.cancel.set()
            if job_id in self._queue:
                self._queue.remove(job_id)
            running = job.status == "processing"
        if not running:
            self.discard(job.folder)
        return True

    def describe(self, job: Job) -> dict:
        now = time.monotonic()
        position = None
        eta = None
        with self._condition:
            if job.id in self._queue:
                position = self._queue.index(job.id) + 1
        if job.status == "processing" and job.separating_since:
            fraction = (job.progress - 0.05) / 0.9
            if fraction > 0.08:
                eta = round((now - job.separating_since) * (1 - fraction) / fraction)
        ordered_stems = [name for name in ORDER if name in job.stems]
        detected_stems = [
            name for name in ordered_stems if job.stem_stats.get(name, {}).get("present", True)
        ]
        return {
            "id": job.id,
            "title": job.title,
            "mode": job.mode,
            "model": job.model or self.separator.model_name,
            "status": job.status,
            "stage": job.stage,
            "progress": round(job.progress, 4),
            "error": job.error,
            "duration": round(job.duration, 3),
            "channels": job.channels,
            "queue_position": position,
            "eta_seconds": eta,
            "expires_in": None if job.expires_at is None else max(0, round(job.expires_at - now)),
            "stems": ordered_stems,
            "detected_stems": detected_stems,
            "stem_stats": {name: job.stem_stats[name] for name in ordered_stems if name in job.stem_stats},
        }

    def mp3_for(self, job: Job, stem: str) -> Path:
        target = job.folder / f"{stem}.mp3"
        with job.lock:
            if not target.exists():
                partial = job.folder / f"{stem}.partial"
                encode_mp3(job.stems[stem], partial)
                partial.replace(target)
        return target

    def _beat(self) -> None:
        if self.root and self.root.exists():
            (self.root / HEARTBEAT).touch()

    def _remove_stale_sessions(self) -> None:
        for folder in self.settings.work_root.glob(f"{FOLDER_PREFIX}*"):
            if folder == self.root or folder.is_symlink() or not folder.is_dir():
                continue
            marker = folder / HEARTBEAT
            try:
                age = time.time() - (marker if marker.exists() else folder).stat().st_mtime
            except OSError:
                continue
            if age > STALE_SECONDS:
                shutil.rmtree(folder, ignore_errors=True)

    def _sweep(self) -> None:
        while not self._stopping.wait(self.settings.sweep_seconds):
            self.sweep_once()

    def sweep_once(self) -> None:
        now = time.monotonic()
        with self._condition:
            expired = [
                job.id
                for job in self._jobs.values()
                if (job.expires_at is not None and now >= job.expires_at)
                or (job.released_at is not None and now - job.released_at >= self.settings.release_seconds)
            ]
        for job_id in expired:
            self.delete(job_id)
        pending, self._trash = self._trash, []
        for folder in pending:
            self.discard(folder)
        self._beat()
        self._remove_stale_sessions()

    def _work(self) -> None:
        while not self._stopping.is_set():
            with self._condition:
                while not self._queue and not self._stopping.is_set():
                    self._condition.wait(timeout=1)
                if self._stopping.is_set():
                    return
                job = self._jobs[self._queue.popleft()]
                job.status = "processing"
            self._run(job)

    def _run(self, job: Job) -> None:
        deadline = time.monotonic() + self.settings.timeout_seconds

        def check() -> None:
            if job.cancel.is_set():
                raise Cancelled
            if time.monotonic() > deadline:
                raise TimedOut

        def report(fraction: float) -> None:
            check()
            job.progress = max(job.progress, 0.05 + 0.9 * fraction)

        source = job.folder / "source.npy"
        target_model = self.settings.six_model if job.mode in ("auto", "six") else self.settings.model
        job.model = target_model
        try:
            check()
            job.stage = "loading"
            job.progress = 0.02
            try:
                self.separator.load(target_model)
            except TypeError:
                self.separator.load()
            check()
            job.stage = "separating"
            job.separating_since = time.monotonic()
            job.progress = 0.05
            try:
                stems = self.separator.separate(np.load(source), report, target_model)
            except TypeError:
                stems = self.separator.separate(np.load(source), report)
            check()
            job.stage = "writing"
            if job.mode == "two":
                stems = {
                    "vocals": stems["vocals"],
                    "instrumental": sum(value for name, value in stems.items() if name != "vocals"),
                }
            elif job.mode == "four" and ("guitar" in stems or "piano" in stems):
                folded_other = (
                    stems.get("other", 0) + stems.get("guitar", 0) + stems.get("piano", 0)
                )
                stems = {
                    "vocals": stems["vocals"],
                    "drums": stems["drums"],
                    "bass": stems["bass"],
                    "other": folded_other,
                }
            stats = analyze_stems(stems)
            gain = peak_gain(*stems.values())
            written = {}
            for name in (item for item in ORDER if item in stems):
                target = job.folder / f"{name}.wav"
                write_wav(target, stems[name] * gain)
                written[name] = target
            job.stem_stats = stats
            job.stems = written
            job.progress = 1.0
            job.stage = "done"
            job.status = "done"
        except Cancelled:
            job.status = "cancelled"
        except TimedOut:
            self._fail(job, "This song took too long to separate. Try a shorter clip.")
        except MemoryError:
            self._fail(job, "This computer ran out of memory. Close other apps or use a shorter song.")
        except Exception:
            log.exception("Separation failed for job %s", job.id)
            if job.stage == "loading":
                self._fail(job, "The model could not be loaded. The first run needs internet to download it.")
            else:
                self._fail(job, "Separation failed. The server log has the details.")
        finally:
            source.unlink(missing_ok=True)
            job.finished_at = time.monotonic()
            job.expires_at = job.finished_at + self.settings.idle_seconds
            with self._condition:
                orphaned = job.id not in self._jobs
            if orphaned or job.status != "done":
                self.discard(job.folder)

    def _fail(self, job: Job, message: str) -> None:
        job.status = "error"
        job.stage = "error"
        job.error = message

from __future__ import annotations

import math
import re
import uuid
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, PlainTextResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask
from starlette.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import __version__
from .audio import SAMPLE_RATE, AudioError, decode, encode_mp3, mix, read_wav, sniff, write_wav
from .config import Settings
from .engine import DemucsSeparator, Separator
from .jobs import Busy, Job, JobManager
from .security import Guard

CONTENT_POLICY = (
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
    "font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' blob:; "
    "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
)
NO_STORE = {"Cache-Control": "no-store"}
MEDIA = {"wav": "audio/wav", "mp3": "audio/mpeg"}
UNSAFE_NAME = re.compile(r'[\x00-\x1f\x7f<>:"/\\|?*]+')


class MixRequest(BaseModel):
    stems: list[str] = Field(min_length=1, max_length=8)
    gains: dict[str, float] = Field(default_factory=dict)
    format: Literal["wav", "mp3"] = "wav"


def clean_title(filename: str | None) -> str:
    stem = Path((filename or "").replace("\\", "/")).stem
    cleaned = UNSAFE_NAME.sub(" ", stem).strip(" .")
    return cleaned[:80] or "song"


def clock(seconds: float) -> str:
    minutes, rest = divmod(int(round(seconds)), 60)
    return f"{minutes}:{rest:02d}"


def create_app(settings: Settings | None = None, separator: Separator | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    separator = separator or DemucsSeparator(settings.model, settings.device)
    manager = JobManager(settings, separator)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        manager.start()
        try:
            yield
        finally:
            manager.shutdown()

    app = FastAPI(
        title="Unbraid",
        version=__version__,
        lifespan=lifespan,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        redoc_url=None,
    )
    app.state.manager = manager
    app.add_middleware(Guard, limit=settings.max_upload_bytes + 64 * 1024, origins=settings.allowed_origins)
    if settings.allowed_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.allowed_origins,
            allow_methods=["GET", "POST", "DELETE"],
            allow_headers=["content-type"],
        )
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.allowed_hosts)

    def find(job_id: str) -> Job:
        job = manager.get(job_id)
        if job is None:
            raise HTTPException(404, "This session has ended and its files were deleted.")
        return job

    def finished(job_id: str) -> Job:
        job = find(job_id)
        if job.status != "done":
            raise HTTPException(409, "The stems are not ready yet.")
        return job

    def temporary(path: Path, extension: str, name: str) -> FileResponse:
        return FileResponse(
            path,
            media_type=MEDIA.get(extension, "application/zip"),
            filename=name,
            headers=NO_STORE,
            background=BackgroundTask(path.unlink, missing_ok=True),
        )

    @app.get("/api/health")
    def health() -> dict:
        return {
            "ok": True,
            "version": __version__,
            "model": separator.model_name,
            "modes": ["auto", "six", "four", "two"],
            "models": {
                "auto": settings.six_model,
                "six": settings.six_model,
                "four": settings.model,
                "two": settings.model,
            },
            "device": separator.device,
            "model_loaded": separator.loaded,
            "limits": {
                "max_upload_mb": settings.max_upload_mb,
                "max_seconds": settings.max_seconds,
                "idle_seconds": settings.idle_seconds,
            },
        }

    @app.post("/api/jobs", status_code=202)
    async def create_job(request: Request, file: UploadFile = File(...), mode: str = Form("auto")) -> dict:
        if mode not in ("auto", "six", "four", "two"):
            raise HTTPException(422, "Mode must be auto, six, four or two.")
        head = await file.read(16)
        kind = sniff(head)
        if kind is None:
            raise HTTPException(415, "That is not an audio file Unbraid can read. Use WAV, MP3, FLAC, OGG or M4A.")
        try:
            manager.admit(request.client.host if request.client else "unknown")
        except Busy as error:
            raise HTTPException(429, str(error)) from error
        job_id, folder = manager.reserve()
        try:
            upload = folder / "upload"
            size = len(head)
            with upload.open("wb") as handle:
                handle.write(head)
                while chunk := await file.read(1024 * 1024):
                    size += len(chunk)
                    if size > settings.max_upload_bytes:
                        raise HTTPException(413, f"Files can be up to {settings.max_upload_mb:g} MB.")
                    handle.write(chunk)
            try:
                audio = await run_in_threadpool(decode, upload, kind, settings.max_seconds)
            except AudioError as error:
                raise HTTPException(422, str(error)) from error
            upload.unlink()
            if await request.is_disconnected():
                raise HTTPException(400, "The upload was cancelled.")
            seconds = audio.shape[1] / SAMPLE_RATE
            if seconds > settings.max_seconds + 0.5:
                raise HTTPException(413, f"Songs can be up to {clock(settings.max_seconds)} long.")
            if seconds < 1:
                raise HTTPException(422, "That clip is shorter than one second.")
            np.save(folder / "source.npy", audio)
            job = manager.submit(
                Job(job_id, clean_title(file.filename), mode, folder, seconds, audio.shape[0])
            )
        except BaseException:
            manager.discard(folder)
            raise
        return manager.describe(job)

    @app.get("/api/jobs/{job_id}")
    def job_status(job_id: str) -> dict:
        job = find(job_id)
        manager.seen(job)
        return manager.describe(job)

    @app.post("/api/jobs/{job_id}/touch")
    def touch(job_id: str) -> dict:
        job = find(job_id)
        manager.touch(job)
        return manager.describe(job)

    @app.post("/api/jobs/{job_id}/release", status_code=204)
    def release(job_id: str) -> None:
        manager.release(find(job_id))

    @app.delete("/api/jobs/{job_id}", status_code=204)
    def delete_job(job_id: str) -> None:
        find(job_id)
        manager.delete(job_id)

    @app.get("/api/jobs/{job_id}/stems/{stem}")
    def get_stem(job_id: str, stem: str, format: Literal["wav", "mp3"] = "wav", download: bool = False):
        job = finished(job_id)
        if stem not in job.stems:
            raise HTTPException(404, "There is no stem with that name.")
        try:
            path = manager.mp3_for(job, stem) if format == "mp3" else job.stems[stem]
        except AudioError as error:
            raise HTTPException(500, str(error)) from error
        if download:
            manager.touch(job)
        return FileResponse(
            path,
            media_type=MEDIA[format],
            filename=f"{job.title} - {stem}.{format}" if download else None,
            headers=NO_STORE,
        )

    @app.post("/api/jobs/{job_id}/mix")
    def make_mix(job_id: str, body: MixRequest):
        job = finished(job_id)
        names = list(dict.fromkeys(body.stems))
        if any(name not in job.stems for name in names):
            raise HTTPException(422, "The mix lists a stem this song does not have.")
        gains = [body.gains.get(name, 1.0) for name in names]
        if any(not math.isfinite(gain) or not 0 <= gain <= 2 for gain in gains):
            raise HTTPException(422, "Levels must be between 0 and 2.")
        manager.touch(job)
        token = uuid.uuid4().hex
        target = job.folder / f"mix-{token}.wav"
        write_wav(target, mix([read_wav(job.stems[name]) for name in names], gains))
        if body.format == "mp3":
            encoded = target.with_suffix(".mp3")
            try:
                encode_mp3(target, encoded)
            except AudioError as error:
                raise HTTPException(500, str(error)) from error
            finally:
                target.unlink(missing_ok=True)
            target = encoded
        return temporary(target, body.format, f"{job.title} - mix {' '.join(names)}.{body.format}")

    @app.get("/api/jobs/{job_id}/archive")
    def archive(job_id: str, format: Literal["wav", "mp3"] = "wav"):
        job = finished(job_id)
        manager.touch(job)
        target = job.folder / f"archive-{uuid.uuid4().hex}.zip"
        with zipfile.ZipFile(target, "w", zipfile.ZIP_STORED) as bundle:
            for name, path in job.stems.items():
                source = manager.mp3_for(job, name) if format == "mp3" else path
                bundle.write(source, f"{job.title} - {name}.{format}")
        return temporary(target, "zip", f"{job.title} - stems.zip")

    @app.get("/", include_in_schema=False)
    def index():
        page = settings.web_dir / "index.html"
        if not page.is_file():
            return PlainTextResponse("The interface is not built. Run: cd frontend && npm install && npm run build", 503)
        return FileResponse(page, headers={"Content-Security-Policy": CONTENT_POLICY, "Cache-Control": "no-cache"})

    return app


app = create_app()

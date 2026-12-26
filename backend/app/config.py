from __future__ import annotations

import os
import tempfile
from dataclasses import dataclass, field, fields
from pathlib import Path

PREFIX = "UNBRAID_"


def default_web_dir() -> Path:
    return Path(__file__).resolve().parents[2] / "frontend" / "dist"


@dataclass
class Settings:
    model: str = "htdemucs"
    six_model: str = "htdemucs_6s"
    device: str = "auto"
    max_upload_mb: float = 60
    max_seconds: float = 300
    idle_seconds: float = 900
    lifetime_seconds: float = 3600
    release_seconds: float = 45
    timeout_seconds: float = 900
    max_queue: int = 4
    rate_per_hour: int = 0
    sweep_seconds: float = 5
    work_root: Path = field(default_factory=lambda: Path(tempfile.gettempdir()))
    web_dir: Path = field(default_factory=default_web_dir)
    allowed_hosts: list[str] = field(default_factory=lambda: ["localhost", "127.0.0.1"])
    allowed_origins: list[str] = field(default_factory=list)

    @property
    def max_upload_bytes(self) -> int:
        return int(self.max_upload_mb * 1024 * 1024)

    @classmethod
    def from_env(cls) -> "Settings":
        settings = cls()
        for item in fields(cls):
            raw = os.environ.get(PREFIX + item.name.upper(), "").strip()
            if not raw:
                continue
            current = getattr(settings, item.name)
            if isinstance(current, list):
                value = [part.strip() for part in raw.split(",") if part.strip()]
            elif isinstance(current, Path):
                value = Path(raw)
            else:
                value = type(current)(raw)
            setattr(settings, item.name, value)
        return settings

import io
import time
import wave

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

from .fakes import FakeSeparator


def tone(seconds=2.0, channels=2, level=0.5, rate=44100):
    time_axis = np.arange(int(seconds * rate)) / rate
    signal = level * np.sin(2 * np.pi * 440 * time_axis)
    frames = np.repeat(signal[:, None], channels, axis=1)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(channels)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes((frames * 32767).astype("<i2").tobytes())
    return buffer.getvalue()


def wait_for(client, job_id, states=("done", "error", "cancelled"), timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        response = client.get(f"/api/jobs/{job_id}")
        if response.status_code != 200 or response.json()["status"] in states:
            return response
        time.sleep(0.02)
    raise AssertionError("job did not finish")


def upload(client, data=None, name="My Song.wav", mode="four", **kwargs):
    return client.post(
        "/api/jobs",
        files={"file": (name, data if data is not None else tone(), "audio/wav")},
        data={"mode": mode},
        **kwargs,
    )


@pytest.fixture
def make_client(tmp_path):
    opened = []

    def build(separator=None, **overrides):
        settings = Settings(work_root=tmp_path / "work", sweep_seconds=0.05, **overrides)
        app = create_app(settings, separator or FakeSeparator())
        client = TestClient(app, base_url="http://localhost")
        client.__enter__()
        client.manager = app.state.manager
        opened.append(client)
        return client

    yield build
    for client in opened:
        client.__exit__(None, None, None)


@pytest.fixture
def client(make_client):
    return make_client()

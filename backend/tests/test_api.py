import io
import subprocess
import time
import wave
import zipfile

import numpy as np
import pytest

from app.audio import ffmpeg

from .conftest import tone, upload, wait_for
from .fakes import FakeSeparator


def frames(data):
    with wave.open(io.BytesIO(data), "rb") as handle:
        return handle.getnframes(), handle.getnchannels(), np.frombuffer(handle.readframes(handle.getnframes()), "<i2")


def finished_job(client, **kwargs):
    job = upload(client, **kwargs)
    assert job.status_code == 202, job.text
    result = wait_for(client, job.json()["id"]).json()
    assert result["status"] == "done", result
    return result


def test_health(client):
    body = client.get("/api/health").json()
    assert body["ok"] and body["limits"]["max_seconds"] == 300
    assert body["modes"] == ["auto", "six", "four", "two"]
    assert body["models"]["auto"] == "htdemucs_6s"


def test_full_flow_keeps_length_and_balance(client):
    job = finished_job(client)
    assert job["stems"] == ["vocals", "drums", "bass", "other"]
    assert job["title"] == "My Song" and job["progress"] == 1.0
    peaks = {}
    for name in job["stems"]:
        response = client.get(f"/api/jobs/{job['id']}/stems/{name}")
        length, channels, samples = frames(response.content)
        assert (length, channels) == (88200, 2)
        peaks[name] = np.abs(samples).max()
    assert peaks["vocals"] / peaks["other"] == pytest.approx(4, rel=0.01)


def test_originals_are_removed_after_separation(client):
    job = finished_job(client)
    folder = client.manager.root / job["id"]
    assert sorted(path.name for path in folder.iterdir()) == ["bass.wav", "drums.wav", "other.wav", "vocals.wav"]


def test_two_stem_mode(client):
    job = finished_job(client, mode="two")
    assert job["stems"] == ["vocals", "instrumental"]
    _, _, vocals = frames(client.get(f"/api/jobs/{job['id']}/stems/vocals").content)
    _, _, rest = frames(client.get(f"/api/jobs/{job['id']}/stems/instrumental").content)
    assert np.abs(rest).max() / np.abs(vocals).max() == pytest.approx(1.5, rel=0.01)


def test_auto_detect_six_stems(client):
    job = finished_job(client, mode="auto")
    assert job["model"] == "htdemucs_6s"
    assert job["stems"] == ["vocals", "drums", "bass", "guitar", "piano", "other"]
    assert job["detected_stems"] == ["vocals", "drums", "bass", "guitar"]
    assert job["stem_stats"]["guitar"]["present"] is True
    assert job["stem_stats"]["piano"]["present"] is False
    assert job["stem_stats"]["other"]["present"] is False
    mix_res = client.post(f"/api/jobs/{job['id']}/mix", json={"stems": ["vocals", "guitar"]})
    assert mix_res.status_code == 200 and frames(mix_res.content)[0] == 88200


def test_six_stem_mode_and_fold_to_four(client):
    six = finished_job(client, mode="six")
    assert six["stems"] == ["vocals", "drums", "bass", "guitar", "piano", "other"]
    for name in ("guitar", "piano"):
        resp = client.get(f"/api/jobs/{six['id']}/stems/{name}")
        assert resp.status_code == 200
    assert upload(client, mode="invalid").status_code == 422


def test_four_mode_folds_six_stem_model_output(make_client):
    client = make_client(model="htdemucs_6s")
    job = finished_job(client, mode="four")
    assert job["stems"] == ["vocals", "drums", "bass", "other"]
    _, _, other = frames(client.get(f"/api/jobs/{job['id']}/stems/other").content)
    _, _, guitar_expected_ratio = frames(client.get(f"/api/jobs/{job['id']}/stems/bass").content)
    assert np.abs(other).max() / np.abs(guitar_expected_ratio).max() == pytest.approx((0.19 + 0.002 + 0.001) / 0.2, rel=0.02)


def test_mono_stays_mono(client):
    job = finished_job(client, data=tone(channels=1))
    assert job["channels"] == 1
    assert frames(client.get(f"/api/jobs/{job['id']}/stems/bass").content)[1] == 1


@pytest.mark.parametrize("extension,arguments", [
    ("mp3", ["-c:a", "libmp3lame"]),
    ("flac", ["-c:a", "flac"]),
    ("ogg", ["-c:a", "libvorbis"]),
    ("m4a", ["-c:a", "aac"]),
])
def test_compressed_formats_are_accepted(client, tmp_path, extension, arguments):
    source = tmp_path / "in.wav"
    source.write_bytes(tone())
    target = tmp_path / f"out.{extension}"
    subprocess.run([ffmpeg(), "-loglevel", "error", "-i", str(source), *arguments, str(target)], check=True)
    job = finished_job(client, data=target.read_bytes(), name=f"clip.{extension}")
    assert job["duration"] == pytest.approx(2.0, abs=0.1)


def test_mix_download_and_mp3(client):
    job = finished_job(client)
    response = client.post(f"/api/jobs/{job['id']}/mix", json={"stems": ["vocals", "drums"]})
    assert response.status_code == 200
    assert "My%20Song%20-%20mix%20vocals%20drums.wav" in response.headers["content-disposition"]
    length, _, samples = frames(response.content)
    assert length == 88200
    assert np.abs(samples).max() / 32768 == pytest.approx(0.5 * 0.7, rel=0.01)
    quieter = client.post(f"/api/jobs/{job['id']}/mix", json={"stems": ["vocals"], "gains": {"vocals": 0.5}})
    assert np.abs(frames(quieter.content)[2]).max() / 32768 == pytest.approx(0.1, rel=0.01)
    encoded = client.post(f"/api/jobs/{job['id']}/mix", json={"stems": ["bass"], "format": "mp3"})
    assert encoded.headers["content-type"] == "audio/mpeg" and len(encoded.content) > 1000
    leftovers = list((client.manager.root / job["id"]).glob("mix-*"))
    assert leftovers == []


def test_loud_mix_is_scaled_instead_of_clipped(client):
    job = finished_job(client, data=tone(level=0.99))
    response = client.post(
        f"/api/jobs/{job['id']}/mix",
        json={"stems": job["stems"], "gains": {name: 2 for name in job["stems"]}},
    )
    assert np.abs(frames(response.content)[2]).max() / 32768 == pytest.approx(0.999, abs=0.002)


@pytest.mark.parametrize("body", [
    {"stems": []},
    {"stems": ["piano"]},
    {"stems": ["vocals"], "gains": {"vocals": 9}},
    {"stems": ["vocals"], "format": "exe"},
])
def test_bad_mix_requests(client, body):
    job = finished_job(client)
    assert client.post(f"/api/jobs/{job['id']}/mix", json=body).status_code == 422


def test_archive(client):
    job = finished_job(client)
    for extension in ("wav", "mp3"):
        response = client.get(f"/api/jobs/{job['id']}/archive?format={extension}")
        names = zipfile.ZipFile(io.BytesIO(response.content)).namelist()
        assert sorted(names) == sorted(f"My Song - {name}.{extension}" for name in job["stems"])


@pytest.mark.parametrize("data", [
    b"MZ\x90\x00 this is a program",
    b"#EXTM3U\n#EXTINF:10,\n/etc/passwd\n",
    b"ffconcat version 1.0\nfile /etc/passwd\n",
])
def test_non_audio_is_rejected(client, data):
    assert upload(client, data=data, name="song.mp3").status_code == 415


def test_broken_audio_is_rejected_and_cleaned(client):
    response = upload(client, data=b"RIFF\x00\x00\x00\x00WAVEgarbage" * 20)
    assert response.status_code == 422
    assert [path for path in client.manager.root.iterdir() if path.is_dir()] == []


def test_duration_limit(make_client):
    client = make_client(max_seconds=2)
    response = upload(client, data=tone(seconds=4))
    assert response.status_code == 413 and "0:02" in response.json()["detail"]


def test_size_limit(make_client):
    client = make_client(max_upload_mb=0.25)
    assert upload(client, data=tone(seconds=3)).status_code == 413


def test_size_limit_without_declared_length(make_client):
    client = make_client(max_upload_mb=0.25)

    def chunks():
        yield b'--x\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\n\r\n'
        for _ in range(20):
            yield b"\0" * 65536
        yield b"\r\n--x--\r\n"

    response = client.post("/api/jobs", content=chunks(), headers={"content-type": "multipart/form-data; boundary=x"})
    assert response.status_code == 413


def test_unknown_ids(client):
    assert client.get("/api/jobs/" + "0" * 32).status_code == 404
    assert client.get("/api/jobs/..%2F..%2Fetc").status_code == 404
    job = finished_job(client)
    assert client.get(f"/api/jobs/{job['id']}/stems/source").status_code == 404


def test_delete_removes_files(client):
    job = finished_job(client)
    assert client.delete(f"/api/jobs/{job['id']}").status_code == 204
    assert not (client.manager.root / job["id"]).exists()
    assert client.get(f"/api/jobs/{job['id']}").status_code == 404


def test_idle_sessions_expire(make_client):
    client = make_client(idle_seconds=0.4)
    job = finished_job(client)
    time.sleep(0.9)
    assert client.get(f"/api/jobs/{job['id']}").status_code == 404
    assert not (client.manager.root / job["id"]).exists()


def test_closing_the_page_deletes_after_a_grace_period(make_client):
    client = make_client(release_seconds=0.4)
    job = finished_job(client)
    client.post(f"/api/jobs/{job['id']}/release")
    assert client.get(f"/api/jobs/{job['id']}").status_code == 200
    time.sleep(0.7)
    assert client.get(f"/api/jobs/{job['id']}").status_code == 200
    client.post(f"/api/jobs/{job['id']}/release")
    time.sleep(0.9)
    assert client.get(f"/api/jobs/{job['id']}").status_code == 404


def test_cancel_while_processing(make_client):
    client = make_client(FakeSeparator(delay=2))
    job = upload(client).json()
    wait_for(client, job["id"], states=("processing",))
    assert client.delete(f"/api/jobs/{job['id']}").status_code == 204
    time.sleep(0.5)
    assert not (client.manager.root / job["id"]).exists()


def test_timeout(make_client):
    client = make_client(FakeSeparator(delay=2), timeout_seconds=0.3)
    result = wait_for(client, upload(client).json()["id"]).json()
    assert result["status"] == "error" and "too long" in result["error"]


def test_model_failure_is_reported_and_cleaned(make_client):
    client = make_client(FakeSeparator(fail=RuntimeError("boom")))
    result = wait_for(client, upload(client).json()["id"]).json()
    assert result["status"] == "error" and "boom" not in result["error"]
    assert not (client.manager.root / result["id"]).exists()


def test_queue_limit_and_position(make_client):
    client = make_client(FakeSeparator(delay=1), max_queue=2)
    first = upload(client).json()
    second = upload(client).json()
    assert client.get(f"/api/jobs/{second['id']}").json()["queue_position"] == 1
    assert upload(client).status_code == 429
    wait_for(client, first["id"])
    wait_for(client, second["id"])


def test_rate_limit(make_client):
    client = make_client(rate_per_hour=1)
    assert upload(client).status_code == 202
    assert upload(client).status_code == 429


def test_other_sites_cannot_post(client):
    assert upload(client, headers={"origin": "https://evil.example"}).status_code == 403
    assert upload(client, headers={"origin": "http://localhost"}).status_code == 202


def test_unknown_host_is_refused(client):
    assert client.get("/api/health", headers={"host": "evil.example"}).status_code == 400


def test_shutdown_removes_the_session_folder(make_client):
    client = make_client()
    finished_job(client)
    root = client.manager.root
    client.manager.shutdown()
    assert not root.exists()

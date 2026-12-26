from __future__ import annotations

import re
import subprocess
import wave
from pathlib import Path

import imageio_ffmpeg
import numpy as np

SAMPLE_RATE = 44100
CEILING = 0.999
OUTPUT_LAYOUT = re.compile(rb"Output #0.*?Audio:[^\n]*?Hz, (mono|stereo)", re.DOTALL)


class AudioError(Exception):
    pass


def ffmpeg() -> str:
    return imageio_ffmpeg.get_ffmpeg_exe()


def sniff(head: bytes) -> str | None:
    if head[:4] == b"RIFF" and head[8:12] == b"WAVE":
        return "wav"
    if head[:4] == b"fLaC":
        return "flac"
    if head[:4] == b"OggS":
        return "ogg"
    if head[4:8] == b"ftyp":
        return "mov"
    if head[:3] == b"ID3":
        return "mp3"
    if len(head) > 1 and head[0] == 0xFF and head[1] & 0xE0 == 0xE0 and head[1] & 0x06:
        return "mp3"
    return None


def decode(path: Path, kind: str, max_seconds: float) -> np.ndarray:
    command = [
        ffmpeg(), "-hide_banner", "-nostdin",
        "-protocol_whitelist", "file",
        "-f", kind, "-i", str(path),
        "-map", "0:a:0", "-vn", "-sn", "-dn",
        "-t", f"{max_seconds + 1:.3f}",
        "-af", "aformat=channel_layouts=mono|stereo",
        "-ar", str(SAMPLE_RATE),
        "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1",
    ]
    try:
        result = subprocess.run(command, capture_output=True, timeout=180)
    except subprocess.TimeoutExpired as error:
        raise AudioError("Reading this file took too long. Try exporting it as WAV.") from error
    layout = OUTPUT_LAYOUT.search(result.stderr)
    if result.returncode != 0 or layout is None:
        raise AudioError("This file could not be read as audio. It may be damaged.")
    channels = 1 if layout.group(1) == b"mono" else 2
    samples = np.frombuffer(result.stdout, dtype="<f4")
    samples = samples[: len(samples) - len(samples) % channels]
    audio = samples.reshape(-1, channels).T.astype(np.float32)
    return np.clip(np.nan_to_num(audio, posinf=8.0, neginf=-8.0), -8.0, 8.0)


def peak_gain(*arrays: np.ndarray) -> float:
    peak = max((float(np.max(np.abs(item))) for item in arrays if item.size), default=0.0)
    return CEILING / peak if peak > CEILING else 1.0


def write_wav(path: Path, audio: np.ndarray) -> None:
    pcm = np.clip(np.round(audio * 32768.0), -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(audio.shape[0])
        handle.setsampwidth(2)
        handle.setframerate(SAMPLE_RATE)
        handle.writeframes(pcm.T.tobytes())


def read_wav(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as handle:
        channels = handle.getnchannels()
        data = handle.readframes(handle.getnframes())
    return np.frombuffer(data, dtype="<i2").reshape(-1, channels).T.astype(np.float32) / 32768.0


def mix(stems: list[np.ndarray], gains: list[float]) -> np.ndarray:
    total = np.zeros_like(stems[0])
    for stem, gain in zip(stems, gains):
        total += stem * gain
    total *= peak_gain(total)
    return total


def encode_mp3(source: Path, target: Path) -> None:
    command = [
        ffmpeg(), "-hide_banner", "-nostdin", "-loglevel", "error", "-y",
        "-f", "wav", "-i", str(source),
        "-c:a", "libmp3lame", "-b:a", "320k", "-f", "mp3", str(target),
    ]
    result = subprocess.run(command, capture_output=True, timeout=180)
    if result.returncode != 0:
        raise AudioError("The MP3 could not be created. Download WAV instead.")


def _db(value: float) -> float:
    return round(float(20.0 * np.log10(max(value, 1e-8))), 1)


def analyze_stems(stems: dict[str, np.ndarray], sample_rate: int = SAMPLE_RATE) -> dict[str, dict]:
    """Measure energy, peak, and active-frame ratio per stem to detect which stems are present."""
    if not stems:
        return {}
    frame = max(1, int(sample_rate * 0.1))
    total_energy = 0.0
    total_samples = 0
    summed: np.ndarray | None = None
    per_stem_energy: dict[str, float] = {}

    for name, audio in stems.items():
        sq = np.square(audio, dtype=np.float64)
        e = float(np.sum(sq))
        per_stem_energy[name] = e
        total_energy += e
        total_samples = max(total_samples, audio.shape[1])
        mono_sq = np.mean(sq, axis=0)
        if summed is None:
            summed = np.array(mono_sq, copy=True)
        elif summed.shape[0] == mono_sq.shape[0]:
            summed += mono_sq
        else:
            length = min(summed.shape[0], mono_sq.shape[0])
            summed = summed[:length] + mono_sq[:length]

    mix_rms = float(np.sqrt(np.mean(summed))) if summed is not None and summed.size else 0.0
    active_threshold = max(mix_rms * 0.08, 1e-5)

    stats: dict[str, dict] = {}
    for name, audio in stems.items():
        rms = float(np.sqrt(np.mean(np.square(audio, dtype=np.float64)))) if audio.size else 0.0
        peak = float(np.max(np.abs(audio))) if audio.size else 0.0
        peak_db = _db(peak)
        rms_db = _db(rms)
        rel_db = _db(rms / mix_rms) if mix_rms > 1e-8 else -120.0
        energy_share = per_stem_energy[name] / total_energy if total_energy > 1e-12 else 0.0

        usable = (audio.shape[1] // frame) * frame
        if usable > 0:
            mono_sq = np.mean(np.square(audio[:, :usable], dtype=np.float64), axis=0)
            frame_rms = np.sqrt(np.mean(mono_sq.reshape(-1, frame), axis=1))
            active_ratio = float(np.mean(frame_rms > active_threshold))
        else:
            active_ratio = 1.0 if rms > active_threshold else 0.0

        present = (
            peak_db >= -42.0
            and (energy_share >= 0.008 or (active_ratio >= 0.05 and rel_db >= -26.0))
        )
        stats[name] = {
            "present": bool(present),
            "rms_db": rms_db,
            "peak_db": peak_db,
            "energy_pct": round(energy_share * 100.0, 1),
            "active_pct": round(active_ratio * 100.0, 1),
        }

    # Never report zero detected stems for non-empty audio: keep the loudest stem active.
    if not any(item["present"] for item in stats.values()):
        loudest = max(stats, key=lambda name: per_stem_energy[name])
        stats[loudest]["present"] = True
    return stats

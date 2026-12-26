from fractions import Fraction

import numpy as np
import pytest

torch = pytest.importorskip("torch")

from app.audio import analyze_stems
from app.engine import DemucsSeparator

FOUR_SOURCES = ["drums", "bass", "other", "vocals"]
SIX_SOURCES = ["drums", "bass", "other", "vocals", "guitar", "piano"]


def untrained_model(name="htdemucs"):
    from demucs.apply import BagOfModels
    from demucs.htdemucs import HTDemucs

    torch.manual_seed(0)
    sources = SIX_SOURCES if name == "htdemucs_6s" else FOUR_SOURCES
    return BagOfModels([HTDemucs(sources, segment=Fraction(39, 5))])


@pytest.mark.parametrize("channels", [1, 2])
def test_real_inference_path(channels):
    separator = DemucsSeparator(device="cpu", loader=untrained_model)
    audio = (np.random.default_rng(0).standard_normal((channels, 44100 * 14)) * 0.1).astype(np.float32)
    progress = []
    stems = separator.separate(audio, progress.append)
    assert sorted(stems) == sorted(FOUR_SOURCES)
    assert all(stem.shape == audio.shape and np.isfinite(stem).all() for stem in stems.values())
    assert progress == sorted(progress) and progress[-1] == 1.0 and len(progress) >= 6


def test_six_stem_inference_and_model_switch():
    separator = DemucsSeparator(device="cpu", loader=untrained_model)
    audio = (np.random.default_rng(1).standard_normal((2, 44100 * 10)) * 0.1).astype(np.float32)
    four = separator.separate(audio, lambda _: None, model_name="htdemucs")
    assert sorted(four) == sorted(FOUR_SOURCES)
    six = separator.separate(audio, lambda _: None, model_name="htdemucs_6s")
    assert sorted(six) == sorted(SIX_SOURCES)
    assert separator.model_name == "htdemucs_6s"
    assert all(stem.shape == audio.shape and np.isfinite(stem).all() for stem in six.values())


def test_unsupported_models_are_refused():
    class Bad:
        sources = ["drums", "bass", "mystery"]

    separator = DemucsSeparator(device="cpu", loader=lambda _: Bad())
    with pytest.raises(ValueError):
        separator.load()


def test_analyze_stems_detects_silent_and_bleed_stems():
    t = np.arange(44100 * 4, dtype=np.float32) / 44100
    tone = 0.25 * np.sin(2 * np.pi * 440 * t)
    stereo = np.stack([tone, tone], axis=0)
    bleed = stereo * 0.01  # -40 dB relative to full stem
    stats = analyze_stems({
        "vocals": stereo,
        "drums": stereo * 0.5,
        "bass": np.zeros_like(stereo),
        "guitar": bleed,
        "piano": stereo * 0.4,
        "other": bleed * 0.5,
    })
    assert stats["vocals"]["present"] is True
    assert stats["drums"]["present"] is True
    assert stats["piano"]["present"] is True
    assert stats["bass"]["present"] is False
    assert stats["guitar"]["present"] is False
    assert stats["other"]["present"] is False


def test_cancel_stops_inference():
    class Stop(Exception):
        pass

    def report(_):
        raise Stop

    separator = DemucsSeparator(device="cpu", loader=untrained_model)
    with pytest.raises(Stop):
        separator.separate(np.zeros((2, 44100 * 14), np.float32), report)

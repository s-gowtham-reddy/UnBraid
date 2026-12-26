from __future__ import annotations

import threading
from typing import Callable, Protocol

import numpy as np

from .audio import SAMPLE_RATE

OVERLAP = 0.25
FOUR_SOURCES = frozenset({"vocals", "drums", "bass", "other"})
SIX_SOURCES = frozenset({"vocals", "drums", "bass", "guitar", "piano", "other"})
SUPPORTED_SOURCE_SETS = (FOUR_SOURCES, SIX_SOURCES)
Report = Callable[[float], None]


class Separator(Protocol):
    model_name: str
    device: str

    @property
    def loaded(self) -> bool: ...

    def load(self, model_name: str | None = None) -> None: ...

    def separate(
        self, audio: np.ndarray, report: Report, model_name: str | None = None
    ) -> dict[str, np.ndarray]: ...


class DemucsSeparator:
    def __init__(self, model_name: str = "htdemucs", device: str = "auto", loader=None):
        self.model_name = model_name
        self.device = device
        self._loader = loader
        self._model = None
        self._loaded_name: str | None = None
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self._model is not None

    def load(self, model_name: str | None = None) -> None:
        target = model_name or self.model_name
        with self._lock:
            if self._model is not None and self._loaded_name == target:
                return
            import torch

            if self.device == "auto":
                self.device = "cuda" if torch.cuda.is_available() else "cpu"
            if self._loader is None:
                from demucs.pretrained import get_model

                loader = get_model
            else:
                loader = self._loader
            # Release the previous model before loading a new one so CPU RAM stays bounded.
            self._model = None
            self._loaded_name = None
            model = loader(target)
            if frozenset(model.sources) not in SUPPORTED_SOURCE_SETS:
                raise ValueError(
                    f"{target} has unsupported stems {list(model.sources)}. "
                    "Use a 4-stem (htdemucs, htdemucs_ft) or 6-stem (htdemucs_6s) model."
                )
            model.eval()
            self._model = model
            self._loaded_name = target
            self.model_name = target

    def separate(
        self, audio: np.ndarray, report: Report, model_name: str | None = None
    ) -> dict[str, np.ndarray]:
        import torch
        from demucs.apply import apply_model

        self.load(model_name)
        model = self._model
        channels, total = audio.shape
        stereo = np.repeat(audio, 2, axis=0) if channels == 1 else audio
        mixture = torch.from_numpy(np.array(stereo, dtype=np.float32))
        reference = mixture.mean(0)
        mean = reference.mean()
        std = reference.std().clamp_min(1e-8)
        inner = list(getattr(model, "models", [model]))[0]
        stride = int((1 - OVERLAP) * float(inner.segment) * SAMPLE_RATE)

        def on_event(event: dict) -> None:
            offset = event.get("segment_offset", 0)
            done = offset if event.get("state") == "start" else offset + stride
            position = event.get("model_idx_in_bag", 0) + min(done / total, 1.0)
            report(min(position / event.get("models", 1), 1.0))

        with torch.no_grad():
            output = apply_model(
                model,
                ((mixture - mean) / std)[None],
                shifts=0,
                split=True,
                overlap=OVERLAP,
                device=self.device,
                callback=on_event,
            )[0]
        output = (output * std + mean).cpu().numpy()
        report(1.0)
        stems = {}
        for index, name in enumerate(model.sources):
            stem = output[index]
            stems[name] = stem.mean(axis=0, keepdims=True) if channels == 1 else stem
        return stems

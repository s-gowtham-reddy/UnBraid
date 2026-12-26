import time

import numpy as np

FOUR_SPLIT = {"vocals": 0.4, "drums": 0.3, "bass": 0.2, "other": 0.1}
SIX_SPLIT = {
    "vocals": 0.35,
    "drums": 0.25,
    "bass": 0.2,
    "guitar": 0.19,
    "piano": 0.002,
    "other": 0.001,
}


class FakeSeparator:
    device = "cpu"
    loaded = True

    def __init__(self, delay: float = 0.0, fail: Exception | None = None, model_name: str = "fake"):
        self.delay = delay
        self.fail = fail
        self.model_name = model_name

    def load(self, model_name: str | None = None):
        if model_name:
            self.model_name = model_name

    def separate(self, audio, report, model_name: str | None = None):
        if self.fail:
            raise self.fail
        if model_name:
            self.model_name = model_name
        steps = 20
        for step in range(steps):
            time.sleep(self.delay / steps)
            report((step + 1) / steps)
        split = SIX_SPLIT if self.model_name == "htdemucs_6s" else FOUR_SPLIT
        return {name: np.asarray(audio) * share for name, share in split.items()}

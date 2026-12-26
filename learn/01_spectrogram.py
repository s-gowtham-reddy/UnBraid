import sys
import wave

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

RATE = 44100
WINDOW = 2048
HOP = 512


def demo_signal():
    time = np.arange(RATE * 2) / RATE
    sweep = np.sin(2 * np.pi * (200 * time + 900 * time**2))
    chord = sum(np.sin(2 * np.pi * note * time) for note in (262, 330, 392)) / 3
    clicks = np.zeros_like(time)
    clicks[:: RATE // 4] = 1
    return np.concatenate([sweep, chord, clicks]), RATE


def read(path):
    with wave.open(path, "rb") as handle:
        if handle.getsampwidth() != 2:
            raise SystemExit("Please use a 16-bit WAV file.")
        data = np.frombuffer(handle.readframes(handle.getnframes()), "<i2")
        return data.reshape(-1, handle.getnchannels()).mean(axis=1) / 32768, handle.getframerate()


def stft(signal):
    window = np.hanning(WINDOW)
    frames = [signal[start : start + WINDOW] * window for start in range(0, len(signal) - WINDOW, HOP)]
    return np.fft.rfft(np.array(frames), axis=1).T


signal, rate = read(sys.argv[1]) if len(sys.argv) > 1 else demo_signal()
loudness = 20 * np.log10(np.abs(stft(signal)) + 1e-6)
plt.figure(figsize=(12, 5))
plt.imshow(loudness, origin="lower", aspect="auto", extent=[0, len(signal) / rate, 0, rate / 2], vmin=loudness.max() - 80)
plt.ylim(0, 8000)
plt.xlabel("Time (seconds)")
plt.ylabel("Frequency (Hz)")
plt.colorbar(label="dB")
plt.tight_layout()
plt.savefig("spectrogram.png", dpi=130)
print("Saved spectrogram.png")

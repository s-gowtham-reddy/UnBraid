import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.audio import decode, peak_gain, sniff, write_wav
from app.engine import DemucsSeparator

if len(sys.argv) != 2:
    raise SystemExit("Usage: python learn/02_separate.py song.mp3")

source = Path(sys.argv[1])
with source.open("rb") as handle:
    kind = sniff(handle.read(16))
if kind is None:
    raise SystemExit("Use a WAV, MP3, FLAC, OGG or M4A file.")

audio = decode(source, kind, max_seconds=600)
stems = DemucsSeparator().separate(audio, lambda done: print(f"\r{done:6.1%}", end="", flush=True))
gain = peak_gain(*stems.values())
target = Path("stems") / source.stem
target.mkdir(parents=True, exist_ok=True)
for name, stem in stems.items():
    write_wav(target / f"{name}.wav", stem * gain)
print(f"\nWrote {len(stems)} stems to {target}")

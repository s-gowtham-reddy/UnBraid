import tempfile
from pathlib import Path

folder_used = None
try:
    with tempfile.TemporaryDirectory(prefix="unbraid-lesson-") as folder:
        folder_used = Path(folder)
        (folder_used / "stem.wav").write_bytes(b"pretend audio")
        print("During the job:", [item.name for item in folder_used.iterdir()])
        raise RuntimeError("the job failed half way")
except RuntimeError as error:
    print("Caught:", error)

print("Folder still there afterwards:", folder_used.exists())

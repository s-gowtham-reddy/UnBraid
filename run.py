import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import venv
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENVIRONMENT = ROOT / ".venv"
REQUIREMENTS = ROOT / "backend" / "requirements.txt"
STAMP = ENVIRONMENT / ".installed"
CPU_WHEELS = "https://download.pytorch.org/whl/cpu"


def interpreter() -> Path:
    return ENVIRONMENT / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def install() -> None:
    wanted = hashlib.sha256(REQUIREMENTS.read_bytes()).hexdigest()
    if interpreter().exists() and STAMP.exists() and STAMP.read_text() == wanted:
        return
    print("First run: installing the audio engine. This takes a few minutes.")
    if not interpreter().exists():
        venv.create(ENVIRONMENT, with_pip=True)
    pip = [str(interpreter()), "-m", "pip", "install", "--disable-pip-version-check"]
    if (sys.platform.startswith("linux") or sys.platform == "win32") and shutil.which("nvidia-smi") is None:
        subprocess.check_call(pip + ["torch", "--index-url", CPU_WHEELS])
    subprocess.check_call(pip + ["-r", str(REQUIREMENTS)])
    STAMP.write_text(wanted)


def open_when_ready(url: str) -> None:
    for _ in range(240):
        try:
            with urllib.request.urlopen(f"{url}/api/health", timeout=2):
                webbrowser.open(url)
                return
        except OSError:
            time.sleep(0.5)


def main() -> int:
    parser = argparse.ArgumentParser(description="Start Unbraid on this computer.")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--no-browser", action="store_true")
    options = parser.parse_args()
    if sys.version_info < (3, 10):
        print("Unbraid needs Python 3.10 or newer.")
        return 1
    try:
        install()
    except subprocess.CalledProcessError:
        print("Installation failed. Check your internet connection and run this again.")
        return 1
    url = f"http://127.0.0.1:{options.port}"
    if not options.no_browser:
        threading.Thread(target=open_when_ready, args=(url,), daemon=True).start()
    print(f"Unbraid is starting at {url}  (press Ctrl+C to stop)")
    try:
        return subprocess.call(
            [str(interpreter()), "-m", "app", "--port", str(options.port)], cwd=ROOT / "backend"
        )
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())

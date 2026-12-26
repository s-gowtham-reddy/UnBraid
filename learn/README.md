# Learning exercises

One small program for each concept in the blueprint. Run them from the project folder after `python run.py` has installed everything once. `PY` below means `.venv/bin/python`, or `.venv\Scripts\python` on Windows.

| # | Concept | Run it | What to look for |
|---|---|---|---|
| 1 | Short-time Fourier transform | `PY -m pip install matplotlib` then `PY learn/01_spectrogram.py [song.wav]` | A sweep is a curve, a chord is flat lines, clicks are vertical stripes |
| 2 | Inference | `PY learn/02_separate.py song.mp3` | A fixed model turns one file into four |
| 3 | Web Audio, solo and mute | Open `learn/03_solo_mute.html` in a browser | Muting changes a volume and keeps both sounds in step |
| 4 | Free-tier limits | `npx wrangler dev` inside `learn/04_worker_limit` | Add `?ms=200`. Local mode does not enforce the limit, a deployed free Worker does |
| 5 | File uploads | `PY learn/05_upload_api.py` then open `http://127.0.0.1:8010/docs` | `UploadFile` streams the file |
| 6 | Temporary files | `PY learn/06_cleanup.py` | The folder is gone even though the work raised an error |
| 7 | Licences | Read `learn/07_licenses.md` | Code and model weights can carry different terms |
| 8 | CORS | `PY learn/08_cors/server.py` then open `http://localhost:8021` | The call to the second port works only because it is allowed |

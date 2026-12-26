# UnBraid

**UnBraid** takes a song and separates it into individual parts — like vocals, drums, bass, guitar, piano, and everything else — right on your own computer.

It is completely free, needs no account, and never uploads your music to the internet.

---

## What It Does

Drop in any song, and UnBraid listens through it and pulls the different layers apart so each one plays on its own lane. You can:

- **Find which parts are in your song automatically** — In the default **Detect stems (up to 6)** mode, UnBraid splits the song into up to six tracks (vocals, drums, bass, guitar, piano, and other), figures out which ones are actually playing, and quietly tucks away near-silent or empty tracks so your screen stays clean. You can still reveal them anytime with one click.
- **Listen your way** — Play all parts together in sync, **mute** any part you want to silence (great for singing or playing along), or **isolate** just one part to hear it by itself.
- **Use quick listening presets** — Switch in one click between **Everything**, **Karaoke** (no vocals), **Acapella** (vocals only), **Drums and bass**, or drop out a single instrument like **No bass**, **No drums**, **No guitar**, or **No piano**.
- **Loop any tricky section** — Drag across the top time bar to repeat a chorus, verse, or solo over and over while you practice.
- **Save exactly what you want** — Adjust the volume sliders and download a single track, a custom mix of only the parts you picked, or all parts bundled together as a ZIP folder (in high-quality WAV or smaller MP3 format).

---

## How to Start Using UnBraid

1. **Make sure Python is installed** on your computer (free from [python.org](https://www.python.org/downloads/)).
2. **Launch UnBraid:**
   - **Windows:** double-click `start.bat`
   - **Mac or Linux:** run `sh start.sh`
3. **Wait for the first-time setup** — The very first time you run it, UnBraid downloads what it needs to separate audio (this happens only once and takes a few minutes). Later runs open almost instantly.
4. **Drop in a song** — Your browser opens automatically. Click **Choose a song** (or drag and drop a file onto the page), pick how you want it split, and wait while UnBraid works through it.
5. **Want to try it right away?** Click **Try the demo song** on the home screen to explore the mixer without uploading anything.

---

## Choosing a Split Mode

When you pick a song, you can choose one of four options:

| Mode | Best for |
| --- | --- |
| **Detect stems (up to 6)** *(default)* | Everyday use — splits up to vocals, drums, bass, guitar, piano, and other, and highlights the parts that are actually present |
| **All 6 stems** | Showing every single lane even if a track is mostly quiet |
| **4 stems** | A simpler classic split: vocals, drums, bass, and other |
| **Vocals and instrumental** | Quick karaoke or acapella — just the voice and the backing music |

---

## What Songs Work

- **File types:** WAV, MP3, FLAC, OGG, and M4A
- **Length:** up to 5 minutes per song
- **File size:** up to 60 MB

*(Tip: Cleaner, higher-quality audio files usually give cleaner results.)*

---

## Helpful Shortcuts

While you are in the mixer:

- **Space** — Play or pause
- **Left / Right arrows** — Jump backward or forward 5 seconds
- **Home** — Jump back to the start
- **1 to 6** — Mute or unmute a track
- **Shift + 1 to 6** — Isolate (solo) a track
- **L** — Turn looping on or off
- **D** — Open the custom mix download window
- **?** — Open the help panel with reminders and plain-English explanations

---

## What to Expect

- **Processing takes a few minutes:** Because everything runs privately on your own computer instead of a paid cloud server, a typical 3-minute song takes several minutes to separate (around 5–10 minutes on a regular laptop depending on its speed and song length).
- **Results are estimates, not studio originals:** Separating a finished song back into separate tracks is a tough job. Sometimes you may hear faint traces of another instrument in a track.
- **Not every rare instrument has its own lane:** UnBraid can separate vocals, drums, bass, guitar, and piano. Other sounds like synths, strings, brass, or flutes are grouped together in **Other**.

---

## Privacy, Cost & Respecting Music Rights

- **Zero cost:** No subscriptions, accounts, credits, or paid services.
- **Private by design:** Your songs never leave your computer.
- **Automatic cleanup:** Once UnBraid finishes preparing your tracks, it removes the original upload right away. Temporary separated files are deleted automatically when you close the page, when you click **Delete now**, or after 15 minutes of inactivity.
- **Personal use:** Only separate songs you have permission to use, and respect artists' rights.

---

## Quick Troubleshooting

- **The page says another app is using the address / port is busy:** Start UnBraid on a different port, for example `start.bat --port 8010` (Windows) or `sh start.sh --port 8010` (Mac/Linux).
- **The first song fails to load the engine:** Make sure your computer is connected to the internet the very first time so UnBraid can save its audio helper once.
- **Your computer slows down or runs out of memory:** Try closing other heavy apps or testing a shorter clip.

---

## Putting UnBraid Online

- **Website preview on Vercel (free):** Import this repo with Root Directory set to `frontend`, Application Preset set to `Vite`, Build Command `npm run build`, and Output Directory `dist`. Anyone opening the link gets the full interactive demo studio immediately.
- **Full song separation online:** Song separation needs a computer with enough memory and time to finish each track, so run the included `Dockerfile` (`docker compose up --build`) on a server with at least 4–8 GB of memory — such as Oracle Cloud's free tier or a small cloud server. Then set your server's address as `VITE_API_URL` in Vercel (and add your Vercel website address to `UNBRAID_ALLOWED_ORIGINS` and your server address to `UNBRAID_ALLOWED_HOSTS`) so the website connects straight to it.

---

## Credits

UnBraid is built with free, open-source tools including Demucs, PyTorch, FFmpeg, FastAPI, and React. See `THIRD_PARTY_LICENSES.txt` for details.

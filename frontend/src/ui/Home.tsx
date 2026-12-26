import { useRef, useState, type CSSProperties, type DragEvent } from "react";
import { STEMS, type Health, type Mode, type StemName } from "../types";
import { Braid } from "./Braid";

interface Props {
  health: Health | null | undefined;
  theme: string;
  error: string | null;
  preparing: boolean;
  onFile: (file: File, mode: Mode) => void;
  onDemo: () => void;
}

const MODE_STEMS: Record<Mode, StemName[]> = {
  auto: ["vocals", "drums", "bass", "guitar", "piano", "other"],
  six: ["vocals", "drums", "bass", "guitar", "piano", "other"],
  four: ["vocals", "drums", "bass", "other"],
  two: ["vocals", "instrumental"],
};

export function Home({ health, theme, error, preparing, onFile, onDemo }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>("auto");
  const [over, setOver] = useState(false);
  const [hover, setHover] = useState(false);
  const live = Boolean(health);
  const limits = health?.limits ?? { max_upload_mb: 60, max_seconds: 300, idle_seconds: 900 };
  const previewStems = MODE_STEMS[mode];

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    const file = event.dataTransfer.files[0];
    if (file && live) onFile(file, mode);
  };

  return (
    <main className="home">
      <h1>Take a song apart.</h1>
      <p className="lede">
        Detects active stems up to six tracks — vocals, drums, bass, guitar, piano and other — so you can isolate, mute, loop and mix each one.
      </p>

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}

      <div
        className={over ? "sheet over" : "sheet"}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={drop}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
      >
        <span className="crop" aria-hidden="true" />
        <div className="stage">
          <Braid theme={theme} stems={previewStems} open={over || hover} label="Coloured waveforms braided together, one for each stem" />
          <ul
            className={over || hover ? "names shown" : "names"}
            style={{ "--count": previewStems.length } as CSSProperties}
            aria-hidden="true"
          >
            {previewStems.map((stem) => (
              <li key={stem}>{STEMS[stem].label}</li>
            ))}
          </ul>
        </div>
        <div className="sheet-actions">
          {health === undefined && <p>Looking for the separation engine…</p>}
          {health && (
            <>
              <button className="button primary" onClick={() => input.current?.click()}>
                Choose a song
              </button>
              <p>{over ? "Let go to unbraid it" : "or drop it on this sheet"}</p>
              <button className="button" onClick={onDemo} disabled={preparing}>
                {preparing ? "Preparing the demo…" : "Try the demo song"}
              </button>
            </>
          )}
          {health === null && (
            <>
              <button className="button primary" onClick={onDemo} disabled={preparing}>
                {preparing ? "Preparing the demo…" : "Play the demo song"}
              </button>
              <p>This is a preview of the studio. To split your own songs, run the Unbraid app on your computer.</p>
            </>
          )}
        </div>
        <input
          ref={input}
          type="file"
          hidden
          accept=".wav,.mp3,.flac,.ogg,.m4a,audio/*"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onFile(file, mode);
          }}
        />
      </div>

      {health && (
        <fieldset className="modes">
          <legend>Split into</legend>
          <label>
            <input type="radio" name="mode" checked={mode === "auto"} onChange={() => setMode("auto")} />
            <span>Detect stems (up to 6)</span>
          </label>
          <label>
            <input type="radio" name="mode" checked={mode === "six"} onChange={() => setMode("six")} />
            <span>All 6 stems</span>
          </label>
          <label>
            <input type="radio" name="mode" checked={mode === "four"} onChange={() => setMode("four")} />
            <span>4 stems</span>
          </label>
          <label>
            <input type="radio" name="mode" checked={mode === "two"} onChange={() => setMode("two")} />
            <span>Vocals and instrumental</span>
          </label>
        </fieldset>
      )}

      <dl className="facts">
        <div>
          <dt>Stays on your machine</dt>
          <dd>Separation runs on your own computer. There are no accounts, fees or cloud uploads.</dd>
        </div>
        <div>
          <dt>Cleans up after itself</dt>
          <dd>Files are deleted after {Math.round(limits.idle_seconds / 60)} minutes without use, or shortly after you close the page.</dd>
        </div>
        <div>
          <dt>What you can drop in</dt>
          <dd>
            WAV, MP3, FLAC, OGG or M4A, up to {Math.round(limits.max_seconds / 60)} minutes and {limits.max_upload_mb} MB. Use music you have the right to use.
          </dd>
        </div>
      </dl>
    </main>
  );
}

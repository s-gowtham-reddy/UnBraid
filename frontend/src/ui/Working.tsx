import type { CSSProperties } from "react";
import { STEMS, type Mode, type StemName } from "../types";
import { Braid } from "./Braid";

export interface Progress {
  title: string;
  mode: Mode;
  stage: "sending" | "queued" | "loading" | "separating" | "writing" | "fetching";
  value: number;
  eta: number | null;
}

const MODE_STEMS: Record<Mode, StemName[]> = {
  auto: ["vocals", "drums", "bass", "guitar", "piano", "other"],
  six: ["vocals", "drums", "bass", "guitar", "piano", "other"],
  four: ["vocals", "drums", "bass", "other"],
  two: ["vocals", "instrumental"],
};

const STAGES: Record<Progress["stage"], string> = {
  sending: "Sending your song to the engine",
  queued: "Waiting for the song ahead of yours",
  loading: "Loading the model. The first run downloads about 80 MB",
  separating: "Separating the stems",
  writing: "Checking which stems are active and writing files",
  fetching: "Loading the stems into the mixer",
};

function remaining(seconds: number): string {
  if (seconds < 60) return "Under a minute left";
  return `About ${Math.round(seconds / 60)} min left`;
}

export function Working({ progress, theme, onCancel }: { progress: Progress; theme: string; onCancel: () => void }) {
  const percent = Math.floor(progress.value * 100);
  const stems = MODE_STEMS[progress.mode] ?? MODE_STEMS.auto;
  const stageText =
    progress.stage === "separating" && progress.mode === "auto"
      ? "Separating and detecting active stems (up to 6)"
      : STAGES[progress.stage];

  return (
    <main className="working">
      <h1>Unbraiding {progress.title}</h1>
      <div className="sheet">
        <span className="crop" aria-hidden="true" />
        <div
          className="stage"
          role="progressbar"
          aria-label="Separation progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <Braid theme={theme} stems={stems} progress={progress.value} label="The braid comes apart as separation advances" />
          <ul
            className={percent > 4 ? "names shown" : "names"}
            style={{ "--count": stems.length } as CSSProperties}
            aria-hidden="true"
          >
            {stems.map((stem) => (
              <li key={stem}>{STEMS[stem].label}</li>
            ))}
          </ul>
        </div>
      </div>
      <div className="readout">
        <strong>{percent}%</strong>
        <div aria-live="polite">
          <p>{stageText}</p>
          <p className="soft">{progress.eta !== null ? remaining(progress.eta) : "Keep this page open"}</p>
        </div>
        <button className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </main>
  );
}

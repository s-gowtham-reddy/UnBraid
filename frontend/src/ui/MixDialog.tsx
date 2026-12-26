import { useEffect, useRef, useState } from "react";
import { STEMS, type Faders, type Format, type StemName } from "../types";
import { Icon } from "./Icons";
import { Wave, type Layer } from "./Wave";

interface Props {
  layers: Layer[];
  scale: number;
  theme: string;
  faders: Faders;
  audible: StemName[];
  mp3: boolean;
  busy: boolean;
  format: Format;
  onClose: () => void;
  onSave: (stems: StemName[], useLevels: boolean, format: Format) => Promise<boolean>;
}

export function MixDialog({ layers, scale, theme, faders, audible, mp3, busy, format, onClose, onSave }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState<StemName[]>(audible);
  const [useLevels, setUseLevels] = useState(true);
  const [kind, setKind] = useState<Format>(mp3 ? format : "wav");

  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
  }, []);

  const close = () => dialog.current?.close();
  const save = async () => {
    if (await onSave(chosen, useLevels, kind)) close();
  };

  const shown = layers
    .filter((layer) => chosen.includes(layer.name))
    .map((layer) => ({ ...layer, level: useLevels ? (faders[layer.name]?.volume ?? 1) : 1 }));

  return (
    <dialog ref={dialog} className="panel" onClose={onClose} aria-labelledby="mix-title">
      <header>
        <h2 id="mix-title">Download a mix</h2>
        <button className="icon" onClick={close} aria-label="Close">
          <Icon name="close" />
        </button>
      </header>
      <p className="soft">Ticked stems are summed into one file. Unticked ones are left out.</p>
      <ul className="picks">
        {layers.map(({ name }) => (
          <li key={name}>
            <label style={{ "--c": `var(--${name})` } as React.CSSProperties}>
              <input
                type="checkbox"
                checked={chosen.includes(name)}
                onChange={(event) =>
                  setChosen((current) => (event.target.checked ? [...current, name] : current.filter((item) => item !== name)))
                }
              />
              <span className="swatch" />
              <span>{STEMS[name].label}</span>
              <span className="soft">{Math.round((useLevels ? (faders[name]?.volume ?? 1) : 1) * 100)}%</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="preview">
        <Wave layers={shown} scale={scale * 1.4} theme={theme} />
      </div>
      <label className="check">
        <input type="checkbox" checked={useLevels} onChange={(event) => setUseLevels(event.target.checked)} />
        <span>Use my volume faders</span>
      </label>
      {mp3 && (
        <div className="segment" role="group" aria-label="File format">
          {(["wav", "mp3"] as const).map((option) => (
            <button key={option} aria-pressed={kind === option} onClick={() => setKind(option)}>
              {option === "wav" ? "WAV, lossless" : "MP3, 320 kbps"}
            </button>
          ))}
        </div>
      )}
      <footer>
        <button className="button" onClick={close}>
          Cancel
        </button>
        <button className="button primary" disabled={!chosen.length || busy} onClick={save}>
          {busy ? "Preparing…" : "Download mix"}
        </button>
      </footer>
    </dialog>
  );
}

import { useEffect, useRef } from "react";
import { Icon } from "./Icons";

const SHORTCUTS = [
  ["Space", "Play or pause"],
  ["← →", "Jump 5 seconds"],
  ["Home", "Back to the start"],
  ["1 to 6", "Mute a stem"],
  ["Shift + 1 to 6", "Solo / isolate a stem"],
  ["L", "Loop on or off"],
  ["D", "Download a mix"],
  ["?", "Open this help"],
];

const WORDS = [
  ["Stem", "One part of a song as its own audio file, such as only the drums."],
  ["Mute and solo", "Mute silences a stem. Solo silences all the others."],
  ["Mix", "Several stems added back together. Nothing is separated again."],
  ["Bleed", "Faint traces of one instrument left in another stem. Expect a little."],
  ["Model and inference", "The model is a neural network already trained on many songs. Inference is running it on yours."],
  ["Spectrogram (STFT)", "A picture of which pitches sound at each moment. Many separation models, including this one, look at it."],
  ["Sample rate", "How many times a second the sound is measured. CD audio is 44.1 kHz."],
  ["WAV and MP3", "WAV keeps every sample. MP3 is smaller and throws away detail you are unlikely to hear."],
  ["Clipping", "Distortion when a sum of sounds goes past the loudest value a file can hold. Unbraid turns the whole mix down instead."],
  ["SDR", "A score in decibels for how cleanly a stem was separated. Higher is better."],
];

export function Help({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="panel drawer" onClose={onClose} aria-labelledby="help-title">
      <header>
        <h2 id="help-title">Help</h2>
        <button className="icon" onClick={() => dialog.current?.close()} aria-label="Close help">
          <Icon name="close" />
        </button>
      </header>
      <h3>How it works</h3>
      <ol>
        <li>You pick a song, and it is checked and decoded.</li>
        <li>The Demucs model splits it into up to six stems (vocals, drums, bass, guitar, piano and other), a few seconds of audio at a time.</li>
        <li>In Detect mode, Unbraid checks each stem's energy and active frames so quiet or bleed-only stems are flagged and can be hidden or shown anytime.</li>
        <li>The stems play in perfect sync here. Use M to mute, S to isolate/solo, and download any stem or mix.</li>
        <li>The files are deleted when you are done.</li>
      </ol>
      <p>Separation is an estimate. Synths, strings and wind share the “Other” stem, guitar and piano can share some mid-range bleed, and open-source models cannot discover arbitrary unlisted instruments.</p>
      <h3>Keyboard</h3>
      <dl className="keys">
        {SHORTCUTS.map(([keys, action]) => (
          <div key={keys}>
            <dt>
              <kbd>{keys}</kbd>
            </dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
      <p>Drag along the time ruler to mark a section to loop.</p>
      <h3>Words you will see</h3>
      <dl>
        {WORDS.map(([word, meaning]) => (
          <div key={word}>
            <dt>{word}</dt>
            <dd>{meaning}</dd>
          </div>
        ))}
      </dl>
      <h3>Your files and rights</h3>
      <p>Only split music you are allowed to use, and keep the results for personal use unless you hold the rights.</p>
    </dialog>
  );
}

import type { Stem, StemName } from "../types";

const RATE = 44100;
const BEAT = 0.625;
const BAR = BEAT * 4;
const BARS = 12;
const SECONDS = BAR * BARS + 1.5;
const LENGTH = Math.ceil(SECONDS * RATE);
const TAU = Math.PI * 2;

type Stereo = [Float32Array, Float32Array];
type Voice = (time: number) => number;

const hertz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return (((value ^ (value >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

function filter(kind: "low" | "high" | "band", frequency: number, q: number): (input: number) => number {
  const omega = (TAU * frequency) / RATE;
  const alpha = Math.sin(omega) / (2 * q);
  const cos = Math.cos(omega);
  const a0 = 1 + alpha;
  const numerator =
    kind === "low"
      ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
      : kind === "high"
        ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
        : [alpha, 0, -alpha];
  const [b0, b1, b2] = numerator.map((value) => value / a0);
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (input) => {
    const output = b0 * input + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = input;
    y2 = y1;
    y1 = output;
    return output;
  };
}

const blank = (): Stereo => [new Float32Array(LENGTH), new Float32Array(LENGTH)];

function place(target: Stereo, at: number, seconds: number, pan: number, voice: Voice): void {
  const start = Math.round(at * RATE);
  const count = Math.round(seconds * RATE);
  const left = Math.cos(((pan + 1) * Math.PI) / 4);
  const right = Math.sin(((pan + 1) * Math.PI) / 4);
  for (let index = 0; index < count && start + index < LENGTH; index++) {
    const value = voice(index / RATE);
    target[0][start + index] += value * left;
    target[1][start + index] += value * right;
  }
}

const CHORDS = [
  { root: 45, notes: [57, 60, 64] },
  { root: 41, notes: [53, 57, 60] },
  { root: 48, notes: [55, 60, 64] },
  { root: 43, notes: [55, 59, 62] },
];

function drums(): Stereo {
  const out = blank();
  const noise = seeded(7);
  const kick = (at: number, level: number) => {
    let phase = 0;
    place(out, at, 0.4, 0, (t) => {
      phase += (TAU * (46 + 110 * Math.exp(-t * 30))) / RATE;
      return Math.sin(phase) * Math.exp(-t * 9) * level;
    });
  };
  const snare = (at: number, level: number) => {
    const shape = filter("band", 2100, 0.7);
    place(out, at, 0.25, 0.05, (t) => (shape(noise()) * 1.6 * Math.exp(-t * 17) + Math.sin(TAU * 188 * t) * 0.5 * Math.exp(-t * 26)) * level);
  };
  const hat = (at: number, level: number) => {
    const shape = filter("high", 7600, 0.8);
    place(out, at, 0.09, 0.3, (t) => shape(noise()) * Math.exp(-t * 62) * level);
  };
  for (let bar = 0; bar < BARS; bar++) {
    const start = bar * BAR;
    for (let step = 0; step < 8; step++) hat(start + (step * BEAT) / 2, step % 2 ? 0.14 : 0.24);
    if (bar < 2) {
      kick(start, 0.7);
      continue;
    }
    kick(start, 0.95);
    kick(start + BEAT * 2, 0.85);
    kick(start + BEAT * 2.5, 0.6);
    snare(start + BEAT, 0.6);
    snare(start + BEAT * 3, 0.65);
    if (bar === 7 || bar === 11) for (let step = 0; step < 4; step++) snare(start + BEAT * (3 + step / 4), 0.22 + step * 0.1);
  }
  return out;
}

function bass(): Stereo {
  const out = blank();
  const pattern = [0, 0, 12, 0, 0, 12, 0, 7];
  for (let bar = 2; bar < BARS; bar++) {
    const chord = CHORDS[bar % 4];
    pattern.forEach((interval, step) => {
      const frequency = hertz(chord.root + interval - 12);
      const low = filter("low", 420, 1.1);
      place(out, bar * BAR + (step * BEAT) / 2, BEAT / 2 - 0.015, 0, (t) => {
        const saw = 2 * ((t * frequency) % 1) - 1;
        const envelope = Math.min(1, t * 200) * Math.min(1, (BEAT / 2 - 0.015 - t) * 80) * (0.55 + 0.45 * Math.exp(-t * 7));
        return (low(saw) * 0.55 + Math.sin(TAU * frequency * t) * 0.6) * envelope * 0.62;
      });
    });
  }
  return out;
}

function pluck(out: Stereo, at: number, midi: number, level: number, pan: number, noise: () => number): void {
  const period = Math.round(RATE / hertz(midi));
  const string = new Float32Array(period);
  for (let index = 0; index < period; index++) string[index] = noise();
  let cursor = 0;
  place(out, at, 0.9, pan, (t) => {
    const value = string[cursor];
    const next = (cursor + 1) % period;
    string[cursor] = (value + string[next]) * 0.4975;
    cursor = next;
    return value * level * Math.min(1, (0.9 - t) * 12);
  });
}

function other(): Stereo {
  const out = blank();
  const noise = seeded(21);
  for (let bar = 0; bar < BARS; bar++) {
    const chord = CHORDS[bar % 4];
    chord.notes.forEach((midi, voice) => {
      for (const [detune, pan] of [[0.997, -0.6], [1.003, 0.6]]) {
        const frequency = hertz(midi) * detune;
        const low = filter("low", 1300, 0.7);
        place(out, bar * BAR, BAR + 0.25, pan, (t) => {
          const saw = 2 * ((t * frequency + voice * 0.31) % 1) - 1;
          return low(saw) * Math.min(1, t * 4) * Math.min(1, (BAR + 0.25 - t) * 4) * 0.072;
        });
      }
    });
    if (bar >= 4) {
      const order = [0, 1, 2, 1, 0, 2, 1, 2];
      order.forEach((note, step) => pluck(out, bar * BAR + (step * BEAT) / 2, chord.notes[note] + 12, 0.17, -0.35, noise));
    }
  }
  return out;
}

const VOWELS = {
  ah: [[800, 1], [1150, 0.55], [2900, 0.2]],
  oh: [[460, 1], [800, 0.45], [2830, 0.12]],
  ee: [[320, 0.8], [2250, 0.5], [2950, 0.3]],
} as const;

type Note = [bar: number, beat: number, beats: number, midi: number, vowel: keyof typeof VOWELS];

const MELODY: Note[] = [
  [2, 0, 1.5, 76, "ah"], [2, 1.5, 0.5, 74, "ah"], [2, 2, 1, 72, "oh"], [2, 3, 1, 69, "oh"],
  [3, 0, 2.5, 72, "ah"], [3, 3, 1, 69, "oh"],
  [4, 0, 1.5, 76, "ee"], [4, 1.5, 0.5, 74, "ah"], [4, 2, 2, 72, "ah"],
  [5, 0, 1, 71, "oh"], [5, 1, 1, 74, "ah"], [5, 2, 2, 71, "oh"],
  [7, 2, 0.5, 72, "ah"], [7, 2.5, 0.5, 74, "ah"], [7, 3, 1, 76, "ee"],
  [8, 0, 2, 79, "ah"], [8, 2, 1, 76, "ee"], [8, 3, 1, 74, "ah"],
  [9, 0, 2.5, 72, "oh"], [9, 3, 1, 72, "ah"],
  [10, 0, 1.5, 76, "ah"], [10, 1.5, 0.5, 74, "ah"], [10, 2, 1, 72, "oh"], [10, 3, 1, 74, "ah"],
  [11, 0, 3.5, 69, "ah"],
];

function vocals(): Stereo {
  const out = blank();
  const breath = seeded(99);
  for (const [bar, beat, beats, midi, vowel] of MELODY) {
    const frequency = hertz(midi - 12);
    const seconds = beats * BEAT + 0.08;
    const formants = VOWELS[vowel].map(([center, weight]) => ({ pass: filter("band", center, center / 110), weight }));
    const soften = filter("low", 3600, 0.7);
    let phase = 0;
    place(out, bar * BAR + beat * BEAT, seconds, 0.04, (t) => {
      const vibrato = 1 + 0.011 * Math.sin(TAU * 5.4 * t) * Math.min(1, Math.max(0, t - 0.18) * 3);
      const glide = 1 - 0.035 * Math.exp(-t * 28);
      phase = (phase + (frequency * vibrato * glide) / RATE) % 1;
      const source = soften(2 * phase - 1 + breath() * 0.06);
      let value = 0;
      for (const formant of formants) value += formant.pass(source) * formant.weight;
      return value * Math.min(1, t * 16) * Math.min(1, (seconds - t) * 9) * 2.4;
    });
  }
  const delay = Math.round(BEAT * 0.75 * RATE);
  const dry = out[0].slice();
  for (let index = delay; index < LENGTH; index++) {
    out[0][index] += (out[0][index - delay] - dry[index - delay]) * 0.3 + dry[index - delay] * 0.12;
    out[1][index] += dry[index - delay] * 0.22;
  }
  return out;
}

const WRITERS: [StemName, () => Stereo, number][] = [
  ["vocals", vocals, 0.42],
  ["drums", drums, 0.6],
  ["bass", bass, 0.44],
  ["other", other, 0.34],
];

export function composeDemo(context: BaseAudioContext): Stem[] {
  const rendered = WRITERS.map(([name, write, target]) => {
    const audio = write();
    let peak = 0;
    for (const channel of audio) for (const value of channel) peak = Math.max(peak, Math.abs(value));
    return { name, audio, scale: target / peak };
  });
  return rendered.map(({ name, audio, scale }) => {
    const buffer = context.createBuffer(2, LENGTH, RATE);
    audio.forEach((channel, index) => {
      const data = buffer.getChannelData(index);
      for (let sample = 0; sample < LENGTH; sample++) data[sample] = Math.round(channel[sample] * scale * 32767) / 32768;
    });
    return { name, buffer };
  });
}

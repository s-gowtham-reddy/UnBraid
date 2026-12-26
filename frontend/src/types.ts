export type StemName = "vocals" | "drums" | "bass" | "guitar" | "piano" | "other" | "instrumental";
export type Mode = "auto" | "six" | "four" | "two";
export type Format = "wav" | "mp3";

export const STEMS: Record<StemName, { label: string; hint: string }> = {
  vocals: { label: "Vocals", hint: "Lead and backing voices" },
  drums: { label: "Drums", hint: "Kit and percussion" },
  bass: { label: "Bass", hint: "Bass guitar and synth bass" },
  guitar: { label: "Guitar", hint: "Electric and acoustic guitar" },
  piano: { label: "Piano", hint: "Piano and keyboards" },
  other: { label: "Other", hint: "Synths, strings and the rest" },
  instrumental: { label: "Instrumental", hint: "Everything but the voices" },
};

export interface StemStat {
  present: boolean;
  rms_db: number;
  peak_db: number;
  energy_pct: number;
  active_pct: number;
}

export interface Health {
  ok: boolean;
  version: string;
  model: string;
  modes?: Mode[];
  models?: Partial<Record<Mode, string>>;
  device: string;
  model_loaded: boolean;
  limits: { max_upload_mb: number; max_seconds: number; idle_seconds: number };
}

export interface JobInfo {
  id: string;
  title: string;
  mode: Mode;
  model?: string;
  status: "queued" | "processing" | "done" | "error" | "cancelled";
  stage: string;
  progress: number;
  error: string | null;
  duration: number;
  queue_position: number | null;
  eta_seconds: number | null;
  expires_in: number | null;
  stems: StemName[];
  detected_stems?: StemName[];
  stem_stats?: Partial<Record<StemName, StemStat>>;
}

export interface Stem {
  name: StemName;
  buffer: AudioBuffer;
}

export interface Song {
  jobId: string | null;
  title: string;
  mode: Mode;
  model: string | null;
  stems: Stem[];
  detectedStems: StemName[];
  stemStats: Partial<Record<StemName, StemStat>>;
  expiresIn: number | null;
}

export interface Fader {
  volume: number;
  muted: boolean;
  solo: boolean;
}

export type Faders = Partial<Record<StemName, Fader>>;

export interface Region {
  start: number;
  end: number;
}

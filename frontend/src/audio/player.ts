import type { Region, Stem, StemName } from "../types";

interface Lane {
  buffer: AudioBuffer;
  gain: GainNode;
  meter: AnalyserNode;
  scratch: Float32Array<ArrayBuffer>;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export class Player {
  readonly duration: number;
  playing = false;
  private context: AudioContext;
  private master: GainNode;
  private lanes = new Map<StemName, Lane>();
  private sources: AudioBufferSourceNode[] = [];
  private anchor = 0;
  private offset = 0;
  private region: Region | null = null;
  private starting = false;

  constructor(context: AudioContext, stems: Stem[]) {
    this.context = context;
    this.duration = Math.max(...stems.map((stem) => stem.buffer.duration));
    this.master = context.createGain();
    this.master.connect(context.destination);
    for (const { name, buffer } of stems) {
      const gain = context.createGain();
      const meter = context.createAnalyser();
      meter.fftSize = 1024;
      gain.connect(meter);
      meter.connect(this.master);
      this.lanes.set(name, { buffer, gain, meter, scratch: new Float32Array(meter.fftSize) });
    }
  }

  position(): number {
    if (!this.playing) return this.offset;
    const raw = this.offset + Math.max(0, this.context.currentTime - this.anchor);
    const region = this.region;
    if (region && raw >= region.end) return region.start + ((raw - region.start) % (region.end - region.start));
    return Math.min(raw, this.duration);
  }

  async play(): Promise<void> {
    if (this.playing || this.starting) return;
    this.starting = true;
    try {
      if (this.context.state !== "running") await this.context.resume();
      if (this.offset >= this.duration - 0.01) this.offset = 0;
      this.start();
    } finally {
      this.starting = false;
    }
  }

  pause(): void {
    if (!this.playing) return;
    this.offset = this.position();
    this.halt();
  }

  seek(time: number): void {
    const next = clamp(time, 0, this.duration);
    this.rebuild(() => {
      if (this.region && (next < this.region.start || next >= this.region.end)) this.region = null;
      this.offset = next;
    });
  }

  setRegion(region: Region | null): void {
    if (!region && !this.region) return;
    const at = this.position();
    this.rebuild(() => {
      this.region = region;
      this.offset = region && (at < region.start || at >= region.end) ? region.start : at;
    });
  }

  setLevel(name: StemName, level: number): void {
    this.lanes.get(name)?.gain.gain.setTargetAtTime(level, this.context.currentTime, 0.012);
  }

  setMaster(level: number): void {
    this.master.gain.setTargetAtTime(level, this.context.currentTime, 0.012);
  }

  meter(name: StemName): number {
    const lane = this.lanes.get(name);
    if (!lane || !this.playing) return 0;
    lane.meter.getFloatTimeDomainData(lane.scratch);
    let peak = 0;
    for (const sample of lane.scratch) peak = Math.max(peak, Math.abs(sample));
    return Math.min(1, peak);
  }

  dispose(): void {
    if (this.playing) this.halt();
    this.master.disconnect();
  }

  private rebuild(change: () => void): void {
    const resume = this.playing;
    if (resume) this.halt();
    change();
    if (resume) this.start();
  }

  private start(): void {
    const when = this.context.currentTime + 0.03;
    for (const lane of this.lanes.values()) {
      const source = this.context.createBufferSource();
      source.buffer = lane.buffer;
      if (this.region) {
        source.loop = true;
        source.loopStart = this.region.start;
        source.loopEnd = this.region.end;
      }
      source.connect(lane.gain);
      source.start(when, this.offset);
      this.sources.push(source);
    }
    this.anchor = when;
    this.playing = true;
  }

  private halt(): void {
    for (const source of this.sources) {
      source.stop();
      source.disconnect();
    }
    this.sources = [];
    this.playing = false;
  }
}

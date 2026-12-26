import { useEffect, useRef } from "react";
import type { StemName } from "../types";
import { fit, token } from "./canvas";

const DEFAULT_INKS: StemName[] = ["vocals", "drums", "bass", "guitar", "piano", "other"];

const unit = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (value: number) => value * value * (3 - 2 * value);
const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;

function envelope(name: StemName, at: number): number {
  if (name === "vocals") {
    const gate = unit((Math.sin(at / 118) + Math.sin(at / 47) * 0.35 + 0.35) * 1.8);
    return 0.08 + gate * (0.42 + 0.55 * Math.abs(Math.sin(at / 13) * Math.sin(at / 31)));
  }
  if (name === "drums") {
    const beat = at / 46;
    const phase = beat - Math.floor(beat);
    return 0.1 + Math.exp(-phase * 5) * (Math.abs(Math.floor(beat)) % 2 ? 0.66 : 1);
  }
  if (name === "bass") return 0.52 + 0.3 * Math.sin(at / 71) + 0.12 * Math.sin(at / 9);
  if (name === "guitar") return 0.25 + 0.38 * Math.abs(Math.sin(at / 37) * Math.cos(at / 19)) + 0.08 * Math.sin(at / 7);
  if (name === "piano") return 0.18 + 0.42 * Math.exp(-((at / 64) - Math.floor(at / 64)) * 3.2);
  return 0.3 + 0.24 * Math.abs(Math.sin(at / 29) + Math.sin(at / 53)) + 0.07 * Math.sin(at / 5);
}

interface Props {
  theme: string;
  stems?: StemName[];
  open?: boolean;
  progress?: number;
  label: string;
}

export function Braid({ theme, stems = DEFAULT_INKS, open = false, progress, label }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const target = useRef({ open, progress });
  target.current = { open, progress };
  const eased = useRef({ spread: 0, progress: 0, time: 0 });
  const key = stems.join(",");

  useEffect(() => {
    const element = canvas.current!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const list = stems.length ? stems : DEFAULT_INKS;
    const colors = list.map((ink) => token(element, ink));
    const blend = token(element, "blend") as GlobalCompositeOperation;
    let frame = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const step = Math.min(0.05, (now - last) / 1000);
      last = now;
      const state = eased.current;
      const ease = still ? 1 : 1 - Math.exp(-step * 6);
      if (!still) state.time += step;
      state.spread += ((target.current.open ? 1 : 0) - state.spread) * ease;
      state.progress += ((target.current.progress ?? 0) - state.progress) * ease;
      const context = fit(element);
      if (context) {
        const width = element.clientWidth;
        const height = element.clientHeight;
        const soft = Math.min(200, width * 0.24);
        const wave = Math.max(180, width / 3.6);
        const staged = target.current.progress !== undefined;
        const scale = list.length >= 6 ? 0.8 : list.length <= 2 ? 1.2 : 1;
        context.globalCompositeOperation = blend;
        for (let x = 1; x < width; x += 5) {
          const amount = staged
            ? smooth(unit((state.progress * (width + soft) - x) / soft))
            : smooth(unit(state.spread * 1.7 - (x / width) * 0.7));
          list.forEach((name, strand) => {
            const turn = (x / wave) * Math.PI * 2 - state.time * 0.55 + (strand * Math.PI * 2) / list.length;
            const braided = height / 2 + Math.sin(turn) * height * 0.19;
            const lane = (height * (strand + 0.5)) / list.length;
            const center = mix(braided, lane, amount);
            const reach = mix(height * 0.17, height * 0.108, amount) * scale;
            const half = 1.4 + envelope(name, x + state.time * 22) * reach;
            context.fillStyle = colors[strand];
            context.beginPath();
            context.roundRect(x, center - half, 3.4, half * 2, 1.7);
            context.fill();
          });
        }
        context.globalCompositeOperation = "source-over";
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [theme, key]);

  return <canvas ref={canvas} className="braid" role="img" aria-label={label} />;
}

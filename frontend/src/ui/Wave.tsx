import { useEffect, useRef } from "react";
import type { Shape } from "../audio/peaks";
import type { StemName } from "../types";
import { fit, token } from "./canvas";

export interface Layer {
  name: StemName;
  shape: Shape;
  level: number;
}

interface Props {
  layers: Layer[];
  scale: number;
  theme: string;
}

export function Wave({ layers, scale, theme }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const key = layers.map((layer) => `${layer.name}:${layer.level.toFixed(2)}`).join();

  useEffect(() => {
    const element = canvas.current!;
    const paint = () => {
      const context = fit(element);
      if (!context) return;
      const width = element.clientWidth;
      const height = element.clientHeight;
      const middle = height / 2;
      context.globalCompositeOperation = token(element, "blend") as GlobalCompositeOperation;
      for (const { name, shape, level } of layers) {
        context.fillStyle = token(element, name);
        const buckets = shape.peak.length;
        for (let x = 0; x < width; x += 3) {
          const from = Math.floor((x / width) * buckets);
          const to = Math.max(from + 1, Math.floor(((x + 3) / width) * buckets));
          let top = 0;
          let body = 0;
          for (let index = from; index < to && index < buckets; index++) {
            top = Math.max(top, shape.peak[index]);
            body += shape.body[index];
          }
          body /= to - from;
          const reach = (value: number) => Math.min(middle - 3, Math.max(0.75, (value / scale) * level * (middle - 6)));
          context.globalAlpha = 0.58;
          context.fillRect(x, middle - reach(top), 2, reach(top) * 2);
          context.globalAlpha = 1;
          const core = reach(body * 1.25);
          context.fillRect(x, middle - core, 2, core * 2);
        }
      }
      context.globalCompositeOperation = "source-over";
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(element);
    return () => observer.disconnect();
  }, [key, scale, theme, layers]);

  return <canvas ref={canvas} aria-hidden="true" />;
}

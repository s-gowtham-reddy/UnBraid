export interface Shape {
  peak: Float32Array;
  body: Float32Array;
}

export function shapeOf(buffer: AudioBuffer, buckets = 2400): Shape {
  const peak = new Float32Array(buckets);
  const body = new Float32Array(buckets);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
  const size = buffer.length / buckets;
  for (let bucket = 0; bucket < buckets; bucket++) {
    const from = Math.floor(bucket * size);
    const to = Math.max(from + 1, Math.floor((bucket + 1) * size));
    let top = 0;
    let energy = 0;
    for (const data of channels) {
      for (let index = from; index < to && index < data.length; index++) {
        const value = data[index];
        top = Math.max(top, Math.abs(value));
        energy += value * value;
      }
    }
    peak[bucket] = top;
    body[bucket] = Math.sqrt(energy / ((to - from) * channels.length));
  }
  return { peak, body };
}

export function loudest(shapes: Shape[]): number {
  let top = 0.05;
  for (const shape of shapes) for (const value of shape.peak) top = Math.max(top, value);
  return top;
}

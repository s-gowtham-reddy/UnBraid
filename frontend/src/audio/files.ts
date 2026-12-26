export interface Part {
  buffer: AudioBuffer;
  gain: number;
}

export function mixParts(parts: Part[]): Float32Array[] {
  const channels = Math.max(...parts.map((part) => part.buffer.numberOfChannels));
  const length = Math.max(...parts.map((part) => part.buffer.length));
  const out = Array.from({ length: channels }, () => new Float32Array(length));
  for (const { buffer, gain } of parts) {
    for (let channel = 0; channel < channels; channel++) {
      const data = buffer.getChannelData(Math.min(channel, buffer.numberOfChannels - 1));
      const target = out[channel];
      for (let index = 0; index < data.length; index++) target[index] += data[index] * gain;
    }
  }
  let peak = 0;
  for (const data of out) for (const value of data) peak = Math.max(peak, Math.abs(value));
  if (peak > 0.999) {
    const scale = 0.999 / peak;
    for (const data of out) for (let index = 0; index < data.length; index++) data[index] *= scale;
  }
  return out;
}

export function channelsOf(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
}

export function encodeWav(channels: Float32Array[], rate: number): Uint8Array<ArrayBuffer> {
  const length = channels[0].length;
  const bytes = length * channels.length * 2;
  const output = new Uint8Array(44 + bytes);
  const view = new DataView(output.buffer);
  const text = (at: number, value: string) => {
    for (let index = 0; index < value.length; index++) output[at + index] = value.charCodeAt(index);
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + bytes, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels.length * 2, true);
  view.setUint16(32, channels.length * 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, bytes, true);
  let at = 44;
  for (let index = 0; index < length; index++) {
    for (const data of channels) {
      view.setInt16(at, Math.max(-32768, Math.min(32767, Math.round(data[index] * 32768))), true);
      at += 2;
    }
  }
  return output;
}

const CRC = new Uint32Array(256).map((_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function zipStore(entries: { name: string; data: Uint8Array<ArrayBuffer> }[]): Blob {
  const encoder = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const label = encoder.encode(name);
    const crc = crc32(data);
    const local = new Uint8Array(30 + label.length);
    const head = new DataView(local.buffer);
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x0800, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, data.length, true);
    head.setUint32(22, data.length, true);
    head.setUint16(26, label.length, true);
    local.set(label, 30);
    const central = new Uint8Array(46 + label.length);
    const record = new DataView(central.buffer);
    record.setUint32(0, 0x02014b50, true);
    record.setUint16(4, 20, true);
    record.setUint16(6, 20, true);
    record.setUint16(8, 0x0800, true);
    record.setUint32(16, crc, true);
    record.setUint32(20, data.length, true);
    record.setUint32(24, data.length, true);
    record.setUint16(28, label.length, true);
    record.setUint32(42, offset, true);
    central.set(label, 46);
    parts.push(local, data);
    directory.push(central);
    offset += local.length + data.length;
  }
  const end = new Uint8Array(22);
  const tail = new DataView(end.buffer);
  tail.setUint32(0, 0x06054b50, true);
  tail.setUint16(8, entries.length, true);
  tail.setUint16(10, entries.length, true);
  tail.setUint32(12, directory.reduce((sum, item) => sum + item.length, 0), true);
  tail.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end], { type: "application/zip" });
}

export function safeName(value: string): string {
  return value.replace(/[\u0000-\u001f<>:"/\\|?*]+/g, " ").trim().slice(0, 120) || "song";
}

interface Downloads {
  save(request: { filename: string; data: Blob }): Promise<unknown>;
}

interface Host {
  claude?: { use?: (name: "downloads") => Promise<Downloads | null> };
}

export async function saveFile(blob: Blob, filename: string): Promise<void> {
  const host = (window as unknown as Host).claude;
  if (host?.use) {
    const downloads = await host.use("downloads");
    if (!downloads) throw new Error("Saving files is not available in this view.");
    if (filename.endsWith(".wav")) {
      const data = new Uint8Array(await blob.arrayBuffer());
      await downloads.save({ filename: filename.replace(/wav$/, "zip"), data: zipStore([{ name: filename, data }]) });
    } else {
      await downloads.save({ filename, data: blob });
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

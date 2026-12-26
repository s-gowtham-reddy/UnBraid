import type { Format, Health, JobInfo, Mode, StemName } from "./types";

const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");
const apiUrl = (path: string) => `${API_BASE}${path}`;

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function detailOf(text: string, status: number): string {
  try {
    const body = JSON.parse(text);
    if (typeof body.detail === "string") return body.detail;
  } catch {
    return `The server answered with error ${status}.`;
  }
  return `The server answered with error ${status}.`;
}

async function call(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError("Unbraid is not answering. Check that the app is still running.", 0);
  }
  if (!response.ok) throw new ApiError(detailOf(await response.text(), response.status), response.status);
  return response;
}

export async function findServer(): Promise<Health | null> {
  try {
    const response = await fetch(apiUrl("/api/health"), { signal: AbortSignal.timeout(4000) });
    const body = await response.json();
    return response.ok && body?.ok === true && body.limits ? (body as Health) : null;
  } catch {
    return null;
  }
}

export function createJob(
  file: File,
  mode: Mode,
  onSent: (fraction: number) => void,
  signal: AbortSignal,
): Promise<JobInfo> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const form = new FormData();
    form.append("file", file);
    form.append("mode", mode);
    request.open("POST", apiUrl("/api/jobs"));
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onSent(event.loaded / event.total);
    };
    request.onload = () => {
      if (request.status === 202) resolve(JSON.parse(request.responseText));
      else reject(new ApiError(detailOf(request.responseText, request.status), request.status));
    };
    request.onerror = () => reject(new ApiError("The upload was interrupted. Try again.", 0));
    request.onabort = () => reject(new DOMException("Cancelled", "AbortError"));
    signal.addEventListener("abort", () => request.abort(), { once: true });
    request.send(form);
  });
}

const jobPath = (id: string) => apiUrl(`/api/jobs/${encodeURIComponent(id)}`);

export const getJob = async (id: string): Promise<JobInfo> => (await call(jobPath(id))).json();

export const touchJob = async (id: string): Promise<JobInfo> =>
  (await call(`${jobPath(id)}/touch`, { method: "POST" })).json();

export const deleteJob = async (id: string): Promise<void> => {
  await call(jobPath(id), { method: "DELETE", keepalive: true });
};

export const releaseJob = (id: string): void => {
  navigator.sendBeacon(`${jobPath(id)}/release`);
};

export const fetchStem = async (id: string, stem: StemName, format: Format): Promise<Blob> =>
  (await call(`${jobPath(id)}/stems/${stem}?format=${format}`)).blob();

export const fetchArchive = async (id: string, format: Format): Promise<Blob> =>
  (await call(`${jobPath(id)}/archive?format=${format}`)).blob();

export const fetchMix = async (
  id: string,
  stems: StemName[],
  gains: Record<string, number>,
  format: Format,
): Promise<Blob> =>
  (
    await call(`${jobPath(id)}/mix`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stems, gains, format }),
    })
  ).blob();

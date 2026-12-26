import { useCallback, useEffect, useRef, useState } from "react";
import { createJob, deleteJob, fetchStem, findServer, getJob, releaseJob, ApiError } from "../api";
import { composeDemo } from "../audio/demo";
import type { Health, JobInfo, Mode, Song, Stem } from "../types";
import { Help } from "./Help";
import { Home } from "./Home";
import { Icon, Mark } from "./Icons";
import { Studio } from "./Studio";
import { Working, type Progress } from "./Working";

type View = { name: "home" } | { name: "working"; progress: Progress } | { name: "studio"; song: Song };

const REMEMBER = "unbraid-job";
const THEME = "unbraid-theme";

function recall(store: () => Storage, key: string): string | null {
  try {
    return store().getItem(key);
  } catch {
    return null;
  }
}

function keep(store: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) store().removeItem(key);
    else store().setItem(key, value);
  } catch {
    return;
  }
}

const STAGE_NAMES: Record<string, Progress["stage"]> = {
  loading: "loading",
  separating: "separating",
  writing: "writing",
  done: "writing",
};

const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function startingTheme(): "light" | "dark" {
  const current = document.documentElement.dataset.theme;
  if (current === "light" || current === "dark") return current;
  const saved = recall(() => localStorage, THEME);
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function App() {
  const [theme, setTheme] = useState(startingTheme);
  const [health, setHealth] = useState<Health | null | undefined>(undefined);
  const [view, setView] = useState<View>({ name: "home" });
  const [error, setError] = useState<string | null>(null);
  const [helping, setHelping] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const run = useRef<AbortController | null>(null);
  const job = useRef<string | null>(null);
  const started = useRef(false);
  const applied = useRef(theme);

  if (applied.current !== theme || !document.documentElement.dataset.theme) {
    document.documentElement.dataset.theme = theme;
    applied.current = theme;
  }

  const context = useCallback(() => {
    audio.current ??= new AudioContext({ sampleRate: 44100 });
    return audio.current;
  }, []);

  const forget = useCallback(() => {
    job.current = null;
    keep(() => sessionStorage, REMEMBER, null);
  }, []);

  const goHome = useCallback(
    (message: string | null = null) => {
      run.current?.abort();
      if (job.current) deleteJob(job.current).catch(() => undefined);
      forget();
      setToast(null);
      setError(message);
      setView({ name: "home" });
    },
    [forget],
  );

  const follow = useCallback(
    async (first: JobInfo, signal: AbortSignal) => {
      let info = first;
      let misses = 0;
      const show = (stage: Progress["stage"], value: number, eta: number | null = null) =>
        setView({ name: "working", progress: { title: info.title, mode: info.mode, stage, value, eta } });
      while (info.status === "queued" || info.status === "processing") {
        const stage = info.status === "queued" ? "queued" : (STAGE_NAMES[info.stage] ?? "loading");
        show(stage, 0.04 + info.progress * 0.9, info.eta_seconds);
        await pause(700);
        if (signal.aborted) return;
        try {
          info = await getJob(info.id);
          misses = 0;
        } catch (problem) {
          if (problem instanceof ApiError && problem.status === 0 && ++misses < 6) continue;
          throw problem;
        }
        if (signal.aborted) return;
      }
      if (info.status !== "done") throw new Error(info.error ?? "Separation stopped before it finished.");
      const stems: Stem[] = [];
      for (const name of info.stems) {
        show("fetching", 0.94 + (0.06 * stems.length) / info.stems.length);
        const data = await (await fetchStem(info.id, name, "wav")).arrayBuffer();
        const buffer = await context().decodeAudioData(data);
        if (signal.aborted) return;
        stems.push({ name, buffer });
      }
      setView({
        name: "studio",
        song: {
          jobId: info.id,
          title: info.title,
          mode: info.mode,
          model: info.model ?? null,
          stems,
          detectedStems: info.detected_stems ?? info.stems,
          stemStats: info.stem_stats ?? {},
          expiresIn: info.expires_in,
        },
      });
    },
    [context],
  );

  const fail = useCallback(
    (problem: unknown, signal: AbortSignal) => {
      if (signal.aborted) return;
      goHome(problem instanceof Error ? problem.message : "Something went wrong. Try again.");
    },
    [goHome],
  );

  const upload = useCallback(
    async (file: File, mode: Mode) => {
      const limit = health?.limits.max_upload_mb ?? 60;
      if (file.size > limit * 1024 * 1024) return setError(`That file is ${Math.ceil(file.size / 1048576)} MB. The limit is ${limit} MB.`);
      run.current?.abort();
      const controller = new AbortController();
      run.current = controller;
      setError(null);
      context().resume().catch(() => undefined);
      const title = file.name.replace(/\.[^.]+$/, "") || "your song";
      const sending = (value: number) =>
        setView({ name: "working", progress: { title, mode, stage: "sending", value, eta: null } });
      sending(0);
      try {
        const info = await createJob(file, mode, (fraction) => sending(fraction * 0.04), controller.signal);
        job.current = info.id;
        keep(() => sessionStorage, REMEMBER, info.id);
        await follow(info, controller.signal);
      } catch (problem) {
        fail(problem, controller.signal);
      }
    },
    [health, context, follow, fail],
  );

  const demo = useCallback(async () => {
    setPreparing(true);
    setError(null);
    const engine = context();
    engine.resume().catch(() => undefined);
    await pause(30);
    try {
      const stems = composeDemo(engine);
      setView({
        name: "studio",
        song: {
          jobId: null,
          title: "Unbraid demo",
          mode: "four",
          model: "demo",
          stems,
          detectedStems: stems.map((stem) => stem.name),
          stemStats: {},
          expiresIn: null,
        },
      });
    } catch {
      setError("This browser could not create the demo audio.");
    } finally {
      setPreparing(false);
    }
  }, [context]);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      const next = document.documentElement.dataset.theme;
      if (next === "light" || next === "dark") setTheme(next);
    });
    observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    findServer().then(async (found) => {
      setHealth(found);
      const id = found && recall(() => sessionStorage, REMEMBER);
      if (!id) return;
      const controller = new AbortController();
      run.current = controller;
      try {
        const info = await getJob(id);
        job.current = id;
        await follow(info, controller.signal);
      } catch (problem) {
        if (problem instanceof ApiError && problem.status === 404) forget();
        else fail(problem, controller.signal);
      }
    });
  }, [follow, fail, forget]);

  useEffect(() => {
    const leaving = () => job.current && releaseJob(job.current);
    const block = (event: DragEvent) => event.preventDefault();
    window.addEventListener("pagehide", leaving);
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("pagehide", leaving);
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "?") setHelping(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  const flip = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    keep(() => localStorage, THEME, next);
    setTheme(next);
  };

  return (
    <div className="app">
      <header className="masthead">
        <button className="brand" onClick={() => view.name !== "home" && goHome()} aria-label="Unbraid, start over">
          <Mark />
          <span>Unbraid</span>
        </button>
        <nav>
          <button className="icon" onClick={() => setHelping(true)} aria-label="Help">
            <Icon name="help" />
          </button>
          <button className="icon" onClick={flip} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
            <Icon name={theme === "dark" ? "sun" : "moon"} />
          </button>
        </nav>
      </header>

      {view.name === "home" && <Home health={health} theme={theme} error={error} preparing={preparing} onFile={upload} onDemo={demo} />}
      {view.name === "working" && <Working progress={view.progress} theme={theme} onCancel={() => goHome()} />}
      {view.name === "studio" && (
        <Studio song={view.song} context={context()} theme={theme} blocked={helping} onLeave={() => goHome()} notify={setToast} />
      )}

      {helping && <Help onClose={() => setHelping(false)} />}
      <p className={toast ? "toast shown" : "toast"} role="status">
        {toast}
      </p>
    </div>
  );
}

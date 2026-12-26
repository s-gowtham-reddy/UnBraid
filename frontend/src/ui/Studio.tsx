import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { deleteJob, fetchArchive, fetchMix, fetchStem, getJob, touchJob, ApiError } from "../api";
import { channelsOf, encodeWav, mixParts, safeName, saveFile, zipStore } from "../audio/files";
import { loudest, shapeOf } from "../audio/peaks";
import { Player } from "../audio/player";
import { STEMS, type Faders, type Format, type Region, type Song, type StemName } from "../types";
import { Icon } from "./Icons";
import { MixDialog } from "./MixDialog";
import { clock } from "./time";
import { Wave } from "./Wave";

const PRESETS: { id: string; label: string; keep: (name: StemName) => boolean; two: boolean; requires?: StemName }[] = [
  { id: "all", label: "Everything", keep: () => true, two: true },
  { id: "karaoke", label: "Karaoke", keep: (name) => name !== "vocals", two: true },
  { id: "acapella", label: "Acapella", keep: (name) => name === "vocals", two: true },
  { id: "rhythm", label: "Drums and bass", keep: (name) => name === "drums" || name === "bass", two: false },
  { id: "bass", label: "No bass", keep: (name) => name !== "bass", two: false, requires: "bass" },
  { id: "drums", label: "No drums", keep: (name) => name !== "drums", two: false, requires: "drums" },
  { id: "guitar", label: "No guitar", keep: (name) => name !== "guitar", two: false, requires: "guitar" },
  { id: "piano", label: "No piano", keep: (name) => name !== "piano", two: false, requires: "piano" },
];

const ink = (name: string) => ({ "--c": `var(--${name})` }) as CSSProperties;

interface Props {
  song: Song;
  context: AudioContext;
  theme: string;
  blocked: boolean;
  onLeave: () => void;
  notify: (message: string) => void;
}

export function Studio({ song, context, theme, blocked, onLeave, notify }: Props) {
  const names = useMemo(() => song.stems.map((stem) => stem.name), [song]);
  const detectedSet = useMemo(() => new Set(song.detectedStems.length ? song.detectedStems : names), [song.detectedStems, names]);
  const quietNames = useMemo(() => names.filter((name) => !detectedSet.has(name)), [names, detectedSet]);
  const hasAutoHidden = song.mode === "auto" && quietNames.length > 0;
  const [showQuiet, setShowQuiet] = useState(!hasAutoHidden);
  const visibleNames = useMemo(
    () => (showQuiet ? names : names.filter((name) => detectedSet.has(name))),
    [showQuiet, names, detectedSet],
  );
  const shapes = useMemo(() => song.stems.map((stem) => ({ name: stem.name, shape: shapeOf(stem.buffer) })), [song]);
  const scale = useMemo(() => loudest(shapes.map((item) => item.shape)), [shapes]);
  const duration = useMemo(() => Math.max(...song.stems.map((stem) => stem.buffer.duration)), [song]);
  const [faders, setFaders] = useState<Faders>(() =>
    Object.fromEntries(
      song.stems.map(({ name }) => [
        name,
        { volume: 1, muted: song.mode === "auto" && !(song.detectedStems.length ? song.detectedStems : names).includes(name), solo: false },
      ]),
    ),
  );
  const fadersRef = useRef(faders);
  fadersRef.current = faders;
  const [master, setMaster] = useState(0.9);
  const [playing, setPlaying] = useState(false);
  const [region, setRegion] = useState<Region | null>(null);
  const [looping, setLooping] = useState(false);
  const [format, setFormat] = useState<Format>("wav");
  const [mixing, setMixing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deadline, setDeadline] = useState(() => (song.expiresIn === null ? null : Date.now() + song.expiresIn * 1000));
  const [now, setNow] = useState(() => Date.now());
  const player = useRef<Player | null>(null);
  const root = useRef<HTMLElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const drag = useRef<{ from: number; x: number; moved: boolean; last: number } | null>(null);
  const touched = useRef(0);
  const server = song.jobId !== null && !gone;
  const twoStem = names.includes("instrumental");

  const soloing = names.some((name) => faders[name]!.solo);
  const audible = names.filter((name) => (soloing ? faders[name]!.solo : !faders[name]!.muted));
  const audibleKey = audible.join();
  const layers = useMemo(
    () =>
      shapes
        .filter((item) => audibleKey.split(",").includes(item.name))
        .map((item) => ({ ...item, level: faders[item.name]!.volume })),
    [shapes, faders, audibleKey],
  );
  const laneLayers = useMemo(() => shapes.map((item) => [{ ...item, level: faders[item.name]!.volume }]), [shapes, faders]);
  const mixLayers = useMemo(() => shapes.map((item) => ({ ...item, level: 1 })), [shapes]);

  useEffect(() => {
    const instance = new Player(context, song.stems);
    player.current = instance;
    return () => {
      instance.dispose();
      player.current = null;
    };
  }, [context, song]);

  useEffect(() => {
    for (const name of names) player.current?.setLevel(name, audibleKey.split(",").includes(name) ? faders[name]!.volume : 0);
  }, [faders, audibleKey, names]);

  useEffect(() => player.current?.setMaster(master), [master]);

  useEffect(() => player.current?.setRegion(looping ? region : null), [looping, region]);

  const keepAlive = useCallback(
    async (force = false) => {
      if (!server || (!force && Date.now() - touched.current < 30000)) return;
      touched.current = Date.now();
      try {
        const info = await touchJob(song.jobId!);
        if (info.expires_in !== null) setDeadline(Date.now() + info.expires_in * 1000);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) setGone(true);
      }
    },
    [server, song.jobId],
  );

  useEffect(() => {
    if (!server) return;
    const check = async () => {
      try {
        const info = await getJob(song.jobId!);
        if (info.expires_in !== null) setDeadline(Date.now() + info.expires_in * 1000);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) setGone(true);
      }
    };
    const poll = setInterval(check, 20000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [server, song.jobId]);

  useEffect(() => {
    if (!playing) return;
    keepAlive();
    const timer = setInterval(() => keepAlive(), 31000);
    return () => clearInterval(timer);
  }, [playing, keepAlive]);

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const instance = player.current;
      const element = root.current;
      if (instance && element) {
        let position = instance.position();
        if (instance.playing && !looping && position >= duration - 0.005) {
          instance.pause();
          position = duration;
          setPlaying(false);
        }
        element.style.setProperty("--at", `${(position / duration) * 100}%`);
        if (time.current) time.current.textContent = clock(position, true);
        ruler.current?.setAttribute("aria-valuenow", String(Math.round(position)));
        ruler.current?.setAttribute("aria-valuetext", `${clock(position)} of ${clock(duration)}`);
        for (const meter of element.querySelectorAll<HTMLElement>("[data-meter]")) {
          const name = meter.dataset.meter as StemName;
          meter.style.setProperty("--level", String(Math.sqrt(instance.meter(name) * (fadersRef.current[name]?.volume ?? 1))));
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [duration, looping]);

  const toggle = useCallback(async () => {
    const instance = player.current;
    if (!instance) return;
    if (instance.playing) {
      instance.pause();
      setPlaying(false);
    } else {
      await instance.play();
      setPlaying(true);
    }
  }, []);

  const seek = useCallback(
    (to: number) => {
      player.current?.seek(to);
      if (region && (to < region.start || to >= region.end)) setLooping(false);
    },
    [region],
  );

  const toggleLoop = useCallback(() => {
    if (!region) {
      const at = Math.min(player.current?.position() ?? 0, Math.max(0, duration - 2));
      setRegion({ start: at, end: Math.min(duration, at + 8) });
      setLooping(true);
    } else {
      setLooping((value) => !value);
    }
  }, [region, duration]);

  const change = useCallback(
    (name: StemName, patch: Partial<{ volume: number; muted: boolean; solo: boolean }>) => {
      setFaders((current) => ({ ...current, [name]: { ...current[name]!, ...patch } }));
      keepAlive();
    },
    [keepAlive],
  );

  const preset = (keep: (name: StemName) => boolean) => {
    setFaders((current) =>
      Object.fromEntries(names.map((name) => [name, { ...current[name]!, muted: !keep(name), solo: false }])),
    );
    keepAlive();
  };

  const run = async (label: string, filename: string, produce: () => Promise<Blob>) => {
    setBusy(label);
    try {
      await saveFile(await produce(), safeName(filename));
      notify(`Saved ${label}`);
      keepAlive();
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        setGone(true);
        notify("The server files were already deleted. Press download again to save from this page.");
      } else if ((error as { code?: string }).code === "declined") {
        notify("Not saved");
      } else {
        notify(error instanceof Error && error.message ? error.message : "The file could not be saved. Try again.");
      }
      return false;
    } finally {
      setBusy(null);
    }
  };

  const wavOf = (channels: Float32Array[]) => new Blob([encodeWav(channels, context.sampleRate)], { type: "audio/wav" });

  const saveStem = (name: StemName) => {
    const kind: Format = server ? format : "wav";
    const stem = song.stems.find((item) => item.name === name)!;
    run(`${STEMS[name].label.toLowerCase()} stem`, `${song.title} - ${name}.${kind}`, async () =>
      server ? fetchStem(song.jobId!, name, kind) : wavOf(channelsOf(stem.buffer)),
    );
  };

  const saveAll = () => {
    const kind: Format = server ? format : "wav";
    run("all stems", `${song.title} - stems.zip`, async () =>
      server
        ? fetchArchive(song.jobId!, kind)
        : zipStore(
            song.stems.map(({ name, buffer }) => ({
              name: safeName(`${song.title} - ${name}.wav`),
              data: encodeWav(channelsOf(buffer), context.sampleRate),
            })),
          ),
    );
  };

  const saveMix = async (chosen: StemName[], useLevels: boolean, wanted: Format) => {
    const ordered = names.filter((name) => chosen.includes(name));
    const gains = Object.fromEntries(ordered.map((name) => [name, useLevels ? faders[name]!.volume : 1]));
    const kind: Format = server ? wanted : "wav";
    return run("your mix", `${song.title} - mix ${ordered.join(" ")}.${kind}`, async () =>
      kind === "mp3"
        ? fetchMix(song.jobId!, ordered, gains, kind)
        : wavOf(mixParts(song.stems.filter((stem) => ordered.includes(stem.name)).map((stem) => ({ buffer: stem.buffer, gain: gains[stem.name] })))),
    );
  };

  const timeAt = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * duration;
  };

  const scrub = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { from: timeAt(event), x: event.clientX, moved: false, last: performance.now() };
      if (event.pointerType !== "touch") seek(timeAt(event));
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (!drag.current || performance.now() - drag.current.last < 70) return;
      drag.current.last = performance.now();
      seek(timeAt(event));
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      if (drag.current) seek(timeAt(event));
      drag.current = null;
    },
    onPointerCancel: () => (drag.current = null),
  };

  const mark = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { from: timeAt(event), x: event.clientX, moved: false, last: 0 };
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const state = drag.current;
      if (!state || (!state.moved && Math.abs(event.clientX - state.x) < 6)) return;
      state.moved = true;
      const to = timeAt(event);
      const start = Math.min(state.from, to);
      setLooping(false);
      setRegion({ start, end: Math.max(state.from, to, start + 0.25) });
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const state = drag.current;
      drag.current = null;
      if (!state) return;
      if (state.moved) setLooping(true);
      else seek(timeAt(event));
    },
    onPointerCancel: () => (drag.current = null),
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (mixing || blocked || event.metaKey || event.ctrlKey || event.altKey) return;
      const inField = target.tagName === "INPUT";
      const digit = /^Digit([1-6])$/.exec(event.code);
      if (event.code === "Space" && !["BUTTON", "INPUT", "SUMMARY"].includes(target.tagName)) toggle();
      else if (event.key === "ArrowLeft" && !inField) seek((player.current?.position() ?? 0) - 5);
      else if (event.key === "ArrowRight" && !inField) seek((player.current?.position() ?? 0) + 5);
      else if (event.key === "Home" && !inField) seek(0);
      else if (event.key.toLowerCase() === "l") toggleLoop();
      else if (event.key.toLowerCase() === "d") setMixing(true);
      else if (digit && visibleNames[Number(digit[1]) - 1]) {
        const name = visibleNames[Number(digit[1]) - 1];
        change(name, event.shiftKey ? { solo: !faders[name]!.solo } : { muted: !faders[name]!.muted });
      } else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mixing, blocked, toggle, seek, toggleLoop, change, faders, visibleNames]);

  const left = deadline === null ? null : Math.max(0, Math.round((deadline - now) / 1000));
  const marks = region
    ? ({ "--from": `${(region.start / duration) * 100}%`, "--span": `${((region.end - region.start) / duration) * 100}%` } as CSSProperties)
    : {};
  const step = duration > 150 ? 30 : duration > 60 ? 15 : 5;
  const ticks = Array.from({ length: Math.floor(duration / step) + 1 }, (_, index) => index * step).filter((at) => at < duration * 0.93);

  const overlays = (
    <>
      {region && <span className={looping ? "loop on" : "loop"} />}
      <span className="veil" />
      <span className="head" />
    </>
  );

  return (
    <main className="studio" ref={root} style={marks}>
      <div className="songbar">
        <div>
          <h1>{song.title}</h1>
          <p className="soft">
            {clock(duration)} long,{" "}
            {song.jobId && quietNames.length > 0
              ? `detected ${detectedSet.size} of ${names.length} stems (${Array.from(detectedSet).map((n) => STEMS[n].label).join(", ")})`
              : `${names.length} stems`}
            {song.model && song.model !== "demo" ? ` · ${song.model}` : ""}
          </p>
        </div>
        <div className="session">
          {song.jobId === null && <p className="soft">A demo song made in your browser</p>}
          {server && left !== null && (
            <>
              <p className={left < 120 ? "expiry urgent" : "expiry"}>Server files delete in {clock(left)}</p>
              <button className="link" onClick={() => keepAlive(true)}>
                Keep longer
              </button>
              <button
                className="link"
                onBlur={() => setConfirming(false)}
                onClick={async () => {
                  if (!confirming) return setConfirming(true);
                  await deleteJob(song.jobId!).catch(() => undefined);
                  setGone(true);
                }}
              >
                {confirming ? "Click again to delete" : "Delete now"}
              </button>
            </>
          )}
          {gone && <p className="soft">Server files deleted. You can still play and save here.</p>}
          <button className="button" onClick={onLeave}>
            New song
          </button>
        </div>
      </div>

      <div className="toolbar">
        <div className="presets" role="group" aria-label="Listening presets">
          {PRESETS.filter((item) => (!twoStem || item.two) && (!item.requires || names.includes(item.requires))).map((item) => (
            <button key={item.id} aria-pressed={names.filter(item.keep).join() === audibleKey} onClick={() => preset(item.keep)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="exports">
          {server && (
            <div className="segment" role="group" aria-label="Stem download format">
              {(["wav", "mp3"] as const).map((option) => (
                <button key={option} aria-pressed={format === option} onClick={() => setFormat(option)}>
                  {option.toUpperCase()}
                </button>
              ))}
            </div>
          )}
          <button className="button" onClick={saveAll} disabled={busy !== null}>
            {busy === "all stems" ? "Packing…" : "Download all stems"}
          </button>
        </div>
      </div>

      <section className="timeline" aria-label="Stem mixer">
        <div className="row ruler">
          <div className="controls soft">Drag to loop</div>
          <div
            ref={ruler}
            className="lane"
            role="slider"
            tabIndex={0}
            aria-label="Playback position"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            {...mark}
          >
            {ticks.map((at) => (
              <span key={at} className="tick" style={{ left: `${(at / duration) * 100}%` }}>
                {clock(at)}
              </span>
            ))}
            {region && <span className={looping ? "loop on" : "loop"} />}
            <span className="head" />
          </div>
        </div>

        <div className="row master">
          <div className="controls">
            <div className="who">
              <h2>Your mix</h2>
              <p className="soft">What you are hearing</p>
            </div>
            <button className="button primary" onClick={() => setMixing(true)}>
              Download mix
            </button>
          </div>
          <div className="lane" {...scrub}>
            <Wave layers={layers} scale={scale * 1.25} theme={theme} />
            {!audible.length && <p className="empty">Every stem is muted</p>}
            {overlays}
          </div>
        </div>

        {visibleNames.map((name, index) => {
          const shapeIndex = names.indexOf(name);
          const fader = faders[name]!;
          const heard = audible.includes(name);
          const label = STEMS[name].label;
          const stat = song.stemStats[name];
          const isQuiet = !detectedSet.has(name);
          const energyNote = stat
            ? isQuiet
              ? `Quiet · ${stat.energy_pct < 1 ? "<1" : Math.round(stat.energy_pct)}%`
              : `${stat.energy_pct < 1 ? "<1" : Math.round(stat.energy_pct)}% energy`
            : null;
          return (
            <div key={name} className={`row stem${heard ? "" : " silent"}${isQuiet ? " quiet" : ""}`} style={ink(name)}>
              <div className="controls">
                <div className="who">
                  <h2>{label}</h2>
                  {isQuiet && <span className="quiet-tag">Quiet / bleed</span>}
                  <p className="soft">
                    {STEMS[name].hint}
                    {energyNote ? ` · ${energyNote}` : ""}
                  </p>
                </div>
                <div className="keys-row">
                  <button className="key mute" aria-pressed={fader.muted} aria-label={`Mute ${label}`} title={`Mute (${index + 1})`} onClick={() => change(name, { muted: !fader.muted })}>
                    M
                  </button>
                  <button className="key solo" aria-pressed={fader.solo} aria-label={`Isolate ${label}`} title={`Solo / Isolate (Shift + ${index + 1})`} onClick={() => change(name, { solo: !fader.solo })}>
                    S
                  </button>
                  <div className="fader">
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.01}
                      value={fader.volume}
                      aria-label={`${label} volume`}
                      aria-valuetext={`${Math.round(fader.volume * 100)} percent`}
                      title={`${Math.round(fader.volume * 100)}%. Double-click to reset`}
                      style={{ "--fill": `${(fader.volume / 1.5) * 100}%` } as CSSProperties}
                      onChange={(event) => change(name, { volume: Number(event.target.value) })}
                      onDoubleClick={() => change(name, { volume: 1 })}
                    />
                    <span className="meter" data-meter={name} />
                  </div>
                  <button className="icon" aria-label={`Download ${label} stem`} title={`Download ${label.toLowerCase()} stem`} disabled={busy !== null} onClick={() => saveStem(name)}>
                    <Icon name="save" />
                  </button>
                </div>
              </div>
              <div className="lane" {...scrub}>
                <Wave layers={laneLayers[shapeIndex]} scale={scale} theme={theme} />
                {overlays}
              </div>
            </div>
          );
        })}
        {quietNames.length > 0 && (
          <div className="quiet-bar">
            <span>
              {showQuiet
                ? `Showing ${quietNames.length} quiet stem${quietNames.length === 1 ? "" : "s"} (${quietNames.map((n) => STEMS[n].label).join(", ")}) — mostly silence or bleed.`
                : `${quietNames.length} quiet stem${quietNames.length === 1 ? "" : "s"} hidden (${quietNames.map((n) => STEMS[n].label).join(", ")}).`}
            </span>
            <button className="link" onClick={() => setShowQuiet((value) => !value)}>
              {showQuiet ? "Hide quiet stems" : "Show all stems"}
            </button>
          </div>
        )}
      </section>

      <p className="note soft">Stems are estimates made by a model, so expect a little bleed between them.</p>

      <div className="transport">
        <button className="play" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <button className="icon" onClick={() => seek(region && looping ? region.start : 0)} aria-label="Back to start">
          <Icon name="restart" />
        </button>
        <p className="clock">
          <span ref={time}>0:00.0</span>
          <span className="soft">of {clock(duration)}</span>
        </p>
        <button className="toggle" aria-pressed={looping} onClick={toggleLoop}>
          <Icon name="loop" />
          <span>{region ? `Loop ${clock(region.start)} to ${clock(region.end)}` : "Loop"}</span>
        </button>
        {region && (
          <button
            className="link"
            onClick={() => {
              setLooping(false);
              setRegion(null);
            }}
          >
            Clear
          </button>
        )}
        <label className="volume">
          <span>Volume</span>
          <input type="range" min={0} max={1} step={0.01} value={master} style={{ "--fill": `${master * 100}%` } as CSSProperties} onChange={(event) => setMaster(Number(event.target.value))} />
        </label>
      </div>

      {mixing && (
        <MixDialog
          layers={mixLayers}
          scale={scale}
          theme={theme}
          faders={faders}
          audible={audible}
          mp3={server}
          format={format}
          busy={busy !== null}
          onClose={() => setMixing(false)}
          onSave={saveMix}
        />
      )}
    </main>
  );
}

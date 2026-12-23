"use client";
import { ClipboardPaste, FolderOpen } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Fracture } from "@/components/map/fracture";
import { Legend } from "@/components/map/legend";
import { LensFace } from "@/components/map/lens";
import { MapSheet, placed } from "@/components/map/map-sheet";
import { useSize } from "@/components/map/use-glide";
import { Mended } from "@/components/viewer/faults";
import { PasteDialog } from "@/components/ui/paste-dialog";
import { sayLetters, sayRead } from "@/components/ui/say-read";
import { t } from "@/i18n";
import { isWriting, toast, useCommands, useIntake } from "@/kit";
import { JsonDocument } from "@/lib/document";
import { attempt, messageOf } from "@/lib/attempt";
import { ACCEPT, hintOf } from "@/lib/files";
import { handOver } from "@/lib/handover";
import { asJson, fromFile, fromText, type Incoming } from "@/lib/incoming";
import type { Fix } from "@/lib/json/mend";
import { toPointer, type PathSegment } from "@/lib/json/paths";
import { brokenFerry, ferry, LARGE, WRECK } from "@/lib/samples";
import { useClose } from "@/lib/use-close";
import { countLabel, factsLabel, placeLabel, say, shareLabel, sizeLabel, timeLabel } from "@/lib/words";
import { useLocale } from "@/use-locale";
import { firstScenes, fitWords, paintScene, type Scene } from "./scene";
import { cornerOn, first, REST, sheetNames } from "./sheets";
import { useLens } from "./use-lens";
import { useSheet } from "./use-sheet";

type Subject = "ferry" | "broken" | "large" | "own";

const FERRY = { name: "ferry.json", hint: "json" } as const;

/** Where the lens rests on each of the three sheets, for the first picture. The style sheet picks one. */
const restingPlaces = Object.fromEntries(
  sheetNames.flatMap((name) => {
    const { rest } = first.sheets[name];
    return [[`--${name}-x`, rest.x.toFixed(5)], [`--${name}-y`, rest.y.toFixed(5)]];
  }),
) as CSSProperties;

function Documents({ subject, onChoose }: { subject: Subject; onChoose: (subject: "ferry" | "broken" | "large") => void }) {
  const choices = [
    ["ferry", "Ferry company"],
    ["broken", "Broken copy"],
    ["large", "25 MB log"],
  ] as const;
  return (
    <div className="choice" role="group" aria-label="Document on the map">
      {choices.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={subject === id} onClick={() => onChoose(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Hero() {
  useLocale();
  const router = useRouter();
  const [doc] = useState(() => new JsonDocument().begin(ferry(), FERRY, REST));
  useClose(doc);
  const { version } = useSyncExternalStore(doc.subscribe, doc.snapshot, doc.snapshot);
  const sheet = useSheet();
  const area = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLDivElement>(null);
  const size = useSize(area);

  const [subject, setSubject] = useState<Subject>("ferry");
  const [painted, setPainted] = useState<Scene | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [fixes, setFixes] = useState<Fix[] | null>(null);
  const [pasting, setPasting] = useState(false);

  const firstScene = useMemo(() => (size ? fitWords(firstScenes[sheet], size.width, size.height) : firstScenes[sheet]), [sheet, size]);
  const scene = subject === "ferry" || !painted ? firstScene : painted;

  // Every document but the first is laid out for the size the map really has.
  useEffect(() => {
    if (subject === "ferry" || !size) return;
    let wanted = true;
    void paintScene(doc, sheet, size.width, size.height)
      .then((next) => {
        if (wanted && next) setPainted(next);
      })
      .catch((error: unknown) => toast.error(messageOf(error)));
    return () => {
      wanted = false;
    };
  }, [doc, sheet, size, subject, version]);

  // ---- on to the viewer ----

  const as = subject === "ferry" ? "ferry" : subject === "large" ? LARGE : subject === "broken" && !fixes ? WRECK : null;
  const addressFor = (path: PathSegment[]) => (as ? `/viewer/?sample=${as}${path.length ? `&at=${encodeURIComponent(toPointer(path))}` : ""}` : "/viewer/?from=map");
  const pack = (path: PathSegment[]) => {
    if (!as) handOver({ text: doc.text, name: doc.meta.name, hint: doc.meta.hint, path });
  };
  const open = (path: PathSegment[]) => {
    pack(path);
    router.push(addressFor(path));
  };

  const { seen, block, held, spoken, onMap, onLens } = useLens({ doc, scene, area, lens, onOpen: open });
  const path = seen.kind === "value" ? seen.peek.path : [];

  // ---- documents ----

  const show = (text: string, name: string, as: Subject) => {
    if (!text.trim()) {
      toast.info("There is nothing to draw: the text is empty.");
      return;
    }
    setFixes(null);
    doc.load(text, { name, hint: hintOf(name), label: name });
    setSubject(as);
  };

  const choose = async (next: "ferry" | "broken" | "large") => {
    // On a phone the choice is below the map, which may have left the screen.
    area.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    if (next === "ferry") {
      setPainted(null);
      show(ferry(), FERRY.name, next);
    } else if (next === "broken") show(brokenFerry(), FERRY.name, next);
    else {
      setFixes(null);
      setBusy(t("Writing and reading 25 MB on this device"));
      try {
        await doc.loadLarge(25, "event-log.json", "event-log.json");
        setSubject("large");
      } catch (error) {
        toast.error(messageOf(error));
      } finally {
        setBusy(null);
      }
    }
  };

  const bring = async (what: Incoming) => {
    const read = await asJson(what);
    show(read.text, read.name, "own");
    if (read.notes.length) sayRead(what, read);
  };
  const take = async (file: File) => {
    setBusy(t("Reading {name}", { name: file.name }));
    try {
      const what = await fromFile(file);
      sayLetters(what);
      await bring(what);
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const { pick, field } = useIntake({ accept: ACCEPT, dropText: t("Drop the file to see its map"), onFiles: ([file]) => void take(file) });

  const paste = (text: string) => void attempt(() => bring(fromText(text)));
  const onText = useEffectEvent((event: ClipboardEvent | DragEvent, data: DataTransfer | null) => {
    if (event.defaultPrevented || isWriting(event.target) || data?.files.length) return;
    const text = data?.getData("text/plain") ?? "";
    if (!text.trim()) return;
    event.preventDefault();
    paste(text);
  });
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => onText(event, event.clipboardData);
    const onDrop = (event: DragEvent) => onText(event, event.dataTransfer);
    const over = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("text/plain") && !isWriting(event.target)) event.preventDefault();
    };
    window.addEventListener("paste", onPaste);
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragover", over);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragover", over);
    };
  }, []);

  const mend = () => attempt(async () => setFixes(await doc.mend(t("Mend"))));
  const undo = () => {
    doc.undo();
    setFixes(null);
  };

  useCommands([
    { id: "open-map", title: t("Open this in the viewer"), run: () => open(path) },
    { id: "open-file", title: t("Choose a file"), keys: "mod+o", run: pick },
    { id: "paste-json", title: t("Paste JSON, YAML or CSV"), run: () => setPasting(true) },
    { id: "undo", title: t("Undo"), keys: "mod+z", when: fixes !== null, run: undo },
  ]);

  const { layout, crack, fault } = scene;
  const stretch = size ? (size.width * size.height) / (layout.width * layout.height) : 1;
  const marked = block >= 0 ? layout.blocks[block] : null;
  // The note keeps out of the way of the lens, which rests on the crack.
  const noteAtStart = crack !== null && !crack.across && crack.at > layout.width * 0.6;

  return (
    <section className="hero" aria-labelledby="hero-title" style={restingPlaces}>
      <div className="hero-words">
        <h1 id="hero-title">JSON, drawn to scale</h1>
        <p>Every value is a block, and its area is its bytes. Move the lens to read one, or drop your own file on the map.</p>
        <div className="hero-buttons">
          <Link className="btn main" href={addressFor(path)} onClick={() => pack(path)} prefetch={false}>
            Open this in the viewer
          </Link>
          <button type="button" className="btn" onClick={pick}>
            <FolderOpen size={18} aria-hidden="true" />
            Choose a file
          </button>
          <button type="button" className="btn" onClick={() => setPasting(true)}>
            <ClipboardPaste size={18} aria-hidden="true" />
            Paste
          </button>
        </div>
      </div>

      <div ref={area} className={`hero-map${held ? " held" : ""}`} {...onMap}>
        <div className="flip">
          {size ? (
            <MapSheet layout={layout}>{crack ? <Fracture crack={crack} width={layout.width} height={layout.height} corner={cornerOn(scene.sheet, layout.width, layout.height)} rest={scene.unread} /> : null}</MapSheet>
          ) : (
            sheetNames.map((name) => <MapSheet key={name} className={`on-${name}`} layout={firstScenes[name].layout} />)
          )}
          {marked && size ? <div className="spot" aria-hidden="true" style={placed(marked, layout.width, layout.height)} /> : null}
          <div ref={lens} className={`lens${seen.kind === "fault" ? " on-fault" : ""}`} role="application" tabIndex={0} aria-label="Lens" aria-describedby="lens-help" {...onLens}>
            <LensFace seen={seen} />
          </div>
        </div>
        {busy ? (
          <p className="hero-busy" role="status">
            {busy}
          </p>
        ) : null}
      </div>
      <p className="sr" id="lens-help">
        The arrow keys move the lens from block to block. Enter opens the value in the viewer, Escape puts the lens back.
      </p>
      <p className="sr" aria-live="polite" data-user-content="">
        {spoken}
      </p>

      {fault ? (
        <div className={noteAtStart ? "hero-note at-start" : "hero-note"} role="status">
          <h2>{placeLabel(fault.line, fault.column)}</h2>
          <p>{say(fault.said)}</p>
          <p>{t("Reading stopped here. {share} of the text is on the map.", { share: shareLabel(scene.read) })}</p>
          <button type="button" className="btn main" onClick={() => void mend()}>
            Mend it
          </button>
        </div>
      ) : fixes ? (
        <Mended className="hero-note" fixes={fixes} onUndo={undo} onClose={() => setFixes(null)} />
      ) : null}

      <div className="hero-bar">
        <Documents subject={subject} onChoose={(next) => void choose(next)} />
        <p className="hero-facts" data-user-content="">
          {factsLabel([sizeLabel(scene.bytes), countLabel(scene.values, "{count} value", "{count} values"), ...(subject === "large" && scene.time ? [t("read in {time}", { time: timeLabel(scene.time) })] : [])])}
        </p>
        <Legend mix={scene.mix} scale={layout.scale * stretch} />
      </div>

      {field}
      {pasting ? <PasteDialog title={t("Paste JSON, YAML or CSV")} action="Draw the map" onText={paste} onClose={() => setPasting(false)} /> : null}
    </section>
  );
}

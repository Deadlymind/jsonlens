"use client";
import { ScanSearch, ZoomOut } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Fracture } from "@/components/map/fracture";
import { Legend } from "@/components/map/legend";
import { LensFace, factsOfSeen, nameOfSeen, type Seen } from "@/components/map/lens";
import { MapPainter, lookOf } from "@/components/map/map-canvas";
import { MapSheet, placed } from "@/components/map/map-sheet";
import { beside, cutSheet, park, peekOf, type Point } from "@/components/map/sheet";
import { useGlide, useSize } from "@/components/map/use-glide";
import { Menu, type MenuHandle } from "@/components/ui/menu";
import { t } from "@/i18n";
import { useCommands } from "@/kit";
import { ARRAY } from "@/lib/json/scan";
import type { Chart, Peek, Zoom } from "@/lib/json/session";
import { GROUP, blockAt, blockToward, type Block, type Place, type Rect } from "@/lib/json/treemap";
import { setPreferences } from "@/lib/preferences";
import { useDocument, usePreferences } from "@/lib/use-document";
import { addValue, changeValue, copyValue, moveValue, removeValue } from "./actions";
import { stampOf, useAnswer, useDesk } from "./desk";
import { Pane, type PaneName } from "./pane";
import { ValueItems } from "./value-menu";

/** The first map is drawn before anybody knows how much room there is, and stretched to fit. */
const FIRST = { width: 640, height: 720 };

const keyOf = (zoom: Zoom | null) => (zoom ? JSON.stringify([zoom.path, zoom.run]) : "");
const samePlace = (a: Place, b: Place) => a.node === b.node && a.from === b.from && a.to === b.to;

/** The block of one map that shows what fills the other one. */
function blockFor(chart: Chart, inner: Chart): Rect | null {
  const { place, trail } = inner;
  const run = chart.blocks.find((block) => block.kind === GROUP && block.node === place.node && block.from === place.from && block.to === place.to);
  if (run) return run;
  for (const crumb of trail.toReversed()) {
    const block = chart.blocks.find((one) => one.node === crumb.node && one.kind !== GROUP);
    if (block) return block;
  }
  return null;
}

function flightBetween(before: Chart | null, now: Chart): { way: "in" | "out"; block: Rect } | null {
  if (!before || before.version !== now.version || before.width !== now.width || before.height !== now.height || samePlace(before.place, now.place)) return null;
  const into = blockFor(before, now);
  if (into) return { way: "in", block: into };
  const outOf = blockFor(now, before);
  return outOf ? { way: "out", block: outOf } : null;
}

/** One step back: from a run of items to the whole list, from a branch to the one around it. */
export function outward(zoom: Zoom | null): Zoom | null {
  if (!zoom) return null;
  if (zoom.run) return zoom.path.length ? { path: zoom.path, run: null } : null;
  return zoom.path.length > 1 ? { path: zoom.path.slice(0, -1), run: null } : null;
}

const holds = (block: Block) => (block.kind <= ARRAY || block.kind === GROUP) && block.count > 0;

interface Gaze {
  chart: Chart;
  block: number;
  peek: Peek;
}

/** The document drawn to scale. The lens rests on the selected value and reads whatever the pointer is on. */
export function MapPane({ title = "Map", marks, only, onOnly, tools }: { title?: string; marks?: number[] | null; only: PaneName | null; onOnly?: (name: PaneName | null) => void; tools?: ReactNode }) {
  const desk = useDesk();
  const { doc, zoom, setZoom } = desk;
  const state = useDocument(doc);
  const { selection, summary, chosen } = state;
  const { lens: lensWanted } = usePreferences();
  const stamp = stampOf(state);
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lens = useRef<HTMLDivElement>(null);
  const menu = useRef<MenuHandle>(null);
  const painter = useRef<MapPainter | null>(null);
  const painted = useRef<Chart | null>(null);
  const size = useSize(area);
  const glide = useGlide(lens);
  const [gaze, setGaze] = useState<Gaze | null>(null);

  // ---- what is on the map ----

  const shown = size && size.width > 40 && size.height > 40 ? size : null;
  const { width, height } = shown ?? FIRST;
  const node = selection?.node ?? 0;
  const read = summary && summary.faultCount && !summary.lines ? summary.read / Math.max(1, summary.length) : 1;
  const cut = useMemo(() => cutSheet(width, height, read), [width, height, read]);
  const input = useMemo((): [{ zoom: Zoom | null; node: number; marks?: number[]; width: number; height: number; options: { areas: Rect[]; smallest: number } }] => {
    // At most some 1,400 blocks: more would be dust, and take longer than a blink.
    const smallest = Math.max(150, (width * height) / 1400);
    return [{ zoom, node, marks: marks ?? undefined, width, height, options: { areas: cut.areas, smallest } }];
  }, [zoom, node, marks, width, height, cut]);
  const chart = useAnswer(doc.engine, stamp, "chart", summary ? input : null);

  const restInput = useMemo((): [{ node: number; lines: number; width: number; clip: number }] => [{ node, ...peekOf(selection?.kind ?? ARRAY) }], [node, selection?.kind]);
  const rest = useAnswer(doc.engine, stamp, "peek", selection ? restInput : null);
  const fault = read < 1 ? (summary?.faults[0]?.offset ?? null) : null;
  const faultInput = useMemo((): [{ offset: number; before: number; after: number; clip: number }] | null => (fault === null ? null : [{ offset: fault, before: 2, after: 2, clip: 40 }]), [fault]);
  const around = useAnswer(doc.engine, stamp, "around", faultInput);

  // The map zooms out by itself when the selection leaves it. Everybody else has to know.
  const told = useEffectEvent((next: Chart) => {
    if (keyOf(next.zoom) !== keyOf(zoom)) setZoom(next.zoom);
  });
  useEffect(() => {
    if (chart) told(chart);
  }, [chart]);

  // ---- painting ----

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const own = new MapPainter(element);
    painter.current = own;
    const again = () => own.repaint(lookOf(element));
    // The colours change with the theme, and the letters arrive a moment after the page.
    const theme = new MutationObserver(again);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    void document.fonts.ready.then(again);
    return () => {
      theme.disconnect();
      own.close();
      painter.current = null;
      painted.current = null;
    };
  }, []);

  const hits = chart?.hits ?? null;
  useEffect(() => {
    const element = canvas.current;
    if (!element || !chart || !shown) return;
    painter.current?.show({ layout: chart, hits }, lookOf(element), flightBetween(painted.current, chart));
    painted.current = chart;
  }, [chart, hits, shown]);

  // ---- the lens ----

  const current = gaze && chart && gaze.chart.version === chart.version && samePlace(gaze.chart.place, chart.place) && gaze.chart.width === chart.width ? gaze : null;
  const chosenBlock = chart && chart.chosen >= 0 ? chart.blocks[chart.chosen] : null;
  // Under the pointer, or at rest: the chosen value, or else the place where reading stopped.
  const peek = current ? current.peek : chosenBlock ? rest : null;
  const seen: Seen | null = peek ? { kind: "value", peek } : around && !chosenBlock ? { kind: "fault", around } : null;
  const lensOn = lensWanted && seen !== null;
  /** At rest the lens repeats what text and tree already show. It then only stays when the map is on its own. */
  const echo = !current && chosen.by !== "load" && chosen.by !== "map" && chosen.by !== "tool";

  const moveTo = (at: Point, atOnce = false) => {
    const glass = lens.current;
    if (!glass || !chart) return;
    const place = park(at, glass.offsetWidth / 2, chart.width, chart.height);
    glide({ x: place.x / chart.width, y: place.y / chart.height }, atOnce);
  };
  const crack = read < 1 ? cut.crack : null;
  const home = useEffectEvent(() => {
    if (!chart) return;
    if (chosenBlock) moveTo(beside(chosenBlock, (lens.current?.offsetWidth ?? 0) / 2, chart.width, chart.height));
    else if (crack) moveTo({ x: chart.width / 2, y: crack.at });
  });
  const hovering = current !== null;
  useEffect(() => {
    if (!hovering) home();
  }, [chosenBlock, crack, hovering]);

  const asked = useRef(0);
  const look = (at: Point, lifted: boolean) => {
    if (!chart) return;
    const radius = (lens.current?.offsetWidth ?? 0) / 2;
    moveTo(lifted ? { x: at.x, y: at.y - radius - 28 } : at);
    const k = blockAt(chart.blocks, at.x, at.y);
    if (k < 0 || k === current?.block) return;
    const { node: wanted, from, to, kind } = chart.blocks[k];
    const mine = ++asked.current;
    const show = (next: Peek) => {
      if (mine === asked.current) setGaze({ chart, block: k, peek: next });
    };
    const question = { node: wanted, from, to, ...peekOf(kind) };
    if (doc.engine.near) show(doc.engine.now("peek", question));
    else doc.engine.ask("peek", question).then(show, () => undefined);
  };
  const leave = () => {
    asked.current++;
    setGaze(null);
  };

  // ---- choosing and zooming ----

  const choose = async (k: number, into: boolean) => {
    const block = chart?.blocks[k];
    if (!chart || !block) return;
    const run = block.kind === GROUP;
    const detail = await doc.select(run ? { offset: block.start } : { node: block.node, start: block.start, version: chart.version }, "map");
    if (detail && into && holds(block)) {
      setZoom(run ? { path: detail.path.slice(0, -1), run: [block.from, block.to] } : { path: detail.path, run: null });
      setGaze(null);
    }
  };
  const back = () => {
    if (chart?.zoom) setZoom(outward(chart.zoom));
    else void doc.goTo(0, "map");
    setGaze(null);
  };

  const wheel = useEffectEvent((event: WheelEvent) => {
    if (!chart || !area.current) return;
    event.preventDefault();
    const box = area.current.getBoundingClientRect();
    let k = event.deltaY < 0 ? blockAt(chart.blocks, ((event.clientX - box.left) / box.width) * chart.width, ((event.clientY - box.top) / box.height) * chart.height) : -1;
    if (event.deltaY > 0) {
      if (chart.zoom) back();
      return;
    }
    // One level at a time, like turning the pages of an atlas.
    while (k >= 0 && chart.blocks[k].up >= 0) k = chart.blocks[k].up;
    if (k >= 0 && holds(chart.blocks[k])) void choose(k, true);
  });
  useEffect(() => {
    const element = area.current;
    if (!element) return;
    let sum = 0;
    let last = 0;
    const turn = (event: WheelEvent) => {
      // A touchpad sends a stream of small steps: collect them, and take a breath between two levels.
      event.preventDefault();
      if (event.timeStamp - last < 320) return;
      sum = Math.sign(sum) === Math.sign(event.deltaY) ? sum + event.deltaY : event.deltaY;
      if (Math.abs(sum) < 40) return;
      sum = 0;
      last = event.timeStamp;
      wheel(event);
    };
    element.addEventListener("wheel", turn, { passive: false });
    return () => element.removeEventListener("wheel", turn);
  }, []);

  // ---- pointer and keys ----

  const touch = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const placeOf = (event: { clientX: number; clientY: number }): Point | null => {
    const box = area.current?.getBoundingClientRect();
    return box && chart ? { x: ((event.clientX - box.left) / box.width) * chart.width, y: ((event.clientY - box.top) / box.height) * chart.height } : null;
  };
  const pointer = {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "touch") return;
      touch.current = { x: event.clientX, y: event.clientY, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent) => {
      const at = placeOf(event);
      if (!at) return;
      if (event.pointerType !== "touch") {
        look(at, false);
        return;
      }
      const start = touch.current;
      if (!start) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 9) start.moved = true;
      if (start.moved) look(at, true);
    },
    onPointerUp: (event: PointerEvent) => {
      const start = touch.current;
      touch.current = null;
      const at = placeOf(event);
      if (!start || !at || !chart) return;
      void choose(blockAt(chart.blocks, at.x, at.y), !start.moved);
      leave();
    },
    onPointerCancel: () => {
      touch.current = null;
      leave();
    },
    onPointerLeave: (event: PointerEvent) => {
      if (event.pointerType !== "touch") leave();
    },
    onClick: (event: MouseEvent) => {
      // Fingers were dealt with when they left the glass.
      if (event.nativeEvent instanceof globalThis.PointerEvent && event.nativeEvent.pointerType === "touch") return;
      const at = placeOf(event);
      if (at && chart) void choose(blockAt(chart.blocks, at.x, at.y), true);
    },
    onContextMenu: (event: MouseEvent) => {
      event.preventDefault();
      const at = placeOf(event);
      if (!at || !chart || touch.current) return;
      const { clientX, clientY } = event;
      void choose(blockAt(chart.blocks, at.x, at.y), false).then(() => menu.current?.openAt(clientX, clientY));
    },
  };

  const group = t("Map");
  useCommands([
    { id: "map-blocks", title: t("Next block in this direction"), group, keys: ["up", "down", "left", "right"] },
    { id: "map-in", title: t("Go into the block, or change its value"), group, keys: "enter" },
    { id: "map-out", title: t("Go back out"), group, keys: "escape" },
  ]);
  const keys = (event: KeyboardEvent) => {
    if (!chart || event.target !== event.currentTarget) return;
    const mod = event.ctrlKey || event.metaKey;
    const way = ({ ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" } as const)[event.key];
    const block = chart.blocks[chart.chosen];
    let done = true;
    if (event.altKey && (way === "up" || way === "down")) void moveValue(doc, way === "up" ? -1 : 1, "map");
    else if (mod && event.key.toLowerCase() === "c") void copyValue(doc);
    else if (mod || event.altKey) done = false;
    else if (way) {
      const next = blockToward(chart.blocks, chart.chosen, way);
      if (next >= 0) void choose(next, false);
    } else if (event.key === "Enter") {
      if (block && holds(block)) void choose(chart.chosen, true);
      else void changeValue(desk);
    } else if (event.key === "Escape") {
      if (!chart.zoom && selection?.node === 0) done = false;
      else back();
    } else if (event.key === "+") addValue(desk);
    else if (event.key === "Delete" || event.key === "Backspace") void removeValue(doc, "map");
    else done = false;
    if (done) event.preventDefault();
  };

  const looked = current ? chart?.blocks[current.block] : null;
  const empty = !state.length;
  return (
    <Pane
      name="map"
      title={title}
      only={only}
      onOnly={onOnly}
      tools={
        <>
          {tools}
          {chart?.zoom ? (
            <button type="button" className="btn small" onClick={() => setZoom(null)}>
              <ZoomOut size={16} aria-hidden="true" />
              Whole document
            </button>
          ) : null}
          <button type="button" className="icon-btn" aria-label="Lens" title="Lens" aria-pressed={lensWanted} onClick={() => setPreferences({ lens: !lensWanted })}>
            <ScanSearch size={18} aria-hidden="true" />
          </button>
        </>
      }
    >
      <div ref={area} className="map-area" role="application" tabIndex={0} aria-label="Map" aria-describedby="map-help" {...pointer} onKeyDown={keys}>
        {!shown && chart ? <MapSheet layout={chart} hits={hits} /> : null}
        <canvas ref={canvas} aria-hidden="true" style={chart ? undefined : { visibility: "hidden" }} />
        {crack && chart ? <Fracture crack={crack} width={chart.width} height={chart.height} rest={doc.text.slice(summary?.read ?? 0, (summary?.read ?? 0) + 6000)} /> : null}
        {chosenBlock && chart ? <div className="spot chosen" aria-hidden="true" style={placed(chosenBlock, chart.width, chart.height)} /> : null}
        {looked && chart ? <div className="spot" aria-hidden="true" style={placed(looked, chart.width, chart.height)} /> : null}
        <div ref={lens} className={`lens${lensOn ? "" : " away"}${echo ? " echo" : ""}${seen?.kind === "fault" ? " on-fault" : ""}`} aria-hidden="true">
          {seen ? <LensFace seen={seen} /> : null}
        </div>
        {empty ? <p className="map-empty">{t("Paste JSON here, type it, or drop a file anywhere on this page.")}</p> : null}
      </div>
      {chart && !empty ? <Legend mix={chart.mix} scale={chart.scale} /> : null}
      <p className="sr" id="map-help">
        The arrow keys move from block to block. Enter opens a block or changes its value, Escape goes one step back.
      </p>
      <p className="sr" aria-live="polite" data-user-content="">
        {chosen.by === "map" && rest ? `${nameOfSeen(rest)}: ${selection?.words?.slice(0, 200) ?? selection?.raw?.slice(0, 200) ?? ""} ${factsOfSeen(rest)}` : ""}
      </p>
      <Menu ref={menu} label="More for this value">
        <ValueItems from="map" />
      </Menu>
    </Pane>
  );
}

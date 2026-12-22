"use client";
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { rtl } from "@/i18n";
import type { JsonDocument } from "@/lib/document";
import type { PathSegment } from "@/lib/json/paths";
import type { Peek } from "@/lib/json/session";
import { ARRAY } from "@/lib/json/scan";
import { blockAt, blockToward } from "@/lib/json/treemap";
import { factsOfSeen, nameOfSeen, type Seen } from "@/components/map/lens";
import { centreOf, park, peekOf, type Point } from "@/components/map/sheet";
import { useGlide } from "@/components/map/use-glide";
import type { Scene } from "./scene";
import { cornerOn } from "./sheets";

interface Gaze {
  scene: Scene;
  block: number;
  seen: Seen;
  /** For screen readers, when the lens was moved with the keyboard. */
  spoken: string;
}

/** The lens over the map: it follows the mouse, a finger or the arrow keys, and opens the block under it. */
export function useLens({ doc, scene, area, lens, onOpen }: { doc: JsonDocument; scene: Scene; area: RefObject<HTMLElement | null>; lens: RefObject<HTMLElement | null>; onOpen: (path: PathSegment[]) => void }) {
  const glide = useGlide(lens);
  const [gaze, setGaze] = useState<Gaze | null>(null);
  const [heldOn, setHeldOn] = useState<Scene | null>(null);
  const asked = useRef(0);
  /** The place the lens looks at, in pixels of the layout. Near the edges the lens itself stays behind. */
  const aim = useRef<Point>(scene.rest.at);
  const grip = useRef<{ x: number; y: number; from: Point } | null>(null);
  const touched = useRef(false);

  const current = gaze?.scene === scene ? gaze : null;
  const block = current ? current.block : scene.rest.block;
  const seen = current ? current.seen : scene.rest.seen;
  const held = heldOn === scene;

  const moveTo = (at: Point) => {
    aim.current = at;
    const box = area.current;
    const glass = lens.current;
    if (!box || !glass) return;
    const { clientWidth: width, clientHeight: height } = box;
    const place = park({ x: (at.x / scene.layout.width) * width, y: (at.y / scene.layout.height) * height }, glass.offsetWidth / 2, width, height, cornerOn(scene.sheet, width, height));
    glide({ x: place.x / width, y: place.y / height });
  };

  // On a new map the lens goes where there is something to read.
  const settle = useEffectEvent((next: Scene) => {
    asked.current++;
    moveTo(next.rest.at);
  });
  useEffect(() => settle(scene), [scene]);

  const look = (k: number, aloud = false) => {
    const wanted = scene.layout.blocks[k];
    const mine = ++asked.current;
    const show = (peek: Peek) => {
      if (mine !== asked.current) return;
      const words = peek.kind > ARRAY && !peek.to ? `${peek.lines[0].tokens[0].text.slice(0, 200)}, ` : "";
      setGaze({ scene, block: k, seen: { kind: "value", peek }, spoken: aloud ? `${nameOfSeen(peek)}: ${words}${factsOfSeen(peek)}` : "" });
    };
    const input = { node: wanted.node, from: wanted.from, to: wanted.to, ...peekOf(wanted.kind) };
    // Small documents answer at once, so the glass never lags behind.
    if (doc.engine.near) show(doc.engine.now("peek", input));
    else doc.engine.ask("peek", input).then(show, () => undefined);
  };

  const rest = () => {
    asked.current++;
    setGaze(null);
    setHeldOn(null);
    moveTo(scene.rest.at);
  };

  const follow = (at: Point) => {
    moveTo(at);
    const k = blockAt(scene.layout.blocks, at.x, at.y);
    if (k >= 0 && k !== block) look(k);
    else if (k < 0 && scene.crack) setGaze(null);
  };

  /** Where an event happened, in pixels of the layout. Right to left, the whole map is mirrored. */
  const placeOf = (event: { clientX: number; clientY: number }): Point | null => {
    const box = area.current?.getBoundingClientRect();
    if (!box) return null;
    const x = ((event.clientX - box.left) / box.width) * scene.layout.width;
    return { x: rtl() ? scene.layout.width - x : x, y: ((event.clientY - box.top) / box.height) * scene.layout.height };
  };

  const onMap = {
    onPointerDown: (event: PointerEvent) => {
      touched.current = event.pointerType === "touch";
    },
    onPointerMove: (event: PointerEvent) => {
      if (event.pointerType === "touch" || held) return;
      const at = placeOf(event);
      if (at) follow(at);
    },
    onClick: (event: MouseEvent) => {
      const at = placeOf(event);
      if (!at) return;
      if (touched.current) {
        if (!lens.current?.contains(event.target as Node)) follow(at);
        return;
      }
      // Somebody who selects text in the glass wants to keep it.
      if (held && lens.current?.contains(event.target as Node) && !getSelection()?.isCollapsed) return;
      follow(at);
      setHeldOn(held ? null : scene);
    },
  };

  const onLens = {
    onPointerDown: (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      event.currentTarget.setPointerCapture(event.pointerId);
      grip.current = { x: event.clientX, y: event.clientY, from: aim.current };
    },
    onPointerMove: (event: PointerEvent) => {
      const box = area.current;
      if (!grip.current || !box) return;
      const { x, y, from } = grip.current;
      const { width, height } = scene.layout;
      const dx = ((event.clientX - x) / box.clientWidth) * width * (rtl() ? -1 : 1);
      const dy = ((event.clientY - y) / box.clientHeight) * height;
      follow({ x: Math.min(width - 1, Math.max(0, from.x + dx)), y: Math.min(height - 1, Math.max(0, from.y + dy)) });
    },
    onPointerUp: () => {
      grip.current = null;
    },
    onPointerCancel: () => {
      grip.current = null;
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const { key } = event;
      const way = key === "ArrowUp" ? "up" : key === "ArrowDown" ? "down" : key === "ArrowLeft" ? (rtl() ? "right" : "left") : key === "ArrowRight" ? (rtl() ? "left" : "right") : null;
      if (way) {
        event.preventDefault();
        const next = blockToward(scene.layout.blocks, block, way);
        if (next < 0) return;
        moveTo(centreOf(scene.layout.blocks[next]));
        look(next, true);
      } else if (key === "Enter") {
        event.preventDefault();
        onOpen(seen.kind === "value" ? seen.peek.path : []);
      } else if (key === "Escape") rest();
    },
  };

  return { seen, block, held, spoken: current?.spoken ?? "", onMap, onLens, rest };
}

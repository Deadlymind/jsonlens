import type { Block, MapLayout, Rect } from "@/lib/json/treemap";
import { LINE } from "@/lib/json/labels";
import { TONES, blockTone, isBare, slicesOf, type BlockTone } from "./layers";

// The map for documents of any size: painted on a canvas, and it flies when it is zoomed.

/** Colours and letters, read from the style sheet once. */
export interface MapLook {
  deep: string[];
  tones: Record<BlockTone, string>;
  onBlock: string;
  ink: string;
  ground: string;
  family: string;
}

export function lookOf(element: Element): MapLook {
  const style = getComputedStyle(element);
  const value = (name: string) => style.getPropertyValue(name).trim();
  return {
    deep: [1, 2, 3, 4].map((level) => value(`--deep-${level}`)),
    tones: Object.fromEntries(TONES.map((tone) => [tone, value(`--${tone}-block`)])) as Record<BlockTone, string>,
    onBlock: value("--on-block"),
    ink: value("--ink"),
    ground: value("--ground"),
    family: style.fontFamily,
  };
}

const letters = (weight: number, family: string) => `condensed ${weight} 11.5px ${family}`;

/** Deeper blocks are a little calmer, and what does not belong to the answer steps back. */
const strength = (level: number, quiet: boolean) => (quiet ? 0.14 : 1 - Math.min(3, level) * 0.03);

export interface Drawing {
  layout: MapLayout;
  /** How many answers are in each block, or null when nothing was asked. */
  hits: readonly number[] | null;
}

type Pictures = (address: string) => CanvasImageSource & { width: number; height: number } | null;

function draw(context: CanvasRenderingContext2D, { layout, hits }: Drawing, look: MapLook, ratio: number, pictures: Pictures): void {
  const { width, height, blocks } = layout;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.fillStyle = look.ground;
  context.fillRect(0, 0, context.canvas.width, context.canvas.height);

  // Whole pixels of the screen, with a line of one pixel left free between neighbours.
  const line = Math.max(1, Math.round(ratio));
  const box = ({ x, y, w, h }: Rect) => {
    const left = Math.round(x * ratio);
    const top = Math.round(y * ratio);
    context.fillRect(left, top, Math.max(1, Math.round((x + w) * ratio) - left - line), Math.max(1, Math.round((y + h) * ratio) - top - line));
  };
  blocks.forEach((block, k) => {
    const quiet = hits !== null && !hits[k];
    if (isBare(block)) {
      context.globalAlpha = 1;
      context.fillStyle = look.deep[Math.min(3, block.level)];
      box(block);
      return;
    }
    context.globalAlpha = strength(block.level, quiet);
    if (block.mix) {
      for (const slice of slicesOf(block)) {
        context.fillStyle = look.tones[slice.tone];
        box(slice);
      }
    } else {
      context.fillStyle = look.tones[blockTone(block.kind)];
      box(block);
    }
  });

  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.globalAlpha = 1;
  context.textBaseline = "alphabetic";
  const plain = letters(500, look.family);
  const bold = letters(700, look.family);
  const write = (block: Block) => {
    const strip = block.open;
    const x = Math.round(block.x) + 4;
    let y = Math.round(block.y) + 13;
    context.fillStyle = strip || isBare(block) ? look.ink : look.onBlock;
    if (block.name) {
      context.font = bold;
      context.fillText(block.name, x, y);
      y += LINE;
    }
    if (!block.text) return;
    context.font = plain;
    for (const words of block.text.split("\n")) {
      context.fillText(words, x, y);
      y += LINE;
    }
  };
  blocks.forEach((block, k) => {
    if (hits !== null && !hits[k] && !isBare(block)) return;
    if (block.picture) {
      const picture = pictures(block.picture);
      if (picture?.width) {
        const size = Math.min(block.w * 0.54, block.h * 0.7, 260);
        const scale = size / Math.max(picture.width, picture.height);
        context.drawImage(picture, block.x + (block.w - picture.width * scale) / 2, block.y + (block.h - picture.height * scale) / 2, picture.width * scale, picture.height * scale);
      }
    }
    if (block.name || block.text) write(block);
  });
  // Nothing at all: an empty sheet and not a black one.
  if (!blocks.length) {
    context.fillStyle = look.deep[0];
    context.fillRect(0, 0, width, height);
  }
}

const FLIGHT = 240;
const ease = (part: number) => 1 - (1 - part) ** 3;

/** Paints one map after the other. When the next one is a branch of the last, or the other way round, it flies there. */
export class MapPainter {
  private readonly context: CanvasRenderingContext2D | null;
  private frame = 0;
  private last: { drawing: Drawing; look: MapLook; ratio: number } | null = null;
  private readonly pictures = new Map<string, HTMLImageElement>();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext("2d", { alpha: false });
  }

  private pictureOf = (address: string) => {
    const known = this.pictures.get(address);
    if (known) return known.complete && known.naturalWidth ? known : null;
    const picture = new Image();
    picture.onload = () => {
      if (this.last && !this.frame) this.paint();
    };
    picture.src = address;
    this.pictures.set(address, picture);
    return null;
  };

  private paint() {
    if (this.last && this.context) draw(this.context, this.last.drawing, this.last.look, this.last.ratio, this.pictureOf);
  }

  /** `flight` is the block that grows into the whole map, or that the whole map shrinks into. */
  show(drawing: Drawing, look: MapLook, flight: { way: "in" | "out"; block: Rect } | null): void {
    const { context, canvas } = this;
    if (!context) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(drawing.layout.width * ratio));
    const height = Math.max(1, Math.round(drawing.layout.height * ratio));
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let before: HTMLCanvasElement | null = null;
    if (flight && !calm && this.last && canvas.width === width && canvas.height === height) {
      before = document.createElement("canvas");
      before.width = width;
      before.height = height;
      before.getContext("2d", { alpha: false })?.drawImage(canvas, 0, 0);
    }
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    this.last = { drawing, look, ratio };
    this.paint();
    delete canvas.dataset.flying;
    if (!before || !flight) return;

    const after = document.createElement("canvas");
    after.width = width;
    after.height = height;
    after.getContext("2d", { alpha: false })?.drawImage(canvas, 0, 0);
    const small = { x: flight.block.x * ratio, y: flight.block.y * ratio, w: Math.max(1, flight.block.w * ratio), h: Math.max(1, flight.block.h * ratio) };
    const started = performance.now();
    canvas.dataset.flying = "";
    const step = (now: number) => {
      const part = Math.min(1, Math.max(0, now - started) / FLIGHT);
      const grown = flight.way === "in" ? ease(part) : 1 - ease(part);
      const at = { x: small.x * (1 - grown), y: small.y * (1 - grown), w: small.w + (width - small.w) * grown, h: small.h + (height - small.h) * grown };
      const outer = flight.way === "in" ? before : after;
      const inner = flight.way === "in" ? after : before;
      // The outer map is stretched so that its block lies exactly where the inner map is.
      const sx = at.w / small.w;
      const sy = at.h / small.h;
      context.setTransform(sx, 0, 0, sy, at.x - small.x * sx, at.y - small.y * sy);
      context.globalAlpha = 1;
      context.drawImage(outer, 0, 0);
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalAlpha = grown;
      context.drawImage(inner, at.x, at.y, at.w, at.h);
      context.globalAlpha = 1;
      if (part < 1) {
        this.frame = requestAnimationFrame(step);
        return;
      }
      this.frame = 0;
      delete canvas.dataset.flying;
      this.paint();
    };
    this.frame = requestAnimationFrame(step);
  }

  /** The letters or the colours of the page are other ones now. */
  repaint(look: MapLook): void {
    if (!this.last) return;
    this.last = { ...this.last, look };
    if (!this.frame) this.paint();
  }

  close(): void {
    cancelAnimationFrame(this.frame);
    this.last = null;
  }
}

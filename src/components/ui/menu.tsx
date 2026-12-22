"use client";
import { Check } from "lucide-react";
import { useId, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { Keys } from "@/kit";

/** The widest a menu gets. The same number as in base.css. */
const WIDEST = 360;

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Below the button when there is room, above it when there is not. Placed by its edges, so nothing has to be measured first. */
function put(sheet: HTMLElement, box: Box, end: boolean) {
  const { innerWidth, innerHeight } = window;
  const { style } = sheet;
  const below = innerHeight - box.bottom - 14;
  const above = box.top - 14;
  const up = below < 260 && above > below;
  style.top = up ? "auto" : `${box.bottom + 6}px`;
  style.bottom = up ? `${innerHeight - box.top + 6}px` : "auto";
  style.maxHeight = `${Math.max(160, Math.min(600, up ? above : below))}px`;
  const narrow = innerWidth < 520;
  const fromRight = end !== (document.documentElement.dir === "rtl") ? box.right > WIDEST + 8 : box.left > innerWidth - WIDEST - 8;
  style.left = narrow ? "8px" : fromRight ? "auto" : `${Math.max(8, box.left)}px`;
  style.right = narrow ? "8px" : fromRight ? `${Math.max(8, innerWidth - box.right)}px` : "auto";
}

export interface MenuHandle {
  /** Open it where somebody pressed the right mouse button. */
  openAt: (x: number, y: number) => void;
}

interface MenuProps {
  /** What stands on the button. Without it there is only the sheet, opened with `openAt`. */
  button?: ReactNode;
  /** Name of the sheet, and of the button when that only shows a picture. */
  label: string;
  /** The button carries words of its own. */
  worded?: boolean;
  className?: string;
  /** Line the sheet up with the end of the button instead of its start. */
  end?: boolean;
  disabled?: boolean;
  children: ReactNode;
  ref?: Ref<MenuHandle>;
}

/** A button with a sheet of commands. The sheet belongs to the browser: it closes by itself and lies above everything. */
export function Menu({ button, label, worded = false, className = "btn small", end = false, disabled = false, children, ref }: MenuProps) {
  const id = useId();
  const holder = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const spot = useRef<Box | null>(null);
  // What is in the sheet only exists while it is open.
  const [open, setOpen] = useState(false);

  useImperativeHandle(ref, () => ({
    openAt: (x, y) => {
      spot.current = { left: x, right: x, top: y, bottom: y };
      sheet.current?.showPopover();
    },
  }));

  const named = worded || typeof button === "string" ? undefined : label;

  const step = (event: KeyboardEvent) => {
    const ways: Record<string, (at: number, count: number) => number> = { ArrowDown: (at, count) => (at + 1) % count, ArrowUp: (at, count) => (at <= 0 ? count : at) - 1, Home: () => 0, End: (_, count) => count - 1 };
    const way = ways[event.key];
    if (!way || (event.target instanceof HTMLInputElement && event.target.type === "text")) return;
    const items = [...(sheet.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input, select, a") ?? [])];
    if (!items.length) return;
    event.preventDefault();
    event.stopPropagation();
    items[way(items.indexOf(document.activeElement as HTMLElement), items.length)].focus();
  };

  return (
    <>
      {button ? (
        <button ref={holder} type="button" className={className} popoverTarget={id} disabled={disabled} aria-label={named} title={named} onKeyDown={open ? step : undefined}>
          {button}
        </button>
      ) : null}
      <div
        ref={sheet}
        id={id}
        popover="auto"
        role="group"
        aria-label={label}
        className="menu"
        onKeyDown={step}
        onBeforeToggle={(event) => {
          const opens = event.newState === "open";
          setOpen(opens);
          if (!opens) return;
          const box = spot.current ?? holder.current?.getBoundingClientRect();
          spot.current = null;
          if (box) put(event.currentTarget, box, end);
        }}
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest(".menu-item:not([data-stays])")) sheet.current?.hidePopover();
        }}
      >
        {open ? children : null}
      </div>
    </>
  );
}

interface ItemProps {
  icon?: ReactNode;
  children: ReactNode;
  /** A second, quieter line. */
  more?: ReactNode;
  keys?: string;
  /** One of a few that can be chosen: whether it is. */
  chosen?: boolean;
  /** Leave the menu open, for things that are switched on and off. */
  stays?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export function MenuItem({ icon, children, more, keys, chosen, stays = false, disabled = false, onSelect }: ItemProps) {
  return (
    <button type="button" className="menu-item" aria-pressed={chosen} data-stays={stays ? "" : undefined} disabled={disabled} onClick={onSelect}>
      {icon}
      <span>
        {children}
        {more ? <small>{more}</small> : null}
      </span>
      {keys ? (
        <span className="end">
          <Keys combination={keys} />
        </span>
      ) : null}
      {chosen === undefined ? null : <span className="end">{chosen ? <Check size={17} aria-hidden="true" /> : null}</span>}
    </button>
  );
}

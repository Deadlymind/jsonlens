import { memo, type CSSProperties, type ReactNode } from "react";
import type { Block, MapLayout, Rect } from "@/lib/json/treemap";
import { isBare, layersOf } from "./layers";

const share = (value: number, of: number) => `${((value / of) * 100).toFixed(2)}%`;

/** Where something lies on a sheet, in shares of its size. The sheet can then be stretched. */
export const placed = (rect: Rect, width: number, height: number) =>
  ({ "--l": share(rect.x, width), "--t": share(rect.y, height), "--w": share(rect.w, width), "--h": share(rect.h, height) }) as CSSProperties;

function Label({ block, width, height }: { block: Block; width: number; height: number }) {
  if (!block.name && !block.text) return null;
  return (
    <div className={isBare(block) ? "map-label strip" : "map-label"} style={placed(block.open ? { ...block, h: block.head } : block, width, height)}>
      {block.name ? <b>{block.name}</b> : null}
      {block.text || null}
      {block.picture ? <img src={block.picture} alt="" /> : null}
    </div>
  );
}

/** A map as plain elements. It fills the space it is given, whatever size it was laid out for. */
export const MapSheet = memo(function MapSheet({ layout, className = "", hits, children }: { layout: MapLayout; className?: string; hits?: readonly number[] | null; children?: ReactNode }) {
  const { width, height, blocks } = layout;
  const shown = hits ? blocks.filter((_, k) => hits[k] > 0) : blocks;
  return (
    <div className={`map-sheet ${className}`} aria-hidden="true" translate="no">
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        {layersOf(blocks).map(({ name, d }) => (
          <path key={name} className={hits ? `${name} quiet` : name} d={d} />
        ))}
        {hits ? layersOf(shown.filter((block) => !block.open)).map(({ name, d }) => <path key={`hit-${name}`} className={name} d={d} />) : null}
      </svg>
      {blocks.map((block, k) => (hits && !isBare(block) && !hits[k] ? null : <Label key={k} block={block} width={width} height={height} />))}
      {children}
    </div>
  );
});

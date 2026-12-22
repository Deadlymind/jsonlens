import type { Line } from "@/lib/json/write";

/**
 * Lines of data in their colours. The same pieces are used by the lens, the panes of the home page and the exports.
 * With `lit` every piece also knows its value, and those the function names are marked.
 */
export function CodeLines({ lines, cut = false, lit }: { lines: readonly Line[]; cut?: boolean; lit?: (node: number) => boolean }) {
  return lines.map((line, k) => (
    <div key={k} className="code-line">
      {line.indent ? " ".repeat(line.indent) : null}
      {line.tokens.map((token, i) => (
        <span key={i} className={lit?.(token.node) ? `t-${token.tone} lit` : `t-${token.tone}`} data-node={lit && token.node >= 0 ? token.node : undefined}>
          {token.text}
        </span>
      ))}
      {cut && k === lines.length - 1 ? <span className="t-mark"> …</span> : null}
      {line.tokens.length ? null : "\u200b"}
    </div>
  ));
}

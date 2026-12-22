import type { Line, Token } from "./write";

/**
 * Coloured lines, broken so that none has more than `width` letters, and at most `most` of them.
 * What is broken goes on two spaces further in. Words stay whole as long as they fit into a line at all.
 */
export function wrapLines(lines: readonly Line[], width: number, most: number): { lines: Line[]; cut: boolean } {
  const out: Line[] = [];
  for (const { indent, tokens } of lines) {
    let row: Line = { indent: Math.min(indent, width >> 1), tokens: [] };
    let room = width - row.indent;
    const start = row.indent;
    const add = (text: string, token: Token) => {
      const last = row.tokens.at(-1);
      if (last && last.tone === token.tone && last.node === token.node) last.text += text;
      else row.tokens.push({ ...token, text });
      room -= text.length;
    };
    const next = () => {
      out.push(row);
      row = { indent: Math.min(start + 2, width >> 1), tokens: [] };
      room = width - row.indent;
    };
    for (const token of tokens) {
      for (const [word] of token.text.matchAll(/\s+|\S+/g)) {
        if (word.length > room && row.tokens.length && (word.length <= width - start - 2 || room < 3)) next();
        // A space at the break is the break.
        if (/^\s/.test(word) && !row.tokens.length && out.length) continue;
        let rest = word;
        while (rest.length > room) {
          const part = rest.slice(0, room);
          rest = rest.slice(room);
          add(part, token);
          next();
        }
        if (rest) add(rest, token);
      }
    }
    out.push(row);
    if (out.length > most) return { lines: out.slice(0, most), cut: true };
  }
  return { lines: out, cut: false };
}

"use client";
import { useRef, useState } from "react";

/** A small field in a row or a cell. Enter keeps what was typed and so does leaving the field, Escape forgets it. */
export function InlineField({ className, label, value, grows = false, onDone }: { className: string; label: string; value: string; grows?: boolean; onDone: (typed: string | null) => void }) {
  const [typed, setTyped] = useState(value);
  // Taking the field away also takes the keyboard away from it. That must not count as a second answer.
  const answered = useRef(false);
  const answer = (words: string | null) => {
    if (answered.current) return;
    answered.current = true;
    onDone(words);
  };
  return (
    <input
      className={className}
      aria-label={label}
      value={typed}
      autoFocus
      spellCheck={false}
      autoComplete="off"
      autoCapitalize="off"
      style={grows ? { width: `${Math.max(8, typed.length + 3)}ch` } : undefined}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setTyped(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
        event.preventDefault();
        answer(event.key === "Enter" ? typed : null);
      }}
      onBlur={() => answer(typed)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    />
  );
}

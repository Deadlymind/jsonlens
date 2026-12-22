// Made-up values for the unit tests. Not part of the app.

/** Small and repeatable random numbers, so that a failure can be found again. */
export function dice(seed: number) {
  let state = seed;
  return () => (state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

export function randomValue(roll: () => number, depth = 4): unknown {
  const pick = <T,>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(roll() * list.length))];
  const words = ["", "a", "é", "日本", "😀", 'q"q', "back\\slash", "line\nbreak", "tab\t", "x".repeat(20), "\u0001", "a.b", "0", "name", "id", "yes", "12:30", "- x", "# no", " pad ", "null", "1e5"];
  const chance = roll();
  if (depth > 0 && chance < 0.3) return Array.from({ length: Math.floor(roll() * 5) }, () => randomValue(roll, depth - 1));
  if (depth > 0 && chance < 0.65) {
    const made: Record<string, unknown> = {};
    for (let k = Math.floor(roll() * 5); k > 0; k--) made[pick(words) + k] = randomValue(roll, depth - 1);
    return made;
  }
  return pick<unknown>([pick(words), 0, -1.5, 1e21, 123456, 1.25e-9, true, false, null, pick(words)]);
}

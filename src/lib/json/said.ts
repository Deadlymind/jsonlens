/**
 * Something the engine has to say: a whole English sentence with places such as {token}, and what goes into them.
 * The sentence is translated as one, the words of the document stay as they are.
 */
export interface Said {
  key: string;
  vars?: Readonly<Record<string, string>>;
}

export const inEnglish = ({ key, vars }: Said): string => (vars ? key.replace(/\{(\w+)\}/g, (place, name: string) => (Object.hasOwn(vars, name) ? vars[name] : place)) : key);

/** Something did not work. The sentence says why. */
export class SaidError extends Error {
  readonly said: Said;
  constructor(key: string, vars?: Said["vars"]) {
    const said: Said = vars ? { key, vars } : { key };
    super(inEnglish(said));
    this.said = said;
  }
}

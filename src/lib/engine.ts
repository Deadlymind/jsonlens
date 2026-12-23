import type { CsvReading } from "./json/csv";
import { Session, type Hint, type Summary } from "./json/session";
import { EngineError, perform, troubleOf, type Ask, type FromForeign, type Reply } from "./protocol";

type Input<K extends Ask> = Parameters<Session[K]>;
type Answer<K extends Ask> = ReturnType<Session[K]>;

/** Texts up to this length are handled right on the page: that is quicker than asking a worker. */
const INLINE = 300_000;

type Waiting = { resolve: (result: unknown) => void; reject: (error: Error) => void };

/** One worker that is started when it is needed, and started again when it broke down. */
class Line {
  private worker: Worker | null = null;
  private waiting = new Map<number, Waiting>();
  private next = 1;
  constructor(private start: () => Worker) {}

  send(order: Record<string, unknown>): Promise<unknown> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.open().postMessage({ ...order, id });
    });
  }

  private open(): Worker {
    if (this.worker) return this.worker;
    const worker = this.start();
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const reply = event.data;
      const waiting = this.waiting.get(reply.id);
      this.waiting.delete(reply.id);
      if (reply.ok) waiting?.resolve(reply.result);
      else waiting?.reject(new EngineError(reply.trouble));
    };
    const broken = () => {
      worker.terminate();
      if (this.worker === worker) this.worker = null;
      const all = [...this.waiting.values()];
      this.waiting.clear();
      for (const { reject } of all) reject(new EngineError({ kind: "memory", said: { key: "The background worker stopped. The document may be too large for the memory of this device." } }));
    };
    worker.onerror = broken;
    worker.onmessageerror = broken;
    this.worker = worker;
    return worker;
  }
}

const engineLine = new Line(() => new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" }));
const foreignLine = new Line(() => new Worker(new URL("./foreign.worker.ts", import.meta.url), { type: "module" }));

/** Reading YAML needs a library. It is loaded with the first such text, in a worker of its own. */
export const readYaml = (text: string) => foreignLine.send({ do: "yaml", text }) as Promise<FromForeign>;
export const readCsv = (text: string, options: CsvReading) => foreignLine.send({ do: "csv", text, options }) as Promise<FromForeign>;

let names = 0;

/** One document, handled on the page while it is small and in the worker when it is large. The caller cannot tell. */
export class Engine {
  private session: Session | null = new Session();
  private readonly name = `doc-${++names}`;

  /** The document is small enough for answers without waiting. */
  get near(): boolean {
    return this.session !== null;
  }

  /** Choose between the page and the worker for work of so many characters. */
  fit(characters: number): void {
    const near = characters <= INLINE || typeof Worker === "undefined";
    if (near && !this.session) {
      this.session = new Session();
      this.forget();
    } else if (!near) this.session = null;
  }

  open(text: string, hint: Hint, version: number): Promise<Summary> {
    this.fit(text.length);
    return this.ask("open", { text, hint, version });
  }

  /** A long made-up document, written in the worker so that 25 MB do not have to travel. */
  sample(megabytes: number, version: number): Promise<Summary> {
    this.session = null;
    return engineLine.send({ do: "sample", doc: this.name, megabytes, version }) as Promise<Summary>;
  }

  ask<K extends Ask>(name: K, ...input: Input<K>): Promise<Answer<K>> {
    const { session } = this;
    if (!session) return engineLine.send({ do: "ask", doc: this.name, name, input }) as Promise<Answer<K>>;
    return new Promise((resolve, reject) => {
      try {
        resolve(perform(session, name, input) as Answer<K>);
      } catch (error) {
        reject(new EngineError(troubleOf(error)));
      }
    });
  }

  /** The answer at once. Only while the document is near. */
  now<K extends Ask>(name: K, ...input: Input<K>): Answer<K> {
    if (!this.session) throw new Error("This document is in the worker.");
    return perform(this.session, name, input) as Answer<K>;
  }

  private forget() {
    engineLine.send({ do: "forget", doc: this.name }).catch(() => undefined);
  }

  close() {
    if (!this.session) this.forget();
    this.session = new Session();
  }
}

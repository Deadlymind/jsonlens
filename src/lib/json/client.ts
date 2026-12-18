import type { RequestMap, RequestType, WireRequest, WireResponse } from "./types";

/**
 * Promise wrapper around the engine worker. Everything expensive (parsing,
 * formatting, the tree, search, queries, diffs and conversions) happens in the
 * worker so the page stays responsive with very large documents.
 */
class EngineClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<WireResponse>) => {
      const { id, ok, result, error } = event.data;
      const entry = this.pending.get(id);
      if (!entry) return;
      this.pending.delete(id);
      if (ok) entry.resolve(result);
      else entry.reject(new Error(error ?? "The JSON engine failed."));
    };
    worker.onerror = (event) => {
      const err = new Error(event.message || "The JSON engine stopped unexpectedly (the document may be too large for this device).");
      for (const entry of this.pending.values()) entry.reject(err);
      this.pending.clear();
      worker.terminate();
      this.worker = null;
    };
    this.worker = worker;
    return worker;
  }

  call<K extends RequestType>(type: K, payload: RequestMap[K]["req"]): Promise<RequestMap[K]["res"]> {
    const worker = this.ensure();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      const message: WireRequest = { id, type, payload };
      worker.postMessage(message);
    });
  }
}

let instance: EngineClient | null = null;

export function engine(): EngineClient {
  if (!instance) instance = new EngineClient();
  return instance;
}

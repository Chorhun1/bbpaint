// writeBbp in a worker (see bbpWorker.ts), falling back to the page when workers are not available.
import { writeBbp } from './bbp';
import type { Doc } from '../model/doc';

let worker: Worker | null = null;
let broken = false;
let seq = 0;
const waiting = new Map<number, { ok: (b: Uint8Array) => void; fail: (e: unknown) => void }>();

function get(): Worker | null {
  if (broken || typeof Worker === 'undefined') return null;
  if (!worker) {
    try {
      worker = new Worker(new URL('./bbpWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<{ id: number; bytes?: Uint8Array; error?: string }>) => {
        const w = waiting.get(e.data.id);
        if (!w) return;
        waiting.delete(e.data.id);
        if (e.data.bytes) w.ok(e.data.bytes);
        else w.fail(new Error(e.data.error));
      };
      worker.onerror = () => {
        broken = true;
        for (const w of waiting.values()) w.fail(new Error('worker'));
        waiting.clear();
      };
    } catch {
      broken = true;
      return null;
    }
  }
  return worker;
}

/** The .bbp bytes of a document, made without blocking the page (the document is copied first). */
export async function writeBbpAsync(doc: Doc, extra: Record<string, unknown> = {}): Promise<Uint8Array> {
  const w = get();
  if (w) {
    try {
      const id = ++seq;
      const done = new Promise<Uint8Array>((ok, fail) => waiting.set(id, { ok, fail }));
      // the selection is not saved and may hold things that cannot be copied
      w.postMessage({ id, doc: { ...doc, selection: null }, extra });
      return await done;
    } catch (e) {
      console.warn('bbp worker failed, writing on the page', e);
    }
  }
  return writeBbp(doc, extra);
}

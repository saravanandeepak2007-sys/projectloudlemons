import { useCallback, useRef, useState } from 'react';
import { makeZip } from '../../lib/zip';
import { saveBlob, safeName } from '../../lib/format';
import { dedupe, fetchFull, fetchPage, fileName, type Access, type Item } from './util';

const BATCH = 25, CONC = 2;
export interface DlState { running: boolean; listing: boolean; total: number; done: number; part: number; parts: number; failed: Item[]; msg: string; finished: boolean }
const idle: DlState = { running: false, listing: false, total: 0, done: 0, part: 0, parts: 0, failed: [], msg: '', finished: false };

/** Fetches originals two at a time and saves them as ZIP files of 25 photos (only one batch is ever held in memory). */
export function useDownloader(eventId: string, access: Access, label: string) {
  const [st, set] = useState<DlState>(idle); const stop = useRef(false); const partNo = useRef(0); const accessRef = useRef(access); accessRef.current = access;

  const run = useCallback(async (items: Item[]) => {
    stop.current = false; const failed: Item[] = []; let done = 0;
    const parts = Math.ceil(items.length / BATCH);
    set({ ...idle, running: true, total: items.length, parts, msg: '' });
    for (let b = 0; b < items.length && !stop.current; b += BATCH) {
      const chunk = items.slice(b, b + BATCH), res: ({ name: string; data: Uint8Array } | null)[] = new Array(chunk.length).fill(null), used = new Set<string>(); let next = 0;
      const worker = async () => {
        while (!stop.current) {
          const i = next++; if (i >= chunk.length) return;
          const r = await fetchFull(eventId, accessRef.current, chunk[i].uploadId);
          if (r.ok) res[i] = { name: '', data: r.bytes }; else failed.push(chunk[i]);
          done++; set((s) => ({ ...s, done, part: Math.floor(b / BATCH) + 1, failed: failed.slice() }));
        }
      };
      await Promise.all(Array.from({ length: CONC }, worker));
      const ok = chunk.map((it, i) => (res[i] ? { name: dedupe(fileName(it), used), data: res[i]!.data } : null)).filter(Boolean) as { name: string; data: Uint8Array }[];
      if (ok.length === 1 && items.length === 1) saveBlob(ok[0].name, new Blob([ok[0].data as BlobPart], { type: 'image/jpeg' }));
      else if (ok.length) { partNo.current++; saveBlob(`${safeName(label, 'wedding')}-photos-part-${partNo.current}.zip`, makeZip(ok)); }
      await new Promise((r) => setTimeout(r, 400));                     // lets the browser start one download before the next
    }
    set((s) => ({ ...s, running: false, finished: true, failed: failed.slice(), msg: stop.current ? 'Stopped. Photos already fetched in the current batch were saved.' : failed.length ? `${failed.length} photo${failed.length > 1 ? 's' : ''} could not be fetched.` : 'All done. Check your Downloads folder.' }));
  }, [eventId, label]);

  /** every photo of the album (reads all pages first; only ids and names are kept) */
  const listAll = useCallback(async (): Promise<Item[] | string> => {
    set({ ...idle, listing: true, running: true, msg: 'Counting photos...' }); const all: Item[] = []; let page = 1;
    for (;;) {
      const r = await fetchPage(eventId, accessRef.current, page);
      if (!r.ok) { set({ ...idle, msg: r.error }); return r.error; }
      r.items.forEach((i) => all.push({ ...i, thumb: '' })); if (!r.hasMore) break; page++;
      if (stop.current) { set({ ...idle }); return 'Stopped.'; }
    }
    return all;
  }, [eventId]);

  return {
    st,
    all: async () => { stop.current = false; partNo.current = 0; const l = await listAll(); if (typeof l === 'string') return; if (!l.length) { set({ ...idle, msg: 'There are no photos yet.' }); return; } await run(l); },
    some: async (items: Item[]) => { partNo.current = 0; await run(items); },
    retry: async () => { const f = st.failed; if (f.length) await run(f); },
    cancel: () => { stop.current = true; },
    dismiss: () => set(idle),
  };
}

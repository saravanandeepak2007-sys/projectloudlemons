import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './ui';
import { bytes as fmtBytes, saveBlob, when } from '../lib/format';

export interface LBItem { uploadId: string; name: string; guestName: string; uploadedAt: string; bytes: number; thumb: string }
type Full = { ok: true; bytes: Uint8Array } | { ok: false; error: string };
interface Props {
  items: LBItem[]; index: number; onIndex: (i: number) => void; onClose: () => void;
  fetchFull: (it: LBItem) => Promise<Full>; fileName: (it: LBItem) => string; thumbSrc: (t: string) => string;
}
/** Full-screen viewer: shows the thumbnail at once, swaps in the original when it arrives. Esc closes, arrows / swipe move. */
export function Lightbox({ items, index, onIndex, onClose, fetchFull, fileName, thumbSrc }: Props) {
  const it = items[index];
  const [url, setUrl] = useState(''); const [state, setState] = useState<'loading' | 'ok' | 'err'>('loading'); const [err, setErr] = useState(''); const [tick, setTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLDivElement>(null); const bytesRef = useRef<Uint8Array | null>(null); const touch = useRef<number | null>(null);
  const id = it?.uploadId;

  useEffect(() => {
    if (!it) return; let dead = false, made = '';
    setUrl(''); setState('loading'); setErr(''); bytesRef.current = null;
    fetchFull(it).then((r) => {
      if (dead) return;
      if (r.ok) { bytesRef.current = r.bytes; made = URL.createObjectURL(new Blob([r.bytes as BlobPart], { type: 'image/jpeg' })); setUrl(made); setState('ok'); }
      else { setErr(r.error); setState('err'); }
    });
    return () => { dead = true; if (made) URL.revokeObjectURL(made); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, tick]);

  const prev = useCallback(() => index > 0 && onIndex(index - 1), [index, onIndex]);
  const next = useCallback(() => index < items.length - 1 && onIndex(index + 1), [index, items.length, onIndex]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null; const o = document.body.style.overflow; document.body.style.overflow = 'hidden';
    box.current?.querySelector<HTMLElement>('[data-close]')?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose(); else if (e.key === 'ArrowLeft') prev(); else if (e.key === 'ArrowRight') next();
      else if (e.key === 'Tab' && box.current) {
        const f = Array.from(box.current.querySelectorAll<HTMLElement>('button:not([disabled]),a[href]')); if (!f.length) return;
        const a = f[0], z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    };
    window.addEventListener('keydown', k);
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = o; opener?.focus?.(); };
  }, [onClose, prev, next]);

  async function download() {
    if (!it) return; setSaving(true);
    let b = bytesRef.current; if (!b) { const r = await fetchFull(it); if (r.ok) b = r.bytes; else { setErr(r.error); setState('err'); } }
    if (b) saveBlob(fileName(it), new Blob([b as BlobPart], { type: 'image/jpeg' }));
    setSaving(false);
  }
  if (!it) return null;
  const small = thumbSrc(it.thumb);
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label={`Photo ${index + 1} of ${items.length}`} className="fixed inset-0 z-[95] flex flex-col text-cream" style={{ background: '#121212' }}
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }} onTouchEnd={(e) => { if (touch.current == null) return; const d = e.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(d) > 55) (d < 0 ? next : prev)(); }}>
      <div className="flex items-center justify-between gap-3 px-3 py-3 sm:px-5">
        <div className="min-w-0"><div className="truncate text-sm font-semibold">{it.guestName ? 'By ' + it.guestName : 'Guest photo'}</div><div className="mono truncate text-cream/60">{index + 1} / {items.length}{it.uploadedAt ? ' · ' + when(it.uploadedAt) : ''}{it.bytes ? ' · ' + fmtBytes(it.bytes) : ''}</div></div>
        <div className="flex shrink-0 items-center gap-2">
          <button className="btn btn-sm btn-lemon" onClick={download} disabled={saving} aria-label="Download this photo"><Icon name="download" size={16} /><span className="hidden sm:inline">{saving ? 'Preparing...' : 'Download'}</span></button>
          <button data-close className="btn btn-sm" onClick={onClose} aria-label="Close"><Icon name="close" size={16} /></button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-4 sm:px-14">
        <div className="hidden sm:block">
          {index > 0 && <button className="btn btn-sm absolute left-2 top-1/2 z-10 -translate-y-1/2" onClick={prev} aria-label="Previous photo"><Icon name="chevron_left" /></button>}
        {index < items.length - 1 && <button className="btn btn-sm absolute right-2 top-1/2 z-10 -translate-y-1/2" onClick={next} aria-label="Next photo"><Icon name="chevron_right" /></button>}
        </div>
        <div className="relative flex h-full w-full items-center justify-center">
          {(state === 'ok' ? url : small) ? <img key={state === 'ok' ? 'full' : 'thumb'} src={state === 'ok' ? url : small} alt={it.guestName ? `Photo by ${it.guestName}` : 'Wedding photo'} className={`max-h-full max-w-full rounded-lg border-[1.5px] border-cream/30 object-contain ${state !== 'ok' ? 'blur-[1px]' : ''}`} /> : <div className="grid h-48 w-48 place-items-center rounded-lg bg-ink-2"><Icon name="image" size={40} /></div>}
          {state === 'loading' && <div role="status" className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-3 py-1.5 text-xs"><span className="h-3 w-3 animate-spin rounded-full border-2 border-lemon border-t-transparent" />Loading full photo...</div>}
          {state === 'err' && <div role="alert" className="absolute bottom-3 left-1/2 flex w-[92%] max-w-md -translate-x-1/2 items-center gap-3 rounded-xl border-[1.5px] border-err bg-err-soft px-3 py-2 text-sm text-err"><Icon name="error" size={18} /><span className="min-w-0 flex-1">{err || 'Could not load the full photo.'}</span><button className="btn btn-sm" onClick={() => setTick((t) => t + 1)}>Try again</button></div>}
        </div>
      </div>
    </div>
  );
}

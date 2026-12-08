import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { call, type EventAdmin, type Stats } from '../../lib/api';
import { useSession } from '../../lib/auth';
import { copy, bytes } from '../../lib/format';
import { linkTo } from '../../lib/router';
import { Icon, Modal, toast } from '../../components/ui';

/** call() with the signed-in admin token */
export function useAdminCall() {
  const s = useSession();
  return useCallback(<T = any,>(action: string, payload: object = {}) => call<T>(action, { token: s?.token, ...payload }), [s?.token]);
}

/* ---------- validation mirroring the server ---------- */
export function validDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3]; if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
}
export function addDays(s: string, n: number): string { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export const EMAIL_RE = /^[A-Za-z0-9._%+\-]{1,64}@[A-Za-z0-9.\-]{1,190}\.[A-Za-z]{2,}$/;
export const guestLink = (id: string) => linkTo('/g/' + id);
export const albumLink = (id: string, key: string) => linkTo('/album/' + id + '?k=' + key);

/* ---------- data hook ---------- */
export function useStats() {
  const adm = useAdminCall();
  const [stats, setStats] = useState<Stats | null>(null); const [err, setErr] = useState(''); const [loading, setLoading] = useState(true);
  const load = useCallback(async () => { setLoading(true); const r = await adm<Stats>('stats'); setLoading(false); if (r.ok) { setStats(r as any); setErr(''); } else setErr(r.error); }, [adm]);
  useEffect(() => { load(); }, [load]);
  return { stats, err, loading, reload: load };
}

/* ---------- small UI pieces ---------- */
export function StatusChip({ status }: { status: EventAdmin['status'] }) {
  const m = { open: ['chip chip-ok', 'Open'], closed: ['chip chip-warn', 'Closed'], archived: ['chip', 'Archived'] }[status] || ['chip', status];
  return <span className={m[0]}>{m[1]}</span>;
}
export function Bar({ value, max, tone = 'pink', label }: { value: number; max: number; tone?: 'pink' | 'ink'; label?: string }) {
  const p = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return <div role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label={label} className="h-2.5 overflow-hidden rounded-full border border-ink bg-paper"><div className={`h-full ${tone === 'pink' ? 'bg-pink' : 'bg-ink'}`} style={{ width: p + '%', transition: 'width .4s' }} /></div>;
}
export function CopyRow({ label, value, id }: { label: string; value: string; id?: string }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="flex gap-2"><input id={id} readOnly className="field mono min-w-0 flex-1" style={{ fontSize: 13 }} value={value} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn btn-sm shrink-0" style={{ minHeight: 46 }} onClick={async () => { const ok = await copy(value); toast(ok ? 'Copied' : 'Could not copy. Select the text and copy it.', ok ? 'ok' : 'err'); }}><Icon name="content_copy" size={16} />Copy</button></div>
    </div>
  );
}
/** Shown once after create / reissue */
export function KeyModal({ open, onClose, eventId, galleryKey, title }: { open: boolean; onClose: () => void; eventId: string; galleryKey: string; title: string }) {
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (open) setSaved(false); }, [open]);
  return (
    <Modal open={open} onClose={() => saved && onClose()} title={title} wide>
      <div className="notice err mb-4"><Icon name="key" size={20} className="mt-[1px]" /><div><b>The couple&rsquo;s secret link is shown only once.</b> It is not stored anywhere readable. Copy it now and send it to the couple. If it is lost you can make a new one (the old link stops working).</div></div>
      <div className="space-y-4">
        <CopyRow id="k-couple" label="Couple's private gallery link" value={albumLink(eventId, galleryKey)} />
        <CopyRow id="k-guest" label="Guest upload link (also in the QR code)" value={guestLink(eventId)} />
      </div>
      <label className="mt-5 flex cursor-pointer items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-5 w-5 accent-pink" checked={saved} onChange={(e) => setSaved(e.target.checked)} /><span>I copied the couple&rsquo;s link and saved it somewhere safe.</span></label>
      <div className="mt-5 flex justify-end"><button className="btn btn-pink" disabled={!saved} onClick={onClose}>Done</button></div>
    </Modal>
  );
}
export function Confirm({ open, onClose, onYes, title, children, yes, danger, busy }: { open: boolean; onClose: () => void; onYes: () => void; title: string; children: ReactNode; yes: string; danger?: boolean; busy?: boolean }) {
  return <Modal open={open} onClose={onClose} title={title}><div className="text-sm text-ink-2">{children}</div><div className="mt-5 flex flex-wrap justify-end gap-2"><button className="btn" onClick={onClose}>Cancel</button><button className={`btn ${danger ? 'btn-danger' : 'btn-pink'}`} disabled={busy} onClick={onYes}>{busy ? 'Working...' : yes}</button></div></Modal>;
}
export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return <div><label className="label" htmlFor={id}>{label}</label>{children}{error ? <p className="mt-1.5 text-[13px] font-semibold text-err" role="alert" id={id + '-err'}>{error}</p> : hint ? <p className="hint">{hint}</p> : null}</div>;
}

/* ---------- QR ---------- */
export function qrDataUrl(text: string): string | null {
  try {
    const q = window.qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(), cell = 10, m = 4, size = (n + 2 * m) * cell;
    const cv = document.createElement('canvas'); cv.width = cv.height = size; const x = cv.getContext('2d')!;
    x.fillStyle = '#fff'; x.fillRect(0, 0, size, size); x.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) x.fillRect((c + m) * cell, (r + m) * cell, cell, cell);
    return cv.toDataURL('image/png');
  } catch { return null; }
}
export function useDebounced<T>(v: T, ms: number) { const [d, set] = useState(v); const t = useRef<any>(undefined); useEffect(() => { t.current = setTimeout(() => set(v), ms); return () => clearTimeout(t.current); }, [v, ms]); return d; }
export { bytes };

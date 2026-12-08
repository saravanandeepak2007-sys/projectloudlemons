import { useEffect, useState, type ReactNode } from 'react';

import * as L from 'lucide-react';
/* Icons are bundled (lucide) so nothing is fetched from Google Fonts. Names follow Material-style words; add a line here to use a new one. */
const MAP: Record<string, L.LucideIcon> = {
  favorite: L.Heart, add_photo_alternate: L.ImagePlus, check_circle: L.CircleCheck, check: L.Check, done: L.Check, error: L.CircleAlert, info: L.Info, warning: L.TriangleAlert, close: L.X, logout: L.LogOut,
  expand_more: L.ChevronDown, expand_less: L.ChevronUp, chevron_left: L.ChevronLeft, chevron_right: L.ChevronRight, auto_awesome: L.Sparkles, arrow_forward: L.ArrowRight, arrow_back: L.ArrowLeft,
  qr_code_2: L.QrCode, photo_library: L.Images, image: L.Image, cloud_done: L.CloudCheck, cloud_upload: L.CloudUpload, cloud_off: L.CloudOff, lock: L.Lock, download: L.Download, upload: L.Upload,
  phone_iphone: L.Smartphone, savings: L.PiggyBank, shield: L.ShieldCheck, add: L.Plus, remove: L.Minus, search_off: L.SearchX, search: L.Search, delete: L.Trash2, edit: L.Pencil,
  content_copy: L.Copy, link: L.Link2, open_in_new: L.ExternalLink, refresh: L.RefreshCw, settings: L.Settings, group: L.Users, chat: L.MessageCircleHeart, mail: L.Mail, event: L.CalendarDays,
  folder: L.Folder, folder_shared: L.FolderOpen, photo_camera: L.Camera, pause: L.Pause, play_arrow: L.Play, stop_circle: L.OctagonX, visibility: L.Eye, visibility_off: L.EyeOff, key: L.KeyRound,
  share: L.Share2, print: L.Printer, menu: L.Menu, more_vert: L.EllipsisVertical, storage: L.HardDrive, bolt: L.Zap, wifi_off: L.WifiOff, history: L.History, build: L.Wrench, table_view: L.Table,
  dashboard: L.LayoutDashboard, person: L.User, celebration: L.PartyPopper, text_snippet: L.FileText, zoom_in: L.ZoomIn, fullscreen: L.Maximize, send: L.Send, replay: L.RotateCcw, hourglass: L.Hourglass,
  verified_user: L.ShieldCheck, qr_code: L.QrCode, grid_view: L.LayoutGrid, sort: L.ArrowUpDown, filter_list: L.ListFilter, task_alt: L.CircleCheck, block: L.Ban, restart_alt: L.RotateCcw, archive: L.Archive, inbox: L.Inbox,
};
const FILLABLE = new Set(['favorite', 'shield', 'verified_user']);
export function Icon({ name, fill, className = '', size = 22 }: { name: string; fill?: boolean; className?: string; size?: number }) {
  const C = MAP[name] || L.Circle;
  return <C aria-hidden="true" focusable="false" size={size} strokeWidth={fill && !FILLABLE.has(name) ? 2.75 : 2} fill={fill && FILLABLE.has(name) ? 'currentColor' : 'none'} className={`inline-block shrink-0 ${className}`} />;
}
export function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] border-[1.5px] border-ink bg-lemon pop" style={{ boxShadow: '2px 2px 0 var(--color-pink)' }}><Icon name="favorite" fill className="text-pink" size={20} /></span>
      <span className="wordmark text-[17px] leading-none text-ink" style={{ textShadow: '2px 2px 0 var(--color-lemon)' }}>Loud Lemons</span>
    </span>
  );
}
export function Spinner({ label }: { label?: string }) {
  return <div role="status" className="flex items-center justify-center gap-3 py-10 text-muted"><span className="h-5 w-5 animate-spin rounded-full border-2 border-ink border-t-transparent" /><span className="text-sm">{label || 'Loading...'}</span></div>;
}
export function Notice({ kind, children, className = '' }: { kind?: 'err' | 'ok' | ''; children: ReactNode; className?: string }) {
  return <div role={kind === 'err' ? 'alert' : 'status'} className={`notice ${kind || ''} ${className}`}><Icon name={kind === 'err' ? 'error' : kind === 'ok' ? 'check_circle' : 'info'} className="mt-[1px] shrink-0" size={20} /><div className="min-w-0 flex-1 break-words">{children}</div></div>;
}
export function Empty({ icon, title, children, action }: { icon: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="card-soft flex flex-col items-center gap-3 px-6 py-12 text-center"><span className="grid h-14 w-14 place-items-center rounded-full bg-lemon-soft"><Icon name={icon} size={28} /></span><h3 className="display text-xl">{title}</h3>{children && <p className="max-w-md text-sm text-muted">{children}</p>}{action}</div>;
}
/* ---------- tiny toast system ---------- */
type T = { id: number; text: string; kind: 'ok' | 'err' };
let tid = 0; const listeners = new Set<(t: T) => void>();
export const toast = (text: string, kind: 'ok' | 'err' = 'ok') => listeners.forEach((f) => f({ id: ++tid, text, kind }));
export function Toasts() {
  const [list, set] = useState<T[]>([]);
  useEffect(() => { const f = (t: T) => { set((l) => [...l, t]); setTimeout(() => set((l) => l.filter((x) => x.id !== t.id)), 3800); }; listeners.add(f); return () => { listeners.delete(f); }; }, []);
  return <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4" aria-live="polite">{list.map((t) => <div key={t.id} className={`rise pointer-events-auto flex max-w-md items-center gap-2 rounded-full border-[1.5px] border-ink px-4 py-2.5 text-sm font-semibold pop ${t.kind === 'ok' ? 'bg-lemon' : 'bg-err-soft text-err'}`}><Icon name={t.kind === 'ok' ? 'check_circle' : 'error'} size={18} />{t.text}</div>)}</div>;
}
/* confirm dialog */
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { window.removeEventListener('keydown', k); document.body.style.overflow = o; }; }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-ink/60 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`rise card max-h-[92vh] w-full overflow-auto rounded-b-none p-5 sm:rounded-b-[16px] sm:p-6 ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'}`}>
        <div className="mb-4 flex items-start justify-between gap-3"><h2 className="display text-2xl">{title}</h2><button className="btn btn-sm btn-ghost -mr-2" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        {children}
      </div>
    </div>
  );
}

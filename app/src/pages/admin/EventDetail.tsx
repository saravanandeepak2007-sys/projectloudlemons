import { useCallback, useEffect, useMemo, useState } from 'react';
import { type EventAdmin, type GalleryItem, type Wish } from '../../lib/api';
import { Empty, Icon, Modal, Notice, Spinner, toast } from '../../components/ui';
import { b64ToBytes, bytes, date, safeName, saveBlob, when } from '../../lib/format';
import { makeZip } from '../../lib/zip';
import { go, href, linkTo } from '../../lib/router';
import { EventForm, formPayload, fromEvent } from './EventForm';
import { Bar, Confirm, CopyRow, KeyModal, StatusChip, guestLink, qrDataUrl, useAdminCall } from './shared';

const TABS = [['share', 'Share', 'qr_code_2'], ['photos', 'Photos', 'photo_library'], ['wishes', 'Wishes', 'chat'], ['settings', 'Settings', 'settings']] as const;

export function EventDetail({ id, tab }: { id: string; tab: string }) {
  const adm = useAdminCall(); const [ev, setEv] = useState<EventAdmin | null>(null); const [err, setErr] = useState(''); const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    const r = await adm<{ events: EventAdmin[] }>('listEvents'); setLoading(false);
    if (!r.ok) return setErr(r.error);
    const f = r.events.find((e) => e.eventId === id); if (!f) setErr('This wedding was not found. It may have been deleted.'); else { setEv(f); setErr(''); }
  }, [adm, id]);
  useEffect(() => { load(); }, [load]);
  const t = TABS.some((x) => x[0] === tab) ? tab : 'share';
  if (loading) return <Spinner />;
  if (!ev) return <div className="mx-auto max-w-xl"><Empty icon="search_off" title="Wedding not found" action={<a className="btn btn-lemon" href={href('/admin')}>Back to all weddings</a>}>{err}</Empty></div>;
  return (
    <div className="space-y-6">
      <a href={href('/admin')} className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink"><Icon name="arrow_back" size={16} />All weddings</a>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0"><div className="mb-2 flex flex-wrap items-center gap-2"><StatusChip status={ev.status} /><span className="mono text-muted">{date(ev.eventDate)}</span></div><h1 className="display break-words text-4xl md:text-5xl" data-testid="event-title">{ev.coupleNames}</h1><p className="text-muted">{ev.title}</p></div>
        <div className="grid w-full max-w-xs grid-cols-3 gap-2 text-center sm:w-auto"><Mini l="Photos" v={`${ev.uploads}/${ev.uploadLimit}`} /><Mini l="Wishes" v={String(ev.wishes)} /><Mini l="Size" v={bytes(ev.bytes)} /></div>
      </div>
      <nav aria-label="Wedding sections" className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto border-b-[1.5px] border-ink px-4 md:mx-0 md:px-0">
        {TABS.map(([k, l, ic]) => <a key={k} href={href(`/admin/e/${id}?tab=${k}`)} aria-current={t === k ? 'page' : undefined} className={`flex h-12 shrink-0 items-center gap-2 border-b-[3px] px-4 text-sm font-semibold ${t === k ? 'border-pink text-ink' : 'border-transparent text-muted hover:text-ink'}`}><Icon name={ic} size={18} />{l}</a>)}
      </nav>
      {t === 'share' && <ShareTab ev={ev} reload={load} />}
      {t === 'photos' && <PhotosTab ev={ev} reload={load} />}
      {t === 'wishes' && <WishesTab ev={ev} />}
      {t === 'settings' && <SettingsTab ev={ev} reload={load} />}
    </div>
  );
}
const Mini = ({ l, v }: { l: string; v: string }) => <div className="card-soft px-3 py-2"><div className="display text-xl">{v}</div><div className="mono text-muted">{l}</div></div>;

/* ============================ SHARE ============================ */
function ShareTab({ ev, reload }: { ev: EventAdmin; reload: () => void }) {
  const adm = useAdminCall(); const link = guestLink(ev.eventId); const qr = useMemo(() => qrDataUrl(link), [link]);
  const [busy, setBusy] = useState(false); const [reissue, setReissue] = useState(false); const [key, setKey] = useState('');
  async function setStatus(status: string) { setBusy(true); const r = await adm('setStatus', { eventId: ev.eventId, status }); setBusy(false); if (r.ok) { toast(status === 'open' ? 'Wedding is open for uploads' : status === 'closed' ? 'Wedding closed. Guests cannot upload.' : 'Wedding archived'); reload(); } else toast(r.error, 'err'); }
  async function doReissue() { setBusy(true); const r = await adm<{ galleryKey: string }>('reissueGalleryKey', { eventId: ev.eventId }); setBusy(false); setReissue(false); if (r.ok) setKey(r.galleryKey); else toast(r.error, 'err'); }
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_1fr]">
      <style>{`.print-card{display:none}@media print{body *{visibility:hidden!important}.print-card,.print-card *{visibility:visible!important}.print-card{display:flex!important;flex-direction:column;align-items:center;justify-content:center;position:fixed;inset:0;background:#fff;text-align:center;font-family:Poppins,sans-serif}}`}</style>
      <div className="card p-5">
        <h2 className="display text-2xl">Guest QR code</h2><p className="mt-1 text-sm text-muted">Print it for the tables. Guests scan it and land on the upload page for this wedding only.</p>
        <div className="mt-4 grid place-items-center rounded-xl border-[1.5px] border-ink bg-white p-3">{qr ? <img src={qr} alt={`QR code for the ${ev.coupleNames} guest link`} className="h-auto w-full max-w-[300px]" style={{ imageRendering: 'pixelated' }} data-testid="qr" /> : <Notice kind="err">Could not draw the QR code.</Notice>}</div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <a className={`btn btn-lemon ${qr ? '' : 'pointer-events-none opacity-40'}`} href={qr || undefined} download={safeName(ev.coupleNames, 'wedding') + '-qr.png'}><Icon name="download" size={18} />PNG</a>
          <button className="btn" onClick={() => window.print()} disabled={!qr}><Icon name="print" size={18} />Table card</button>
        </div>
      </div>
      <div className="space-y-5">
        <div className="card p-5 space-y-4"><h2 className="display text-2xl">Links</h2><CopyRow id="guest-link" label="Guest upload link" value={link} />
          <div className="rounded-xl bg-lemon-soft p-4 text-sm"><div className="flex items-start gap-3"><Icon name="key" size={20} className="mt-0.5" /><div><b>Couple&rsquo;s private link</b><p className="mt-1 text-ink-2">For safety the secret key is shown only once, when the wedding is created. {ev.coupleEmail ? 'The couple can also sign in with their Google account.' : 'Add the couple\'s Google email in Settings so they can sign in instead.'} Lost it? Make a new link: the old one stops working immediately.</p><button className="btn btn-sm mt-3" onClick={() => setReissue(true)}><Icon name="refresh" size={16} />Make a new link</button></div></div></div></div>
        <div className="card p-5"><h2 className="display text-2xl">Couple access</h2>
          <dl className="mt-3 space-y-2 text-sm"><div className="flex flex-wrap justify-between gap-2"><dt className="text-muted">Google account</dt><dd className="font-semibold break-all">{ev.coupleEmail || 'Not set'}</dd></div><div className="flex flex-wrap justify-between gap-2"><dt className="text-muted">Drive folder</dt><dd>{ev.coupleEmail ? (ev.shared ? <span className="chip chip-ok"><Icon name="check_circle" size={13} />Shared view-only</span> : <span className="chip chip-err">Sharing failed. Check the email.</span>) : <span className="chip">Private</span>}</dd></div></dl></div>
        <div className="card p-5"><h2 className="display text-2xl">Uploads</h2><p className="mt-1 text-sm text-muted">Photos {ev.uploads} of {ev.uploadLimit} used. Last upload day: {date(ev.expiresAt)}.</p><div className="mt-3"><Bar value={ev.uploads} max={ev.uploadLimit} label="Photo limit used" /></div>
          <div className="mt-4 flex flex-wrap gap-2">
            {ev.status !== 'open' && <button className="btn btn-sm btn-pink" disabled={busy} onClick={() => setStatus('open')}><Icon name="play_arrow" size={16} />Open for uploads</button>}
            {ev.status === 'open' && <button className="btn btn-sm" disabled={busy} onClick={() => setStatus('closed')}><Icon name="pause" size={16} />Close uploads</button>}
            {ev.status !== 'archived' && <button className="btn btn-sm" disabled={busy} onClick={() => setStatus('archived')}><Icon name="archive" size={16} />Archive</button>}
          </div></div>
      </div>
      <div className="print-card" aria-hidden="true"><div style={{ fontWeight: 800, fontStyle: 'italic', fontSize: 44, lineHeight: 1.1 }}>{ev.coupleNames}</div><div style={{ margin: '12px 0 28px', fontSize: 20 }}>{date(ev.eventDate)}</div>{qr && <img src={qr} alt="" style={{ width: 380, height: 380, imageRendering: 'pixelated' }} />}<div style={{ marginTop: 28, fontWeight: 700, fontSize: 28 }}>Scan to share your photos and wishes</div><div style={{ marginTop: 8, fontSize: 16 }}>No app needed. Just point your phone camera at the code.</div></div>
      <Confirm open={reissue} onClose={() => setReissue(false)} onYes={doReissue} busy={busy} title="Make a new couple link?" yes="Make new link">The current secret link will stop working right away. You will see the new one once. Anyone who has the old link loses access.</Confirm>
      <KeyModal open={!!key} title="New couple link" eventId={ev.eventId} galleryKey={key} onClose={() => setKey('')} />
    </div>
  );
}

/* ============================ PHOTOS ============================ */
function PhotosTab({ ev, reload }: { ev: EventAdmin; reload: () => void }) {
  const adm = useAdminCall(); const [page, setPage] = useState(1); const [items, setItems] = useState<GalleryItem[]>([]); const [total, setTotal] = useState(0); const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true); const [err, setErr] = useState('');
  const [view, setView] = useState<GalleryItem | null>(null); const [big, setBig] = useState(''); const [bigErr, setBigErr] = useState(''); const [del, setDel] = useState<GalleryItem | null>(null); const [busy, setBusy] = useState(false);
  const [photoDl, setPhotoDl] = useState<string | null>(null);
  const [allDl, setAllDl] = useState<{ running: boolean; done: number; total: number; error: string; failed: string[] }>({ running: false, done: 0, total: 0, error: '', failed: [] });
  const load = useCallback(async (p: number) => {
    setLoading(true); const r = await adm<{ items: GalleryItem[]; total: number; hasMore: boolean }>('gallery', { eventId: ev.eventId, page: p }); setLoading(false);
    if (!r.ok) return setErr(r.error); setErr(''); setItems(r.items); setTotal(r.total); setMore(r.hasMore);
    if (!r.items.length && p > 1) setPage(p - 1);
  }, [adm, ev.eventId]);
  useEffect(() => { load(page); }, [load, page]);
  async function open(it: GalleryItem) { setView(it); setBig(''); setBigErr(''); const r = await adm<{ data: string }>('photo', { eventId: ev.eventId, uploadId: it.uploadId }); if (r.ok) setBig('data:image/jpeg;base64,' + r.data); else setBigErr(r.error); }
  async function remove() { if (!del) return; setBusy(true); const r = await adm('deletePhoto', { eventId: ev.eventId, uploadId: del.uploadId }); setBusy(false); if (r.ok) { toast('Photo deleted'); setDel(null); setView(null); load(page); reload(); } else { toast(r.error, 'err'); setDel(null); } }
  async function downloadOne(it: GalleryItem) {
    setPhotoDl(it.uploadId);
    try {
      const r = await adm<{ data: string; name: string }>('photo', { eventId: ev.eventId, uploadId: it.uploadId });
      if (!r.ok) { toast(r.error, 'err'); return; }
      saveBlob(safeName(r.name || it.name, 'photo'), new Blob([b64ToBytes(r.data) as BlobPart], { type: 'image/jpeg' }));
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Download failed. Please try again.', 'err');
    } finally { setPhotoDl(null); }
  }
  async function downloadAll() {
    setAllDl({ running: true, done: 0, total: 0, error: '', failed: [] });
    try {
      const all: Pick<GalleryItem, 'uploadId' | 'name'>[] = [];
      let p = 1, totalCount = 0;
      for (;;) {
        const r = await adm<{ items: GalleryItem[]; total: number; hasMore: boolean }>('gallery', { eventId: ev.eventId, page: p });
        if (!r.ok) { setAllDl({ running: false, done: 0, total: totalCount, error: r.error, failed: [] }); return; }
        totalCount = r.total;
        all.push(...r.items.map(({ uploadId, name }) => ({ uploadId, name })));
        setAllDl((s) => ({ ...s, total: totalCount }));
        if (!r.hasMore) break;
        p++;
      }
      const failed: string[] = [];
      for (let start = 0; start < all.length; start += 25) {
        const chunk = all.slice(start, start + 25);
        const files: ({ name: string; data: Uint8Array } | null)[] = new Array(chunk.length).fill(null);
        let next = 0;
        const worker = async () => {
          while (next < chunk.length) {
            const i = next++;
            const item = chunk[i];
            const r = await adm<{ data: string; name: string }>('photo', { eventId: ev.eventId, uploadId: item.uploadId });
            if (r.ok) files[i] = { name: safeName(r.name || item.name, 'photo'), data: b64ToBytes(r.data) };
            else failed.push(item.name || item.uploadId);
            setAllDl((s) => ({ ...s, done: s.done + 1, failed: failed.slice() }));
          }
        };
        await Promise.all([worker(), worker()]);
        const used = new Set<string>();
        const zipped = files.filter((f): f is { name: string; data: Uint8Array } => !!f).map((f) => {
          const dot = f.name.lastIndexOf('.');
          const stem = dot > 0 ? f.name.slice(0, dot) : f.name;
          const ext = dot > 0 ? f.name.slice(dot) : '';
          let name = f.name, suffix = 2;
          while (used.has(name.toLowerCase())) name = `${stem}-${suffix++}${ext}`;
          used.add(name.toLowerCase());
          return { ...f, name };
        });
        if (zipped.length) saveBlob(`${safeName(ev.coupleNames, 'wedding')}-photos-part-${Math.floor(start / 25) + 1}.zip`, makeZip(zipped));
        if (start + 25 < all.length) await new Promise((resolve) => setTimeout(resolve, 400));
      }
      setAllDl((s) => ({ ...s, running: false, failed: failed.slice(), error: failed.length ? `${failed.length} photo${failed.length === 1 ? '' : 's'} could not be downloaded.` : '' }));
      if (!failed.length) toast('All photos downloaded');
    } catch (e) {
      setAllDl((s) => ({ ...s, running: false, error: e instanceof Error ? e.message : 'Download failed. Please try again.' }));
    }
  }
  const pages = Math.max(1, Math.ceil(total / 12));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted"><b className="text-ink">{total}</b> photo{total === 1 ? '' : 's'} &middot; {bytes(ev.bytes)}</p><button className="btn btn-sm btn-pink" onClick={downloadAll} disabled={allDl.running || photoDl !== null || total === 0}><Icon name="download" size={16} />{allDl.running ? `Downloading ${allDl.done} of ${allDl.total || total}...` : 'Download all'}</button></div>
      {allDl.running && <p className="text-sm text-muted" role="status">Photos are saved in ZIP files of up to 25. Keep this page open until the download finishes.</p>}
      {allDl.error && <Notice kind="err">{allDl.error}{allDl.failed.length > 0 ? ` Failed: ${allDl.failed.slice(0, 5).join(', ')}${allDl.failed.length > 5 ? ', ...' : ''}` : ''}</Notice>}
      {err && <Notice kind="err">{err}</Notice>}
      {loading && !items.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="sk aspect-square" />)}</div>
        : !items.length ? <Empty icon="photo_library" title="No photos yet">Photos appear here as soon as guests upload them.</Empty>
        : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="photo-grid">{items.map((it) => (
          <figure key={it.uploadId} className="card-soft group overflow-hidden"><button className="block aspect-square w-full bg-cream-2" onClick={() => open(it)} aria-label={`Open photo from ${it.guestName || 'a guest'}`}>{it.thumb ? <img src={'data:image/jpeg;base64,' + it.thumb} alt="" className="h-full w-full object-cover transition-transform group-hover:scale-[1.03]" /> : <span className="grid h-full place-items-center text-muted"><Icon name="image" size={32} /></span>}</button>
            <figcaption className="flex items-center justify-between gap-2 px-3 py-2"><div className="min-w-0"><div className="truncate text-xs font-semibold">{it.guestName || 'Guest'}</div><div className="mono truncate text-muted">{bytes(it.bytes)}</div></div><div className="flex shrink-0"><button className="btn btn-sm btn-ghost !px-2" onClick={() => downloadOne(it)} disabled={photoDl !== null || allDl.running} aria-label={`Download photo from ${it.guestName || 'a guest'}`}><Icon name="download" size={16} /></button><button className="btn btn-sm btn-ghost !px-2" onClick={() => setDel(it)} aria-label="Delete photo"><Icon name="delete" size={16} /></button></div></figcaption></figure>))}</div>}
      {total > 12 && <div className="flex items-center justify-center gap-3"><button className="btn btn-sm" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}><Icon name="chevron_left" size={16} />Previous</button><span className="mono">Page {page} of {pages}</span><button className="btn btn-sm" disabled={!more || loading} onClick={() => setPage(page + 1)}>Next<Icon name="chevron_right" size={16} /></button></div>}
      <Modal open={!!view} onClose={() => setView(null)} title={view?.name && view.name !== 'recovered' ? view.name : 'Photo'} wide>
        {view && <><div className="grid min-h-[200px] place-items-center overflow-hidden rounded-xl border border-line bg-cream-2">{big ? <img src={big} alt={`Photo from ${view.guestName || 'a guest'}`} className="max-h-[60vh] w-auto max-w-full" /> : bigErr ? <Notice kind="err">{bigErr}</Notice> : view.thumb ? <div className="relative"><img src={'data:image/jpeg;base64,' + view.thumb} alt="" className="max-h-[50vh] opacity-60 blur-[1px]" /><div className="absolute inset-0 grid place-items-center"><Spinner label="Loading full photo..." /></div></div> : <Spinner />}</div>
          <p className="mono mt-3 text-muted">From {view.guestName || 'a guest'} &middot; {when(view.uploadedAt)} &middot; {bytes(view.bytes)}</p>
          <div className="mt-4 flex flex-wrap justify-end gap-2"><button className="btn btn-danger" onClick={() => setDel(view)}><Icon name="delete" size={18} />Delete</button><button className="btn btn-lemon" disabled={!big} onClick={() => saveBlob(safeName(view.name, 'photo').replace(/\.jpe?g$/i, '') + '.jpg', new Blob([b64ToBytes(big.split(',')[1]) as BlobPart], { type: 'image/jpeg' }))}><Icon name="download" size={18} />Download</button></div></>}
      </Modal>
      <Confirm open={!!del} onClose={() => setDel(null)} onYes={remove} busy={busy} danger title="Delete this photo?" yes="Delete photo">The photo (and its thumbnail) moves to the Google Drive bin and disappears from the gallery. The couple will no longer see it.</Confirm>
    </div>
  );
}

/* ============================ WISHES ============================ */
function WishesTab({ ev }: { ev: EventAdmin }) {
  const adm = useAdminCall(); const [w, setW] = useState<Wish[] | null>(null); const [err, setErr] = useState('');
  useEffect(() => { (async () => { const r = await adm<{ wishes: Wish[] }>('wishes', { eventId: ev.eventId }); if (r.ok) setW(r.wishes.slice().reverse()); else setErr(r.error); })(); }, [adm, ev.eventId]);
  async function csv() { const r = await adm<{ csv: string }>('exportWishes', { eventId: ev.eventId }); if (r.ok) saveBlob(safeName(ev.coupleNames, 'wedding') + '-wishes.csv', new Blob(['﻿' + r.csv], { type: 'text/csv;charset=utf-8' })); else toast(r.error, 'err'); }
  if (err) return <Notice kind="err">{err}</Notice>; if (!w) return <Spinner />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted"><b className="text-ink">{w.length}</b> wish{w.length === 1 ? '' : 'es'}</p><button className="btn btn-sm" onClick={csv} disabled={!w.length}><Icon name="table_view" size={16} />Download CSV</button></div>
      {!w.length ? <Empty icon="chat" title="No wishes yet">Guests can leave a message when they upload photos.</Empty> :
        <ul className="grid gap-3 md:grid-cols-2" data-testid="wish-list">{w.map((x, i) => <li key={i} className="card-soft p-4"><p className="whitespace-pre-wrap break-words">{x.message}</p><div className="mono mt-3 flex justify-between gap-2 text-muted"><span className="font-semibold text-ink"><Icon name="favorite" size={12} fill className="mr-1 text-pink" />{x.guestName}</span><span>{when(x.createdAt)}</span></div></li>)}</ul>}
    </div>
  );
}

/* ============================ SETTINGS ============================ */
function SettingsTab({ ev, reload }: { ev: EventAdmin; reload: () => void }) {
  const adm = useAdminCall(); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [delOpen, setDelOpen] = useState(false); const [typed, setTyped] = useState('');
  async function remove() { setBusy(true); const r = await adm('deleteEvent', { eventId: ev.eventId, confirm: typed.trim() }); setBusy(false); if (r.ok) { toast('Wedding deleted'); go('/admin'); } else toast(r.error, 'err'); }
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="card p-5 md:p-7"><h2 className="display mb-4 text-2xl">Wedding details</h2>
        <EventForm key={ev.updatedKey} initial={fromEvent(ev)} existingEmail={ev.coupleEmail} submitLabel="Save changes" busy={busy} serverError={err} onSubmit={async (v) => {
          setBusy(true); setErr(''); const r = await adm('updateEvent', { eventId: ev.eventId, ...formPayload(v, ev.coupleEmail) }); setBusy(false);
          if (r.ok) { toast('Saved'); reload(); } else setErr(r.error);
        }} /></div>
      <div className="rounded-2xl border-[1.5px] border-err bg-err-soft/40 p-5 md:p-7"><h2 className="display text-2xl text-err">Danger zone</h2><p className="mt-1 text-sm text-ink-2">Deleting a wedding stops its link and moves its Drive folders to the Drive bin (recoverable for about 30 days).</p><button className="btn btn-danger mt-4" onClick={() => { setTyped(''); setDelOpen(true); }}><Icon name="delete" size={18} />Delete this wedding</button></div>
      <Modal open={delOpen} onClose={() => setDelOpen(false)} title="Delete wedding?">
        <p className="text-sm text-ink-2">To confirm, type this wedding&rsquo;s id exactly:</p><p className="mono my-2 select-all break-all rounded bg-cream-2 p-2" data-testid="del-id">{ev.eventId}</p>
        <input className="field mono" aria-label="Type the wedding id" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        <div className="mt-5 flex justify-end gap-2"><button className="btn" onClick={() => setDelOpen(false)}>Cancel</button><button className="btn btn-danger" disabled={busy || typed.trim() !== ev.eventId} onClick={remove}>{busy ? 'Deleting...' : 'Delete forever'}</button></div>
      </Modal>
    </div>
  );
}
declare module '../../lib/api' { interface EventAdmin { updatedKey?: string } }

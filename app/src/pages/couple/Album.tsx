import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Page } from '../../components/Shell';
import { Empty, Icon, Notice, Spinner, toast } from '../../components/ui';
import { Lightbox } from '../../components/Lightbox';
import { date as fmtDate, saveBlob, when } from '../../lib/format';
import { go, href } from '../../lib/router';
import { q, fetchFull, fetchPage, fetchWishes, fileName, thumbSrc, csvCell, type Access, type AlbumEvent, type Item } from './util';
import { useDownloader } from './useDownloader';
import { setSession } from '../../lib/auth';

type Wish = { guestName: string; message: string; createdAt: string };

function Skeletons({ n = 8 }: { n?: number }) { return <>{Array.from({ length: n }, (_, i) => <div key={i} className="sk aspect-square" />)}</>; }

export function Album({ eventId, access, viaKey, canList }: { eventId: string; access: Access; viaKey: boolean; canList: boolean }) {
  const [items, setItems] = useState<Item[]>([]); const [total, setTotal] = useState(0); const [more, setMore] = useState(false); const [pageNo, setPageNo] = useState(0);
  const [ev, setEv] = useState<AlbumEvent | null>(null); const [loading, setLoading] = useState(true); const [loadingMore, setLoadingMore] = useState(false);
  const [fatal, setFatal] = useState<{ code: string; text: string } | null>(null); const [moreErr, setMoreErr] = useState('');
  const [tab, setTab] = useState<'photos' | 'wishes'>('photos'); const [wishes, setWishes] = useState<Wish[] | null>(null); const [wishErr, setWishErr] = useState('');
  const [who, setWho] = useState(''); const [lb, setLb] = useState(-1);
  const [selMode, setSelMode] = useState(false); const [sel, setSel] = useState<Set<string>>(new Set());
  const accessRef = useRef(access); accessRef.current = access;
  const label = ev?.coupleNames || 'wedding';
  const dl = useDownloader(eventId, access, label);

  const failWith = useCallback(async (code: string, error: string) => {
    if (code === 'unauthorized' && 'token' in accessRef.current) {            // wrong wedding for this account, or an expired sign-in? coupleEvents tells.
      const r = await q('coupleEvents', { token: accessRef.current.token });
      if (!r.ok && r.code === 'unauthorized') { setSession(null); return; }
      setFatal({ code: 'wrong_event', text: 'This Google account is not linked to this wedding.' }); return;
    }
    setFatal({ code, text: code === 'unauthorized' ? 'This link is not valid any more. Please ask the photographer for a new one.' : code === 'event_not_found' ? 'We could not find this wedding.' : error });
  }, []);

  const load = useCallback(async (page: number) => {
    const r = await fetchPage(eventId, accessRef.current, page);
    if (!r.ok) return r;
    setEv(r.event); setTotal(r.total); setMore(r.hasMore); setPageNo(page);
    setItems((cur) => { if (page === 1) return r.items; const seen = new Set(cur.map((i) => i.uploadId)); return cur.concat(r.items.filter((i) => !seen.has(i.uploadId))); });
    return r;
  }, [eventId]);

  useEffect(() => { let dead = false; setLoading(true); setFatal(null); setItems([]);
    (async () => { const r = await load(1); if (dead) return; setLoading(false); if (!r.ok) failWith(r.code, r.error); })();
    (async () => { const r = await fetchWishes(eventId, accessRef.current); if (dead) return; if (r.ok) setWishes(r.wishes); else setWishErr(r.error); })();
    return () => { dead = true; };
  }, [eventId, load, failWith]);

  async function loadMore() { setLoadingMore(true); setMoreErr(''); const r = await load(pageNo + 1); setLoadingMore(false); if (!r.ok) setMoreErr(r.error); }

  const guests = useMemo(() => { const m = new Map<string, number>(); items.forEach((i) => { const g = i.guestName || 'Guest'; m.set(g, (m.get(g) || 0) + 1); }); return Array.from(m.entries()).sort((a, b) => b[1] - a[1]); }, [items]);
  const shown = useMemo(() => (who ? items.filter((i) => (i.guestName || 'Guest') === who) : items), [items, who]);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const fetchOne = useCallback((it: Item) => fetchFull(eventId, accessRef.current, it.uploadId), [eventId]);
  const closeLb = useCallback(() => setLb(-1), []);

  function wishesCsv() {
    const rows = [['Guest', 'Message', 'Time'], ...(wishes || []).map((w) => [w.guestName, w.message, w.createdAt])];
    saveBlob(`${label.replace(/[^\w ]+/g, '').trim() || 'wedding'}-wishes.csv`, new Blob(['﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })); toast('Wishes saved as a spreadsheet file');
  }

  if (loading) return <Page><div className="sk mb-6 h-48" /><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"><Skeletons /></div></Page>;
  if (fatal) return (
    <Page narrow><Empty icon={fatal.code === 'wrong_event' ? 'lock' : 'error'} title={fatal.code === 'wrong_event' ? 'Not your wedding' : 'This link does not work'}
      action={<div className="flex flex-wrap justify-center gap-2">{canList && <a className="btn btn-lemon" href={href('/couple')}>My albums</a>}{fatal.code !== 'wrong_event' && !fatal.text.includes('could not find') ? <a className="btn btn-pink" href={href('/signin')}>Sign in with Google</a> : null}<button className="btn" onClick={() => go('/')}>Home</button></div>}>{fatal.text}</Empty></Page>);
  if (!ev) return null;
  const busy = dl.st.running;

  return (
    <Page>
      {/* HERO */}
      <section className="card pop relative overflow-hidden bg-lemon p-5 sm:p-8">
        <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-pink" />
        <div className="relative">
          {canList && <a href={href('/couple')} className="mono mb-3 inline-flex items-center gap-1 text-ink-2 hover:text-ink"><Icon name="arrow_back" size={14} />All albums</a>}
          <p className="mono text-ink-2">{ev.title}{ev.eventDate ? ' · ' + fmtDate(ev.eventDate) : ''}</p>
          <h1 className="display mt-1 break-words text-4xl sm:text-6xl" data-testid="album-title">{ev.coupleNames}</h1>
          <div className="mt-4 flex flex-wrap gap-2"><span className="chip"><Icon name="photo_library" size={14} />{total} photo{total === 1 ? '' : 's'}</span><span className="chip"><Icon name="favorite" size={14} />{wishes ? wishes.length : '...'} wish{wishes?.length === 1 ? '' : 'es'}</span>{viaKey && <span className="chip chip-warn"><Icon name="key" size={14} />Private link</span>}</div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button className="btn btn-pink" onClick={() => dl.all()} disabled={busy || total === 0}><Icon name="download" size={18} />Download all</button>
            {ev.folderUrl && <a className="btn bg-paper" href={ev.folderUrl} target="_blank" rel="noopener noreferrer"><Icon name="folder_shared" size={18} />Open in Google Drive<Icon name="open_in_new" size={14} /></a>}
          </div>
          <p className="mt-3 max-w-xl text-xs text-ink-2">The Drive folder opens only with the Google account the photographer shared it with. &ldquo;Download all&rdquo; works right here without Drive: keep this tab open until it finishes.</p>
        </div>
      </section>

      {/* DOWNLOAD PROGRESS */}
      {(dl.st.running || dl.st.finished || dl.st.msg) && (
        <section className="card-soft mt-5 p-4" aria-live="polite" data-testid="dl-panel">
          <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{dl.st.listing ? 'Counting photos...' : dl.st.running ? `Downloading... part ${Math.max(1, dl.st.part)} of ${dl.st.parts}` : 'Download finished'}</b>
            <div className="flex gap-2">{dl.st.running && <button className="btn btn-sm" onClick={dl.cancel}>Cancel</button>}{!dl.st.running && <button className="btn btn-sm btn-ghost" onClick={dl.dismiss} aria-label="Dismiss"><Icon name="close" size={16} /></button>}</div></div>
          {dl.st.total > 0 && <div className="mt-3"><div className="h-3 overflow-hidden rounded-full border-[1.5px] border-ink bg-cream"><div className="h-full bg-pink transition-all" style={{ width: `${Math.round((dl.st.done / dl.st.total) * 100)}%` }} /></div><p className="mono mt-1 text-muted">{dl.st.done} of {dl.st.total} photos fetched. Zip files of up to 25 photos are saved as each batch completes.</p></div>}
          {dl.st.msg && !dl.st.running && <p className="mt-2 text-sm">{dl.st.msg}</p>}
          {dl.st.failed.length > 0 && <div className="mt-3"><Notice kind="err">{dl.st.failed.length} photo{dl.st.failed.length > 1 ? 's' : ''} failed: {dl.st.failed.slice(0, 6).map((f) => fileName(f)).join(', ')}{dl.st.failed.length > 6 ? '...' : ''}</Notice>{!dl.st.running && <button className="btn btn-sm btn-lemon mt-2" onClick={dl.retry}><Icon name="refresh" size={14} />Retry failed photos</button>}</div>}
        </section>
      )}

      {/* TABS */}
      <div role="tablist" aria-label="Album sections" className="mt-8 flex gap-6 border-b-[1.5px] border-ink">
        {(['photos', 'wishes'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`-mb-[1.5px] h-12 border-b-[3px] text-sm font-bold ${tab === t ? 'border-pink text-ink' : 'border-transparent text-muted hover:text-ink'}`}>{t === 'photos' ? `Photos (${total})` : `Wishes (${wishes ? wishes.length : '...'})`}</button>)}
      </div>

      {tab === 'photos' && <section className="mt-5" aria-label="Photos">
        {items.length === 0 ? <Empty icon="photo_library" title="No photos yet">Photos appear here the moment guests upload them.</Empty> : <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="no-scrollbar -mx-4 flex min-w-0 flex-1 gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" aria-label="Filter by guest">
              <button className="chip shrink-0" {...(!who ? { style: { background: '#121212', color: '#fffdf4' } } : {})} onClick={() => setWho('')} aria-pressed={!who}>Everyone</button>
              {guests.map(([g, n]) => <button key={g} className="chip shrink-0" {...(who === g ? { style: { background: '#121212', color: '#fffdf4' } } : {})} onClick={() => setWho(who === g ? '' : g)} aria-pressed={who === g}>{g}<span className="mono opacity-70">{n}</span></button>)}
            </div>
            <button className={`btn btn-sm self-start ${selMode ? 'btn-lemon' : ''}`} onClick={() => { setSelMode((v) => !v); setSel(new Set()); }} aria-pressed={selMode}><Icon name="task_alt" size={16} />{selMode ? 'Done selecting' : 'Select'}</button>
          </div>
          {selMode && <div className="card-soft sticky top-[68px] z-20 mt-3 flex flex-wrap items-center justify-between gap-2 bg-lemon-soft p-3"><span className="text-sm font-semibold">{sel.size} selected</span>
            <div className="flex gap-2"><button className="btn btn-sm" onClick={() => setSel(new Set(shown.map((i) => i.uploadId)))}>Select shown</button><button className="btn btn-sm btn-pink" disabled={!sel.size || busy} onClick={() => { const list = items.filter((i) => sel.has(i.uploadId)); dl.some(list); }}><Icon name="download" size={14} />Download selected</button></div></div>}
          {shown.length === 0 ? <p className="mt-6 text-sm text-muted">No loaded photos from this guest yet. Load more below.</p> :
            <ul className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5" data-testid="grid">
              {shown.map((it, i) => { const on = sel.has(it.uploadId); return (
                <li key={it.uploadId} className="group relative aspect-square overflow-hidden rounded-xl border-[1.5px] border-ink bg-cream-2">
                  <button className="block h-full w-full" onClick={() => (selMode ? toggle(it.uploadId) : setLb(i))} aria-label={selMode ? `${on ? 'Unselect' : 'Select'} photo by ${it.guestName || 'guest'}` : `Open photo by ${it.guestName || 'guest'}`} aria-pressed={selMode ? on : undefined}>
                    {it.thumb ? <img src={thumbSrc(it.thumb)} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" /> : <span className="grid h-full w-full place-items-center text-muted"><Icon name="image" size={32} /></span>}
                    <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-ink/80 to-transparent px-2 pb-1.5 pt-6 text-left text-xs font-semibold text-white">{it.guestName || 'Guest'}</span>
                  </button>
                  {selMode && <span className={`pointer-events-none absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full border-[1.5px] border-ink ${on ? 'bg-pink text-white' : 'bg-paper/90'}`}>{on && <Icon name="check" size={16} />}</span>}
                </li>); })}
            </ul>}
          <div className="mt-6 flex flex-col items-center gap-3">
            {moreErr && <Notice kind="err">{moreErr}</Notice>}
            {loadingMore && <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-4"><Skeletons n={4} /></div>}
            {more && !loadingMore && <button className="btn btn-lemon" onClick={loadMore}>Load more photos<span className="mono">({items.length} of {total})</span></button>}
            {!more && items.length > 0 && <p className="mono text-muted">That is every photo ({total}).</p>}
          </div>
        </>}
      </section>}

      {tab === 'wishes' && <section className="mt-5" aria-label="Wishes">
        {wishes === null && !wishErr && <Spinner label="Loading wishes..." />}
        {wishErr && <Notice kind="err">{wishErr}</Notice>}
        {wishes && wishes.length === 0 && <Empty icon="favorite" title="No wishes yet">Messages from your guests will show up here.</Empty>}
        {wishes && wishes.length > 0 && <>
          <div className="mb-4 flex justify-end"><button className="btn btn-sm" onClick={wishesCsv}><Icon name="table_view" size={16} />Download wishes (CSV)</button></div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="wishes">{wishes.map((w, i) => <li key={i} className="card-soft flex flex-col gap-3 bg-paper p-4"><p className="whitespace-pre-wrap break-words text-[15px]">{w.message}</p><div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3"><span className="flex min-w-0 items-center gap-2 text-sm font-bold"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-pink text-xs text-white">{(w.guestName || '?').slice(0, 1).toUpperCase()}</span><span className="truncate">{w.guestName}</span></span><span className="mono shrink-0 text-muted">{when(w.createdAt)}</span></div></li>)}</ul>
        </>}
      </section>}

      {lb >= 0 && <Lightbox items={shown} index={Math.min(lb, shown.length - 1)} onIndex={setLb} onClose={closeLb} fetchFull={fetchOne} fileName={fileName} thumbSrc={thumbSrc} />}
    </Page>
  );
}

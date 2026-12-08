import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Icon, Logo, Notice, Spinner } from '../components/ui';
import { date } from '../lib/format';
import { LL } from '../lib/api';
import { initEndpoint, endpointProblem } from '../lib/api';
import type { Uploader, UploaderSnapshot } from '../lib/ll';

const STATE_TEXT: Record<string, string> = {
  event_closed: 'This event is not accepting photos any more.',
  event_expired: 'This event has ended, so uploads are closed.',
  disabled: 'Uploads are paused for a moment. Please try again a little later.',
  event_not_found: 'We could not find this event. Please scan the QR code again.',
};
interface Ev { eventId: string; title: string; coupleNames: string; eventDate: string; accepting: boolean; state: string }
type Stage = { k: 'loading' } | { k: 'error'; msg: string; retry?: boolean } | { k: 'ready'; ev: Ev };

const lsGet = (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const EMPTY: UploaderSnapshot = { items: [], doneItems: [], total: 0, done: 0, queued: 0, sending: 0, failed: 0, percent: 0, offline: false, persistent: true };

export function Guest({ eventId }: { eventId: string }) {
  const id = eventId.toLowerCase();
  const [stage, setStage] = useState<Stage>({ k: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  const [snap, setSnap] = useState<UploaderSnapshot>(EMPTY);
  const [online, setOnline] = useState(typeof navigator === 'undefined' || navigator.onLine !== false);
  const [name, setName] = useState(() => lsGet('ll_guest_name'));
  const [msg, setMsg] = useState(''); const [website, setWebsite] = useState('');
  const [note, setNote] = useState<{ kind: '' | 'err' | 'ok'; text: string } | null>(null);
  const [prep, setPrep] = useState(''); const [preparing, setPreparing] = useState(false);
  const [wishNote, setWishNote] = useState(''); const [drag, setDrag] = useState(false);
  const up = useRef<Uploader | null>(null); const thumbs = useRef<Record<string, string>>({});
  const fileInput = useRef<HTMLInputElement>(null); const nameInput = useRef<HTMLInputElement>(null);

  const knownFps = useCallback((): string[] => { try { return JSON.parse(lsGet('ll_fp_' + id) || '[]'); } catch { return []; } }, [id]);

  /* ---- load the event, then start the uploader ---- */
  useEffect(() => {
    let dead = false; let u: Uploader | null = null;
    setStage({ k: 'loading' });
    if (!/^[a-f0-9]{20}$/.test(id)) { setStage({ k: 'error', msg: 'This link is not complete. Please scan the wedding QR code again.' }); return; }
    initEndpoint(); if (endpointProblem()) { setStage({ k: 'error', msg: endpointProblem() }); return; }
    LL().api.refreshSession(id).then((r) => {
      if (dead) return;
      if (r.kind === 'network' || r.kind === 'timeout' || r.kind === 'non_json') return setStage({ k: 'error', msg: 'We could not reach the server. Check your internet connection and try again.', retry: true });
      if (r.kind === 'server_code') {
        const c = r.json?.code;
        if (c === 'rate_limited') return setStage({ k: 'error', msg: 'Lots of guests are joining right now. Please wait a few seconds and try again.', retry: true });
        return setStage({ k: 'error', msg: STATE_TEXT[c] || r.json?.error || 'Something went wrong.' });
      }
      const ev: Ev = r.json.event; document.title = ev.coupleNames + ' | Share your photos';
      u = LL().createUploader({ eventId: id, onChange: (s) => { if (!dead) setSnap(s); },
        isKnownFp: (fp) => knownFps().indexOf(fp) >= 0,
        markFp: (fp) => { const l = knownFps(); l.push(fp); lsSet('ll_fp_' + id, JSON.stringify(l.slice(-400))); } });
      up.current = u; setStage({ k: 'ready', ev });
      u.resume().then((n) => { if (!dead && n) setNote({ kind: 'ok', text: `Continuing ${n} item${n === 1 ? '' : 's'} from your last visit...` }); });
      setSnap(u.snapshot());
    });
    return () => { dead = true; if (u) u.stop(); up.current = null; };
  }, [id, reloadKey, knownFps]);

  /* ---- online / offline, leave-page warning ---- */
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false); window.addEventListener('online', on); window.addEventListener('offline', off); return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); }; }, []);
  const busy = snap.queued + snap.sending > 0;
  useEffect(() => { if (!busy) return; const f = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; }; window.addEventListener('beforeunload', f); return () => window.removeEventListener('beforeunload', f); }, [busy]);

  const cleanName = () => name.replace(/\s+/g, ' ').trim();
  const accepting = stage.k === 'ready' && stage.ev.accepting;

  const needName = () => { setNote({ kind: 'err', text: 'Please type your name first, then choose your photos.' }); nameInput.current?.focus(); };
  const noPhotoSelected = useCallback(() => setNote({ kind: 'err', text: 'No photo was added. Please try again and confirm the photo in your picker.' }), []);
  useEffect(() => {
    const input = fileInput.current;
    if (!input) return;
    input.addEventListener('cancel', noPhotoSelected);
    return () => input.removeEventListener('cancel', noPhotoSelected);
  }, [noPhotoSelected]);
  const choose = () => { if (!cleanName()) return needName(); setNote(null); fileInput.current?.click(); };

  async function addFiles(list: File[]) {
    if (!list.length) return noPhotoSelected();
    const u = up.current;
    if (!u) { setNote({ kind: 'err', text: 'The upload session is not ready yet. Please wait a moment and try again.' }); return; }
    if (!cleanName()) return needName();
    const nm = cleanName(); lsSet('ll_guest_name', nm); setNote(null);
    const bad: string[] = []; let queued = 0, skipped = 0; setPreparing(true);
    for (let i = 0; i < list.length; i++) {
      const f = list[i]; setPrep(`Preparing photo ${i + 1} of ${list.length}...`);
      try { const p = await LL().prepImage(f); const ids = await u.add([p], nm); if (ids.length) { queued++; thumbs.current[ids[0]] = 'data:image/jpeg;base64,' + p.thumb; } else skipped++; }
      catch (e: any) { bad.push((f.name || 'photo') + ' - ' + (e?.message || 'cannot be used')); }
    }
    setPreparing(false);
    setPrep([queued ? `${queued} photo${queued === 1 ? '' : 's'} added. ` : '', skipped ? `${skipped} already uploaded earlier (skipped). ` : '', bad.length ? `${bad.length} could not be used: ${bad.slice(0, 3).join('; ')}` : ''].join(''));
  }
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); if (!accepting) return; addFiles(Array.from(e.dataTransfer?.files || []).filter((f) => !f.type || f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name))); };

  async function sendWish() {
    const nm = cleanName(), m = msg.trim();
    if (!nm) return needName();
    if (!m) { setWishNote('Please write a message first.'); return; }
    lsSet('ll_guest_name', nm); setNote(null); setWishNote('');
    await up.current?.addWish(nm, m, { website }); setMsg('');
  }

  /* ---- derived numbers ---- */
  const d = useMemo(() => {
    const photos = snap.items.filter((i) => i.kind !== 'wish'), wishes = snap.items.filter((i) => i.kind === 'wish');
    const pDone = snap.doneItems.filter((x) => x.kind !== 'wish').length, pTotal = pDone + photos.length;
    const fail = photos.filter((i) => i.status === 'failed').length, act = photos.filter((i) => i.status === 'sending').length;
    return { photos, pDone, pTotal, pct: pTotal ? Math.round((pDone / pTotal) * 100) : 0, fail, act, pending: photos.length - fail,
      wDone: snap.doneItems.filter((x) => x.kind === 'wish').length, wFail: wishes.find((i) => i.status === 'failed'), wPend: wishes.filter((i) => i.status !== 'failed').length };
  }, [snap]);
  const offline = !online || snap.offline;
  const allDone = d.pTotal > 0 && d.pending === 0 && d.fail === 0;

  /* ---- chrome ---- */
  const shell = (body: React.ReactNode) => (
    <div className="relative min-h-screen overflow-x-hidden bg-lemon">
      <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-pink" aria-hidden="true" />
      <div className="pointer-events-none absolute -left-16 top-[420px] h-40 w-40 rotate-12 rounded-[32px] border-[1.5px] border-ink bg-paper/50" aria-hidden="true" />
      <div className="relative mx-auto flex min-h-screen max-w-2xl flex-col px-4 pb-32 pt-5 md:pb-10">
        <div className="mb-6"><Logo /></div>
        {body}
        <footer className="mono mt-auto pt-10 text-center text-ink-2">Powered by <b className="wordmark text-[11px]">Loud Lemons</b></footer>
      </div>
    </div>
  );

  if (stage.k === 'loading') return shell(<div className="card pop mt-10 bg-paper"><Spinner label="Opening the wedding..." /></div>);
  if (stage.k === 'error') return shell(
    <div className="card pop rise mt-6 bg-paper p-6 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-lemon-soft"><Icon name={stage.retry ? 'wifi_off' : 'info'} size={28} /></span>
      <h1 className="display mt-4 text-3xl">Hmm.</h1>
      <p className="mt-2 text-muted" role="alert" data-testid="guest-error">{stage.msg}</p>
      {stage.retry && <button className="btn btn-pink mt-5" onClick={() => setReloadKey((k) => k + 1)}><Icon name="refresh" size={18} />Try again</button>}
    </div>);

  const ev = stage.ev;
  const closedText = !ev.accepting ? STATE_TEXT[ev.state] || STATE_TEXT.event_closed : '';
  const dis = !ev.accepting;
  const thumbOf = (uid: string) => thumbs.current[uid];

  return shell(<>
    <header className="rise mb-5">
      <span className="chip chip-pink mb-3"><Icon name="favorite" fill size={13} />You&rsquo;re invited to share</span>
      <h1 className="display text-4xl sm:text-5xl" data-testid="couple">{ev.coupleNames}</h1>
      <p className="mono mt-2 text-ink-2">{ev.title}{ev.eventDate ? ' · ' + date(ev.eventDate) : ''}</p>
    </header>

    {offline && <Notice kind="err" className="mb-4"><b>You are offline.</b> Your photos are kept safe on this phone and will upload when you are back online.</Notice>}
    {closedText && <Notice className="mb-4"><span data-testid="closed">{closedText}</span></Notice>}
    {note && <Notice kind={note.kind} className="mb-4">{note.text}</Notice>}

    {/* name + dropzone */}
    <section aria-label="Add photos" className="card pop rise bg-paper p-4 sm:p-6" style={{ animationDelay: '.05s' }}>
      <label className="label" htmlFor="gname">Your name</label>
      <input id="gname" ref={nameInput} className="field" value={name} maxLength={60} autoComplete="given-name" placeholder="e.g. Meena" onChange={(e) => setName(e.target.value)} />
      <p className="hint">Shown to the couple next to your photos and wishes.</p>

      <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
        className={`mt-5 flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${drag ? 'border-pink bg-pink-soft' : 'border-ink bg-cream'}`}>
        <span className="grid h-14 w-14 place-items-center rounded-2xl border-[1.5px] border-ink bg-lemon"><Icon name="add_photo_alternate" size={28} /></span>
        <h2 className="display text-2xl">Add your photos</h2>
        <p className="max-w-xs text-sm text-muted">Pick as many as you like. They are shrunk on your phone so they upload fast.<span className="hidden md:inline"> You can also drop them here.</span></p>
        <input ref={fileInput} data-testid="file-input" type="file" multiple accept="image/*,.heic,.heif" className="sr-only" tabIndex={-1} aria-label="Choose photos"
          onChange={(e) => { const files = Array.from(e.target.files || []); e.target.value = ''; addFiles(files); }} />
        <button type="button" data-testid="pick" className="btn btn-pink pop min-h-[52px] px-7 text-base" disabled={dis || preparing} onClick={choose}><Icon name="upload" size={20} />{preparing ? 'Preparing...' : 'Choose photos'}</button>
        <span className="mono text-muted">JPG, PNG, HEIC from your gallery</span>
      </div>
      {prep && <p className="mono mt-3 break-words text-ink-2" aria-live="polite" data-testid="prep">{prep}</p>}
    </section>

    {/* status */}
    {d.pTotal > 0 && (
      <section aria-label="Upload status" className="card-soft rise mt-5 bg-paper p-4 sm:p-5" data-testid="status">
        {allDone ? (
          <div className="mb-4 flex items-start gap-3 rounded-xl border-[1.5px] border-ok bg-ok-soft p-4 text-ok">
            <Icon name="celebration" size={26} /><div><b className="display text-lg">Thank you!</b><p className="text-sm">All {d.pDone} photo{d.pDone === 1 ? '' : 's'} reached the couple. Add more any time.</p></div>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-2"><h2 className="font-bold">Your photos</h2><span className="mono" data-testid="summary">{d.pDone} of {d.pTotal} saved{d.act ? ` · ${d.act} uploading` : ''}{d.fail ? ` · ${d.fail} need attention` : ''}</span></div>
        <div className="mt-3 h-3 overflow-hidden rounded-full border-[1.5px] border-ink bg-cream" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={d.pct} aria-label="Upload progress"><div className="h-full bg-pink transition-all duration-500" style={{ width: d.pct + '%' }} /></div>
        {d.pending > 0 && <p className="mono mt-2 text-muted"><Icon name="info" size={13} className="mr-1 -mt-0.5" />Keep this page open until it says saved.</p>}
        {d.fail > 0 && <button className="btn btn-sm btn-pink mt-3" onClick={() => up.current?.retryFailed()}><Icon name="replay" size={16} />Retry {d.fail} failed</button>}
        <ul className="mt-3 divide-y divide-line">
          {d.photos.map((i) => {
            const label = i.status === 'failed' ? 'Not sent' : i.status === 'sending' ? 'Uploading...' : 'Waiting';
            const why = i.status === 'failed' ? i.error || 'This photo could not be sent.' : i.tries && i.error ? i.error : '';
            return (
              <li key={i.uid} data-status={i.status} className="flex items-center gap-3 py-2.5">
                {thumbOf(i.uid) ? <img src={thumbOf(i.uid)} alt="" className="h-11 w-11 shrink-0 rounded-lg border border-ink object-cover" /> : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-ink bg-lemon-soft"><Icon name="image" size={20} /></span>}
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{i.name}</span>{why && <span className="block break-words text-xs text-err">{why}</span>}</span>
                <span className={`chip shrink-0 ${i.status === 'failed' ? 'chip-err' : i.status === 'sending' ? 'chip-pink' : 'chip-warn'}`}>{label}</span>
                {i.status === 'failed' && <button type="button" className="btn btn-sm btn-ghost shrink-0 !px-2" aria-label={'Remove ' + i.name} onClick={() => up.current?.remove(i.uid)}><Icon name="close" size={18} /></button>}
              </li>
            );
          })}
          {d.pDone > 0 && <li className="flex items-center gap-3 py-2.5"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-ok-soft text-ok"><Icon name="check_circle" size={22} /></span><span className="flex-1 text-sm font-semibold">{d.pDone} photo{d.pDone === 1 ? '' : 's'} saved</span><span className="chip chip-ok">Saved</span></li>}
        </ul>
        {allDone && <button className="btn btn-lemon mt-3 w-full" onClick={choose} disabled={dis}><Icon name="add_photo_alternate" size={18} />Add more photos</button>}
      </section>
    )}

    {/* wish */}
    <section aria-label="Leave a wish" className="card pop rise mt-5 bg-paper p-4 sm:p-6" style={{ animationDelay: '.1s' }}>
      <div className="flex items-center gap-2"><Icon name="favorite" fill className="text-pink" size={22} /><h2 className="display text-2xl">Leave a wish</h2></div>
      <p className="mt-1 text-sm text-muted">A few words for the couple. They will read every one.</p>
      <label className="label mt-4" htmlFor="gmsg">Your message</label>
      <textarea id="gmsg" className="field min-h-[110px] resize-y" maxLength={500} value={msg} placeholder="Wishing you a lifetime of joy..." onChange={(e) => setMsg(e.target.value)} />
      <div className="mono mt-1 text-right text-muted" data-testid="count">{msg.length} / 500</div>
      <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" data-testid="honeypot"
        style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, opacity: 0 }} />
      <button type="button" data-testid="wish-btn" className="btn btn-ink mt-2 w-full sm:w-auto" disabled={dis} onClick={sendWish}><Icon name="send" size={18} />Send my wish</button>
      <div aria-live="polite" className="mt-3 text-sm" data-testid="wish-status">
        {wishNote && <Notice>{wishNote}</Notice>}
        {d.wFail ? <Notice kind="err"><span>{d.wFail.error || 'Your wish could not be sent.'}</span> <button className="btn btn-sm ml-2" onClick={() => up.current?.remove(d.wFail!.uid)}>Dismiss</button></Notice>
          : d.wPend ? <p className="mono text-muted">Sending your wish...</p>
          : d.wDone ? <Notice kind="ok">Thank you! Your wish was sent.</Notice> : null}
      </div>
    </section>

    {/* sticky bar on phones */}
    {!dis && (
      <div className="safe-b fixed inset-x-0 bottom-0 z-30 border-t-[1.5px] border-ink bg-cream/95 px-4 pt-3 backdrop-blur md:hidden">
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <div className="min-w-0 flex-1"><div className="mono truncate">{d.pTotal ? `${d.pDone} of ${d.pTotal} saved` : 'No photos yet'}</div><div className="mt-1 h-2 overflow-hidden rounded-full border border-ink bg-paper"><div className="h-full bg-pink transition-all" style={{ width: d.pct + '%' }} /></div></div>
          <button type="button" className="btn btn-pink shrink-0" disabled={preparing} onClick={choose}><Icon name="add_photo_alternate" size={18} />Add photos</button>
        </div>
      </div>
    )}
  </>);
}

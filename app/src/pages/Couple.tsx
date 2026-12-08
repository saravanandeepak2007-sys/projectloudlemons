import { useMemo, useState } from 'react';
import { Page } from '../components/Shell';
import { Icon, Notice } from '../components/ui';
import { useSession } from '../lib/auth';
import { go, type Route } from '../lib/router';
import { Album } from './couple/Album';
import { List } from './couple/List';
import { parsePrivateLink, type Access } from './couple/util';

function NoAccess({ bad }: { bad?: boolean }) {
  const [text, setText] = useState(''); const [err, setErr] = useState('');
  function open(e: React.FormEvent) { e.preventDefault(); const p = parsePrivateLink(text); if (!p) { setErr('That does not look like a private album link. Paste the whole link the photographer sent you.'); return; } setText(''); go(`/album/${p.id}?k=${p.key}`); }
  return (
    <Page narrow className="grid min-h-[60vh] place-items-center">
      <div className="card pop w-full max-w-lg p-6 sm:p-8">
        <span className="grid h-14 w-14 place-items-center rounded-2xl border-[1.5px] border-ink bg-lemon"><Icon name="lock" size={28} /></span>
        <h1 className="display mt-4 text-3xl">Your private album</h1>
        <p className="mt-2 text-sm text-muted">Sign in with the Google account the photographer registered for your wedding, or open the private link they sent you.</p>
        {bad && <div className="mt-4"><Notice kind="err">This link is not valid. Ask the photographer for a new one.</Notice></div>}
        <a className="btn btn-pink mt-5 w-full" href="#/signin">Sign in with Google</a>
        <form onSubmit={open} className="mt-6 border-t border-line pt-5">
          <label className="label" htmlFor="pl">Or paste your private link</label>
          <input id="pl" className="field mono" style={{ fontSize: 16 }} autoComplete="off" spellCheck={false} placeholder="https://.../#/album/...?k=..." value={text} onChange={(e) => { setText(e.target.value); setErr(''); }} />
          {err && <p role="alert" className="mt-2 text-sm text-err">{err}</p>}
          <button className="btn mt-3 w-full" disabled={!text.trim()}>Open album</button>
        </form>
      </div>
    </Page>
  );
}

export function Couple({ route }: { route: Route }) {
  const s = useSession(); const [a, id = ''] = route.parts;
  const key = (route.query.get('k') || '').toLowerCase();
  const keyOk = /^[a-f0-9]{32}$/.test(key);
  const idOk = /^[a-f0-9]{20}$/.test(id.toLowerCase());
  const access = useMemo<Access | null>(() => (keyOk ? { galleryKey: key } : s ? { token: s.token } : null), [keyOk, key, s]);

  if (a === 'couple') {
    if (!s) return <NoAccess />;
    if (s.role === 'admin') { go('/admin'); return null; }
    return <List token={s.token} email={s.email} />;
  }
  if (!idOk) return <NoAccess bad />;
  if (!access) return <NoAccess />;
  if (route.query.get('k') && !keyOk) return <NoAccess bad />;
  return <Album key={id + (keyOk ? 'k' : 't')} eventId={id.toLowerCase()} access={access} viaKey={keyOk} canList={!!s && !keyOk && s.role === 'couple'} />;
}

import { useEffect, useState } from 'react';
import { Page } from '../../components/Shell';
import { Empty, Icon, Notice } from '../../components/ui';
import { call } from '../../lib/api';
import { date } from '../../lib/format';
import { href } from '../../lib/router';

interface E { eventId: string; title: string; coupleNames: string; eventDate: string; status: string; uploads: number; wishes: number }
export function List({ token, email }: { token: string; email?: string }) {
  const [list, setList] = useState<E[] | null>(null); const [err, setErr] = useState('');
  useEffect(() => { let dead = false; call<{ events: E[] }>('coupleEvents', { token }).then((r) => { if (dead) return; r.ok ? setList(r.events) : setErr(r.error); }); return () => { dead = true; }; }, [token]);
  return (
    <Page narrow>
      <p className="mono text-muted">Signed in as {email}</p>
      <h1 className="display mt-1 text-4xl sm:text-5xl">Your <span className="hl">albums</span></h1>
      <div className="mt-8 space-y-4">
        {err && <Notice kind="err">{err}</Notice>}
        {!list && !err && [0, 1].map((i) => <div key={i} className="sk h-32" />)}
        {list?.length === 0 && <Empty icon="photo_library" title="No albums yet">When the photographer adds this Google account to a wedding, it appears here.</Empty>}
        {list?.map((e) => (
          <a key={e.eventId} href={href('/album/' + e.eventId)} className="card group flex items-center justify-between gap-4 p-5 transition hover:-translate-y-0.5 hover:shadow-[4px_4px_0_0_var(--color-pink)]">
            <div className="min-w-0"><p className="mono text-muted">{e.title}{e.eventDate ? ' · ' + date(e.eventDate) : ''}</p><h2 className="display truncate text-2xl sm:text-3xl">{e.coupleNames}</h2>
              <div className="mt-2 flex flex-wrap gap-2"><span className="chip"><Icon name="photo_library" size={14} />{e.uploads}</span><span className="chip"><Icon name="favorite" size={14} />{e.wishes}</span>{e.status !== 'open' && <span className="chip chip-warn">{e.status}</span>}</div></div>
            <Icon name="arrow_forward" size={24} className="shrink-0 transition-transform group-hover:translate-x-1" />
          </a>))}
      </div>
    </Page>
  );
}

import { type ReactNode } from 'react';
import { Icon, Logo } from './ui';
import { href, go } from '../lib/router';
import { signOut, useSession } from '../lib/auth';

export function Header({ route }: { route: string }) {
  const s = useSession();
  const home = s ? (s.role === 'admin' ? '/admin' : '/couple') : '/';
  const scroll = (id: string) => { if (route !== '/') { go('/'); setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 80); } else document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }); };
  return (
    <header className="sticky top-0 z-40 border-b-[1.5px] border-ink bg-cream/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 md:px-6">
        <a href={href(s ? home : '/')} className="rounded focus-visible:outline-pink" aria-label="LOUD LEMONS home"><Logo /></a>
        <nav aria-label="Primary" className="hidden items-center gap-7 md:flex">
          {!s && <>
            <button onClick={() => scroll('how')} className="h-16 border-b-2 border-transparent text-sm font-semibold text-muted hover:text-ink">How it works</button>
            <button onClick={() => scroll('features')} className="h-16 border-b-2 border-transparent text-sm font-semibold text-muted hover:text-ink">Features</button>
            <button onClick={() => scroll('privacy')} className="h-16 border-b-2 border-transparent text-sm font-semibold text-muted hover:text-ink">Privacy</button>
          </>}
          {s?.role === 'admin' && <a href={href('/admin')} className={`flex h-16 items-center border-b-2 text-sm font-semibold ${route.startsWith('/admin') ? 'border-pink text-ink' : 'border-transparent text-muted hover:text-ink'}`}>Dashboard</a>}
          {s?.role === 'couple' && <a href={href('/couple')} className={`flex h-16 items-center border-b-2 text-sm font-semibold ${route.startsWith('/couple') || route.startsWith('/album') ? 'border-pink text-ink' : 'border-transparent text-muted hover:text-ink'}`}>My albums</a>}
        </nav>
        <div className="flex items-center gap-2">
          {s ? (<>
            <span className="mono hidden max-w-[200px] truncate text-muted lg:inline" title={s.email}>{s.email}</span>
            <a className="btn btn-sm btn-lemon md:hidden" href={href(home)}>{s.role === 'admin' ? 'Dashboard' : 'Albums'}</a>
            <button className="btn btn-sm" onClick={async () => { await signOut(); go('/'); }}><Icon name="logout" size={16} /><span className="hidden sm:inline">Sign out</span></button>
          </>) : <a className="btn btn-sm btn-pink" href={href('/signin')}>Sign in</a>}
        </div>
      </div>
    </header>
  );
}
export function Footer() {
  return (
    <footer className="border-t-[1.5px] border-ink bg-ink text-cream">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm md:flex-row md:items-center md:justify-between md:px-6">
        <div className="flex items-center gap-2"><span className="wordmark text-lemon" style={{ textShadow: '2px 2px 0 var(--color-pink)' }}>Loud Lemons</span><span className="text-cream/60">Wedding photos, shared properly.</span></div>
        <div className="mono text-cream/60">Each account has a private workspace in LOUD LEMONS Drive.</div>
      </div>
    </footer>
  );
}
export function Page({ children, narrow, className = '' }: { children: ReactNode; narrow?: boolean; className?: string }) {
  return <main className={`mx-auto w-full px-4 py-8 md:px-6 md:py-10 ${narrow ? 'max-w-3xl' : 'max-w-6xl'} ${className}`}>{children}</main>;
}

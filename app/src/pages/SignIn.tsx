import { useEffect, useRef, useState } from 'react';
import { Page } from '../components/Shell';
import { Icon, Notice, Spinner } from '../components/ui';
import { endpointProblem, getConfig, initEndpoint } from '../lib/api';
import { loadGsi, loginWithGoogleCredential, loginWithPassphrase, useSession } from '../lib/auth';
import { go, href } from '../lib/router';

export function SignIn() {
  const session = useSession();
  const btn = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'nogoogle' | 'broken'>('loading');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [pass, setPass] = useState(''); const [showPass, setShowPass] = useState(false);

  useEffect(() => { if (session) go(session.role === 'admin' ? '/admin' : '/couple'); }, [session]);

  useEffect(() => {
    let dead = false;
    (async () => {
      initEndpoint(); if (endpointProblem()) { setErr(endpointProblem()); setState('broken'); return; }
      const c = await getConfig();
      if (dead) return;
      if (!c.ok) { setErr(c.error); setState('broken'); return; }
      if (!c.googleClientId) { setState('nogoogle'); setShowPass(true); return; }
      try { await loadGsi(); } catch (e: any) { if (!dead) { setErr(e.message); setState('nogoogle'); setShowPass(true); } return; }
      if (dead) return;
      const google = window.google;
      if (!google?.accounts?.id) { setErr('Google sign-in is unavailable in this browser.'); setState('nogoogle'); setShowPass(true); return; }
      google.accounts.id.initialize({
        client_id: c.googleClientId, ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true,
        callback: async (resp: { credential: string }) => {
          setBusy(true); setErr('');
          const r = await loginWithGoogleCredential(resp.credential);
          setBusy(false);
          if (!r.ok) setErr(r.code === 'no_access' ? r.error : r.error || 'Sign-in failed.');
        },
      });
      setState('ready');
    })();
    return () => { dead = true; };
  }, []);

  useEffect(() => {
    if (state !== 'ready' || !btn.current || !window.google) return;
    const w = Math.min(340, Math.max(220, (btn.current.parentElement?.clientWidth || 320) - 8));
    window.google.accounts.id.renderButton(btn.current, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', logo_alignment: 'left', width: w });
  }, [state]);

  async function submitPass(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    const r = await loginWithPassphrase(pass); setBusy(false);
    if (!r.ok) setErr(r.error);
  }

  return (
    <Page narrow className="grid min-h-[70vh] place-items-center">
      <div className="grid w-full max-w-4xl gap-0 overflow-hidden card pop md:grid-cols-[1.1fr_1fr]">
        <div className="relative hidden overflow-hidden bg-lemon p-8 md:block">
          <div className="absolute -right-10 -top-10 h-44 w-44 rounded-full bg-pink" /><div className="absolute -bottom-12 -left-8 h-40 w-40 rotate-12 rounded-[28px] border-[1.5px] border-ink bg-paper" />
          <div className="relative">
            <h1 className="display text-4xl">Welcome back.</h1>
            <p className="mt-3 max-w-xs text-ink-2">Sign in with Google, then connect your own Drive to store wedding photos in your account.</p>
            <ul className="mt-6 space-y-2 text-sm font-semibold">{['No password to remember or lose', 'Google checks who you are', 'Your weddings are private to your account'].map((t) => <li key={t} className="flex items-center gap-2"><Icon name="check_circle" fill className="text-ink" size={18} />{t}</li>)}</ul>
          </div>
        </div>
        <div className="p-6 sm:p-8">
          <h2 className="display text-3xl md:hidden">Sign in</h2>
          <h2 className="display hidden text-3xl md:block">Sign in</h2>
          <p className="mt-2 text-sm text-muted">Sign in with Google to open weddings linked to your email or create a photographer account.</p>
          <div className="mt-6 space-y-4">
            {state === 'loading' && <Spinner label="Getting sign-in ready..." />}
            {state === 'ready' && <div className="flex min-h-[44px] justify-center"><div ref={btn} data-testid="google-button" /></div>}
            {state === 'nogoogle' && <Notice>Google sign-in has not been switched on for this site yet. The owner can still sign in with the owner passphrase below. (Setup guide, Part B.)</Notice>}
            {busy && <Spinner label="Checking with Google..." />}
            {err && <Notice kind="err">{err}</Notice>}
            {(state !== 'broken' || !!window.LL_CONFIG?.endpoint) && <div>
              <button type="button" className="mono flex w-full items-center justify-between rounded border-t border-line pt-4 text-left text-muted hover:text-ink" onClick={() => setShowPass((v) => !v)} aria-expanded={showPass}>Owner passphrase instead<Icon name={showPass ? 'expand_less' : 'expand_more'} size={18} /></button>
              {showPass && <form onSubmit={submitPass} className="mt-3 space-y-3">
                <label className="label" htmlFor="pp">Owner passphrase</label>
                <input id="pp" className="field mono" style={{ fontSize: 16 }} autoComplete="current-password" spellCheck={false} placeholder="xxxxxx-xxxxxx-xxxxxx-xxxxxx" value={pass} onChange={(e) => setPass(e.target.value)} />
                <button className="btn btn-ink w-full" disabled={busy || pass.trim().length < 20}>Sign in as owner</button>
              </form>}
            </div>}
          </div>
          <p className="mt-6 text-xs text-muted">Guests do not sign in. They just scan the QR code. <a className="font-semibold text-pink-dark underline" href={href('/')}>Back to home</a></p>
        </div>
      </div>
    </Page>
  );
}

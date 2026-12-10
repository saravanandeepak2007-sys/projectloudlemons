import { useEffect, useState } from 'react';
import { call, getConfig } from './api';
export interface Session { role: 'admin' | 'couple'; token: string; email?: string; driveConnected?: boolean }
const KEY = 'll_session';
const subs = new Set<() => void>();
let mem: Session | null = null;
function read(): Session | null { if (mem) return mem; try { const s = sessionStorage.getItem(KEY); if (s) mem = JSON.parse(s); } catch {} return mem; }
export const getSession = read;
export function setSession(s: Session | null) { mem = s; try { s ? sessionStorage.setItem(KEY, JSON.stringify(s)) : sessionStorage.removeItem(KEY); } catch {} subs.forEach((f) => f()); }
export function useSession(): Session | null {
  const [s, set] = useState(read);
  useEffect(() => { const f = () => set(read()); subs.add(f); const exp = () => setSession(null); window.addEventListener('ll-session-expired', exp); return () => { subs.delete(f); window.removeEventListener('ll-session-expired', exp); }; }, []);
  return s;
}
export async function signOut() { const s = read(); setSession(null); if (s) await call('logout', { token: s.token }); }

/* ---------- Google Sign-In (Google Identity Services) ---------- */
let gsi: Promise<void> | null = null;
export function loadGsi(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gsi) return gsi;
  gsi = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = () => res(); s.onerror = () => { gsi = null; rej(new Error('Could not load Google sign-in. Check your internet connection.')); }; document.head.appendChild(s); });
  return gsi;
}
export async function loginWithGoogleCredential(idToken: string) {
  const r = await call<{ role: 'admin' | 'couple'; token: string; email: string; driveConnected: boolean }>('googleLogin', { idToken });
  if (r.ok) setSession({ role: r.role, token: r.token, email: r.email, driveConnected: r.driveConnected });
  return r;
}
export async function beginGoogleDriveConnect() {
  const session = read();
  if (!session || session.role !== 'admin') return { ok: false as const, code: 'unauthorized', error: 'Please sign in again.', retryable: false };
  return call<{ state: string }>('beginDriveConnect', { token: session.token });
}
export async function connectGoogleDrive(code: string, state: string) {
  const session = read();
  if (!session || session.role !== 'admin') return { ok: false as const, code: 'unauthorized', error: 'Please sign in again.', retryable: false };
  const r = await call<{ driveConnected: boolean; folderUrl: string }>('connectDrive', { token: session.token, code, state });
  if (r.ok) setSession({ ...session, driveConnected: true });
  return r;
}
export async function disconnectGoogleDrive() {
  const session = read();
  if (!session || session.role !== 'admin') return { ok: false as const, code: 'unauthorized', error: 'Please sign in again.', retryable: false };
  const r = await call<{ driveConnected: boolean; revoked: boolean }>('disconnectDrive', { token: session.token });
  if (r.ok) setSession({ ...session, driveConnected: false });
  return r;
}
export async function loginWithPassphrase(passphrase: string) {
  const r = await call<{ token: string }>('adminLogin', { passphrase });
  if (r.ok) setSession({ role: 'admin', token: r.token, email: 'owner passphrase' });
  return r;
}
export { getConfig };

import type { ApiResult } from './ll';
export const LL = () => window.LL;

export type Res<T = any> = ({ ok: true } & T) | { ok: false; code: string; error: string; retryable: boolean; network?: boolean };

let endpointError = '';
/** Connects the app to the Apps Script link in js/config.js. Returns an error text or ''. */
export function initEndpoint(): string {
  const url = window.LL_CONFIG?.endpoint || '';
  if (!url) return (endpointError = 'This site is not connected to its server yet. The owner must paste the Apps Script link into js/config.js.');
  try { LL().api.setEndpoint(url); return (endpointError = ''); } catch { return (endpointError = 'The server link in js/config.js is not valid. It must start with https://script.google.com/macros/s/ and end in /exec'); }
}
export const endpointProblem = () => endpointError;

function wrap<T>(r: ApiResult): Res<T> {
  if (r.kind === 'ok') return r.json;
  if (r.kind === 'server_code') return { ok: false, code: r.json?.code || 'error', error: r.json?.error || 'Something went wrong.', retryable: !!r.json?.retryable };
  return { ok: false, code: r.kind, network: true, retryable: true, error: LL().api.message(r) || 'No connection. Please try again.' };
}
export async function call<T = any>(action: string, payload: object = {}): Promise<Res<T>> {
  if (endpointError || !LL().api.endpoint) { initEndpoint(); if (endpointError) return { ok: false, code: 'not_configured', error: endpointError, retryable: false }; }
  const r = await LL().api.post({ action, ...payload });
  const out = wrap<T>(r);
  if (!out.ok && out.code === 'unauthorized' && (payload as any).token) window.dispatchEvent(new Event('ll-session-expired'));
  return out;
}
export async function getConfig(): Promise<Res<{ googleClientId: string; version: string }>> {
  if (endpointError || !LL().api.endpoint) { initEndpoint(); if (endpointError) return { ok: false, code: 'not_configured', error: endpointError, retryable: false }; }
  const r = await new Promise<ApiResult>((done) => { const x = new XMLHttpRequest(); x.open('GET', LL().api.endpoint + '?action=config'); x.timeout = 30000; const fin = (kind: any) => { let j = null; try { j = JSON.parse(x.responseText); } catch {} done({ kind: kind === 'loaded' ? (j?.ok ? 'ok' : 'non_json') : kind, status: x.status, json: j, ms: 0 }); }; x.onload = () => fin('loaded'); x.onerror = () => fin('network'); x.ontimeout = () => fin('timeout'); x.send(); });
  return wrap(r);
}

/* ---------- typed shapes of what the backend sends ---------- */
export interface EventAdmin { eventId: string; title: string; coupleNames: string; eventDate: string; status: 'open' | 'closed' | 'archived'; expiresAt: string; uploadLimit: number; theme: any; coupleEmail: string; shared: boolean; createdAt: string; uploads: number; bytes: number; wishes: number }
export interface Stats { drive: { usedBytes: number | null; limitBytes: number | null }; workspaceStorage: { usedBytes: number; limitBytes: number } | null; uploadsEnabled: boolean; isGlobalAdmin: boolean; version: string; totals: { events: number; uploads: number; wishes: number; bytes: number }; events: EventAdmin[] }
export interface GalleryItem { uploadId: string; name: string; guestName: string; uploadedAt: string; bytes: number; thumb: string }
export interface Wish { guestName: string; message: string; createdAt: string; wishId?: string }

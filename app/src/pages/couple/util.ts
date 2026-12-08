import { LL, initEndpoint, type Res } from '../../lib/api';
import { b64ToBytes, safeName } from '../../lib/format';

/** How the album proves who is asking: a signed-in token, or the secret key from the private link. */
export type Access = { token: string } | { galleryKey: string };
export interface Item { uploadId: string; name: string; guestName: string; uploadedAt: string; bytes: number; thumb: string }
export interface AlbumEvent { title: string; coupleNames: string; eventDate: string; theme?: any; folderUrl: string }
export interface Page { items: Item[]; total: number; hasMore: boolean; page: number; event: AlbumEvent }

/** Like call() but never signs the user out by itself (a wrong-event answer must not look like an expired session). */
export async function q<T = any>(action: string, payload: object): Promise<Res<T>> {
  if (!LL().api.endpoint) { const bad = initEndpoint(); if (bad) return { ok: false, code: 'not_configured', error: bad, retryable: false }; }   // child effects run before App's own init
  const r = await LL().api.post({ action, ...payload });
  if (r.kind === 'ok') return r.json;
  if (r.kind === 'server_code') return { ok: false, code: r.json?.code || 'error', error: r.json?.error || 'Something went wrong.', retryable: !!r.json?.retryable };
  return { ok: false, code: r.kind, network: true, retryable: true, error: LL().api.message(r) || 'No connection. Please try again.' };
}
export const fetchPage = (eventId: string, access: Access, page: number) => q<Page>('gallery', { eventId, page, ...access });
export const fetchWishes = (eventId: string, access: Access) => q<{ wishes: { guestName: string; message: string; createdAt: string }[] }>('galleryWishes', { eventId, ...access });
export async function fetchFull(eventId: string, access: Access, uploadId: string): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }> {
  const r = await q<{ data: string }>('photo', { eventId, uploadId, ...access });
  if (!r.ok) return { ok: false, error: r.error };
  try { return { ok: true, bytes: b64ToBytes(r.data) }; } catch { return { ok: false, error: 'The photo came back damaged. Please try again.' }; }
}
/** A friendly, safe file name: "Guest_IMG_1.jpg" */
export function fileName(it: Item): string {
  let n = safeName(it.name, '').replace(/\.[^.]*$/, '') || 'photo-' + it.uploadId.slice(0, 8);
  const g = safeName(it.guestName, '');
  if (g && !n.toLowerCase().startsWith(g.toLowerCase())) n = g + '_' + n;
  return n.slice(0, 100) + '.jpg';
}
export function dedupe(name: string, used: Set<string>): string {
  let n = name, i = 2; while (used.has(n.toLowerCase())) n = name.replace(/\.jpg$/, '') + '-' + i++ + '.jpg'; used.add(n.toLowerCase()); return n;
}
export const thumbSrc = (t: string) => (t ? 'data:image/jpeg;base64,' + t : '');
export function csvCell(s: string): string { s = String(s ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }
export function parsePrivateLink(text: string): { id: string; key: string } | null {
  const m = /album\/([a-f0-9]{20})\?(?:[^#]*&)?k=([a-f0-9]{32})/i.exec(text.trim()); return m ? { id: m[1].toLowerCase(), key: m[2].toLowerCase() } : null;
}

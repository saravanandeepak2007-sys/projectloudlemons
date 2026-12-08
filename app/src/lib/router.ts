import { useEffect, useState } from 'react';
/** Hash routing: #/admin/e/abc?x=1  -> { parts:['admin','e','abc'], query }. Works on GitHub Pages (refresh never 404s) and keeps secrets (the ?k= key) out of server logs. */
export interface Route { parts: string[]; query: URLSearchParams; raw: string }
function parse(): Route {
  const h = (window.location.hash || '#/').slice(1); const [p, q = ''] = h.split('?');
  return { parts: p.split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } }), query: new URLSearchParams(q), raw: h };
}
export function useRoute(): Route {
  const [r, set] = useState(parse);
  useEffect(() => { const f = () => { set(parse()); window.scrollTo(0, 0); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return r;
}
export const go = (to: string) => { window.location.hash = to.startsWith('#') ? to : '#' + to; };
export const href = (to: string) => '#' + to;
/** Full public link to a page, e.g. linkTo('/g/abc') -> https://user.github.io/repo/#/g/abc */
export const linkTo = (to: string) => window.location.href.split('#')[0] + '#' + to;

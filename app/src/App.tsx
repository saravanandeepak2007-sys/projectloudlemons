import { useEffect } from 'react';
import { Footer, Header } from './components/Shell';
import { Toasts } from './components/ui';
import { useRoute } from './lib/router';
import { initEndpoint } from './lib/api';
import { Landing } from './pages/Landing';
import { SignIn } from './pages/SignIn';
import { Guest } from './pages/Guest';
import { Admin } from './pages/Admin';
import { Couple } from './pages/Couple';
import { NotFound } from './pages/NotFound';

export function App() {
  const r = useRoute();
  useEffect(() => { initEndpoint(); }, []);
  const [a, b] = r.parts; const path = '/' + r.parts.join('/');
  let page;
  if (!a) page = <Landing />;
  else if (a === 'signin') page = <SignIn />;
  else if (a === 'g') page = <Guest eventId={b || ''} />;                  // guest page has its own chrome
  else if (a === 'admin') page = <Admin route={r} />;
  else if (a === 'couple' || a === 'album') page = <Couple route={r} />;
  else page = <NotFound />;
  const bare = a === 'g';
  return (<>
    {!bare && <Header route={path} />}
    {page}
    {!bare && <Footer />}
    <Toasts />
  </>);
}

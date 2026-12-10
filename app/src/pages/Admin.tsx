
import { useEffect } from 'react';
import { Page } from '../components/Shell';
import { Spinner } from '../components/ui';
import { useSession } from '../lib/auth';
import { go, type Route } from '../lib/router';
import { Dashboard } from './admin/Dashboard';
import { NewEvent } from './admin/NewEvent';
import { EventDetail } from './admin/EventDetail';

export function Admin({ route }: { route: Route }) {
  const s = useSession();
  const [, b, c] = route.parts;

  useEffect(() => {
    if (!s) {
      go('/signin');
    } else if (s.role !== 'admin') {
      go('/couple');
    }
  }, [s]);

  if (!s || s.role !== 'admin') {
    return (
      <Page>
        <Spinner label="Checking sign-in..." />
      </Page>
    );
  }

  const page =
    b === 'new' ? (
      <NewEvent />
    ) : b === 'e' && c ? (
      <EventDetail
        key={c}
        id={c}
        tab={route.query.get('tab') || 'share'}
      />
    ) : (
      <Dashboard />
    );

  return (
    <div className="admin-dashboard-backdrop">
      <Page>{page}</Page>
    </div>
  );
}


import { useState } from 'react';
import { Icon } from '../../components/ui';
import { go, href } from '../../lib/router';
import { EventForm, blank, formPayload } from './EventForm';
import { KeyModal, useAdminCall } from './shared';
import { DriveConnect } from '../../components/DriveConnect';
import { useSession } from '../../lib/auth';

export function NewEvent() {
  const adm = useAdminCall(); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const session = useSession();
  const [driveProblem, setDriveProblem] = useState(false);
  const [made, setMade] = useState<{ id: string; key: string } | null>(null);
  const needsDrive = !!session?.email && session.email !== 'owner passphrase' && !session.driveConnected;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <a href={href('/admin')} className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink"><Icon name="arrow_back" size={16} />All weddings</a>
      <div><h1 className="display text-4xl md:text-5xl">New <span className="hl">wedding</span></h1><p className="mt-1 text-muted">You get a guest QR code and a private gallery link for the couple.</p></div>
      {needsDrive ? <div className="card space-y-4 p-5 md:p-7">
        <h2 className="display text-2xl">Connect Drive before creating a wedding</h2>
        <DriveConnect onConnected={() => go('/admin')} />
      </div> : <div className="card p-5 md:p-7">
        <EventForm initial={blank} submitLabel="Create wedding" busy={busy} serverError={err} onSubmit={async (v) => {
          setBusy(true); setErr(''); setDriveProblem(false); const r = await adm<{ event: { eventId: string }; galleryKey: string }>('createEvent', formPayload(v)); setBusy(false);
          if (r.ok) setMade({ id: r.event.eventId, key: r.galleryKey }); else {
            setErr(r.error);
            setDriveProblem(['drive_not_connected', 'drive_workspace_failed', 'drive_reconnect_required'].includes(r.code));
          }
        }} />
        {driveProblem && <div className="mt-4"><DriveConnect onConnected={() => { setDriveProblem(false); setErr(''); }} /></div>}
      </div>}
      <KeyModal open={!!made} title="Wedding created" eventId={made?.id || ''} galleryKey={made?.key || ''} onClose={() => { const id = made!.id; setMade(null); go('/admin/e/' + id); }} />
    </div>
  );
}

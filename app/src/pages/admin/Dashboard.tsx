import { useState } from 'react';
import { Empty, Icon, Modal, Notice, toast } from '../../components/ui';
import { bytes, date } from '../../lib/format';
import { href } from '../../lib/router';
import { Bar, Confirm, StatusChip, useAdminCall, useStats } from './shared';
import { DriveConnect } from '../../components/DriveConnect';
import { disconnectGoogleDrive, useSession } from '../../lib/auth';

function Stat({ icon, label, value, sub }: { icon: string; label: string; value: string; sub?: string }) {
  return <div className="card p-4 md:p-5"><div className="flex items-center gap-2 text-sm font-semibold text-muted"><span className="grid h-8 w-8 place-items-center rounded-lg bg-lemon"><Icon name={icon} size={18} className="text-ink" /></span>{label}</div><div className="display mt-3 text-3xl md:text-4xl" data-testid={'stat-' + label.toLowerCase().replace(/\W+/g, '-')}>{value}</div>{sub && <div className="mono mt-1 text-muted">{sub}</div>}</div>;
}

export function Dashboard() {
  const adm = useAdminCall(); const { stats, err, loading, reload } = useStats();
  const session = useSession();
  const [confirm, setConfirm] = useState<'stop' | 'resume' | null>(null); const [busy, setBusy] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  async function toggle() {
    setBusy(true); const r = await adm(confirm === 'stop' ? 'emergencyStop' : 'resume'); setBusy(false); setConfirm(null);
    if (r.ok) { toast(confirm === 'stop' ? 'All uploads and wishes are stopped' : 'Uploads are on again'); reload(); } else toast(r.error, 'err');
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="display text-4xl md:text-5xl">Your <span className="hl">weddings</span></h1><p className="mt-1 text-muted">Create a wedding, print the QR code, and watch the photos arrive.</p></div>
        <div className="flex gap-2"><button className="btn" onClick={reload} aria-label="Refresh"><Icon name="refresh" size={18} /><span className="hidden sm:inline">Refresh</span></button><a className="btn btn-pink pop" href={href('/admin/new')}><Icon name="add" size={18} />New wedding</a></div>
      </div>

      {session?.email && session.email !== 'owner passphrase' && !session.driveConnected && <div className="card border-[1.5px] border-ink p-5">
        <h2 className="display text-2xl">Connect your Google Drive</h2>
        <p className="my-2 text-sm text-muted">New weddings and guest photos are stored in the signed-in photographer&rsquo;s own Drive. Connect it before creating a wedding.</p>
        <DriveConnect />
      </div>}
      {session?.email && session.email !== 'owner passphrase' && session.driveConnected && <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="text-sm font-semibold">Google Drive is connected for {session.email}.</p>
        <button className="btn btn-sm" onClick={() => setDisconnectOpen(true)}>Disconnect Google Drive</button>
      </div>}
      {session?.email && session.email !== 'owner passphrase' && session.driveConnected && err.toLowerCase().includes('reconnect google drive') && <div className="card border-[1.5px] border-err p-5">
        <h2 className="display text-2xl">Reconnect Google Drive</h2>
        <DriveConnect onConnected={reload} />
      </div>}

      {err && <Notice kind="err">{err} <button className="underline font-semibold" onClick={reload}>Try again</button></Notice>}

      {stats?.isGlobalAdmin && (stats.uploadsEnabled
        ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-[1.5px] border-ink bg-ok-soft px-4 py-3"><span className="flex items-center gap-2 text-sm font-semibold text-ok"><Icon name="check_circle" size={20} />Guests can upload right now</span><button className="btn btn-sm btn-danger" onClick={() => setConfirm('stop')}><Icon name="stop_circle" size={16} />Emergency stop</button></div>
        : <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-[1.5px] border-err bg-err-soft px-4 py-3" role="alert"><span className="flex items-center gap-2 text-sm font-semibold text-err"><Icon name="stop_circle" size={20} />EMERGENCY STOP is on. Every upload and wish is refused for every wedding.</span><button className="btn btn-sm btn-ink" onClick={() => setConfirm('resume')}><Icon name="play_arrow" size={16} />Resume uploads</button></div>)}

      {loading && !stats ? <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="sk h-28" />)}</div> : stats && (<>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat icon="celebration" label="Weddings" value={String(stats.totals.events)} />
          <Stat icon="photo_library" label="Photos" value={String(stats.totals.uploads)} />
          <Stat icon="chat" label="Wishes" value={String(stats.totals.wishes)} />
          <Stat icon="storage" label="Photo storage" value={bytes(stats.totals.bytes)} sub="used by guest photos" />
        </div>
        {stats.workspaceStorage && <div className="card-soft p-4"><div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-semibold">Private workspace photo limit</span><span className="mono text-muted">{bytes(stats.workspaceStorage.usedBytes)} of {bytes(stats.workspaceStorage.limitBytes)}</span></div><Bar value={stats.workspaceStorage.usedBytes} max={stats.workspaceStorage.limitBytes} tone="ink" label="Private workspace photo storage used" /><p className="hint">Photos are stored in your Google Drive. Each photographer account has a 1 GB photo limit.</p></div>}
        {stats.drive.usedBytes != null && stats.drive.limitBytes ? <div className="card-soft p-4"><div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-semibold">Google Drive space (whole account)</span><span className="mono text-muted">{bytes(stats.drive.usedBytes)} of {bytes(stats.drive.limitBytes)}</span></div><Bar value={stats.drive.usedBytes} max={stats.drive.limitBytes} tone="ink" label="Drive storage used" /><p className="hint">Drive is shared with Gmail and Google Photos. Keep some room free before a big wedding.</p></div> : null}

        <h2 className="display pt-2 text-2xl">All weddings</h2>
        {stats.events.length === 0 ? <Empty icon="celebration" title="No weddings yet" action={<a className="btn btn-pink" href={href('/admin/new')}><Icon name="add" size={18} />Create your first wedding</a>}>Create one, print its QR code for the tables, and guests can start sharing.</Empty> :
          <div className="grid gap-3 md:grid-cols-2" data-testid="event-list">
            {stats.events.slice().reverse().map((e) => (
              <a key={e.eventId} href={href('/admin/e/' + e.eventId)} className="card group block p-5 transition-all hover:-translate-y-0.5 hover:shadow-[4px_4px_0_0_var(--color-ink)]" data-testid="event-card">
                <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="display truncate text-2xl">{e.coupleNames}</h3><p className="truncate text-sm text-muted">{e.title} &middot; {date(e.eventDate)}</p></div><StatusChip status={e.status} /></div>
                <div className="mt-4"><div className="mb-1.5 flex justify-between text-xs font-semibold"><span>Photos</span><span className="mono">{e.uploads} / {e.uploadLimit}</span></div><Bar value={e.uploads} max={e.uploadLimit} label="Photo limit used" /></div>
                <div className="mono mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-muted"><span><Icon name="chat" size={13} className="mr-1 align-[-2px]" />{e.wishes} wishes</span><span>{bytes(e.bytes)}</span><span className="ml-auto inline-flex items-center gap-1 font-semibold text-pink-dark">Open<Icon name="arrow_forward" size={14} /></span></div>
              </a>))}
          </div>}
      </>)}

      <Confirm open={confirm !== null} onClose={() => setConfirm(null)} onYes={toggle} busy={busy} danger={confirm === 'stop'} title={confirm === 'stop' ? 'Stop all uploads?' : 'Turn uploads back on?'} yes={confirm === 'stop' ? 'Stop everything' : 'Resume uploads'}>
        {confirm === 'stop' ? 'Every guest upload and wish on every wedding will be refused until you press Resume. Photos already waiting on guests\' phones are kept and will upload after you resume.' : 'Guests can upload photos and wishes again on every wedding that is open.'}
      </Confirm>
      <Modal open={disconnectOpen} onClose={() => setDisconnectOpen(false)} title="Disconnect Google Drive">
        <p className="text-sm text-muted">This revokes LOUD LEMONS&rsquo; Drive authorization. It does not delete any photos or folders. Existing personal-Drive galleries and guest uploads will be unavailable until you reconnect.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn" onClick={() => setDisconnectOpen(false)}>Cancel</button>
          <button className="btn btn-danger" onClick={async () => {
            setBusy(true);
            const result = await disconnectGoogleDrive();
            setBusy(false);
            if (result.ok) { setDisconnectOpen(false); toast('Google Drive disconnected'); }
            else toast(result.error, 'err');
          }} disabled={busy}>{busy ? 'Disconnecting...' : 'Disconnect Drive'}</button>
        </div>
      </Modal>
    </div>
  );
}

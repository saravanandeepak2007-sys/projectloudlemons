import { useEffect, useRef, useState } from 'react';
import { Icon, Notice, Spinner } from './ui';
import { beginGoogleDriveConnect, connectGoogleDrive, loadGsi } from '../lib/auth';
import { getConfig } from '../lib/api';
import type { GoogleCodeClient } from '../lib/ll';

export function DriveConnect({ onConnected }: { onConnected?: () => void }) {
  const [client, setClient] = useState<GoogleCodeClient | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadingError, setLoadingError] = useState('');
  const onConnectedRef = useRef(onConnected);
  onConnectedRef.current = onConnected;

  useEffect(() => {
    let active = true;
    let clientId = '';
    async function prepare() {
      if (!active) return;
      setClient(null);
      const stateResult = await beginGoogleDriveConnect();
      if (!active) return;
      if (!stateResult.ok) { setLoadingError(stateResult.error); return; }
      if (!window.google?.accounts.oauth2) { setLoadingError('Could not load Google authorization. Refresh the page and try again.'); return; }
      const state = stateResult.state;
      setLoadingError('');
      setClient(window.google.accounts.oauth2.initCodeClient({
        client_id: clientId,
        scope: 'openid email https://www.googleapis.com/auth/drive.file',
        ux_mode: 'popup',
        state,
        select_account: true,
        callback: async (response) => {
          if (response.error || !response.code) {
            setBusy(false);
            setError(response.error_description || 'Google Drive permission was not granted. Please try again.');
            return;
          }
          if (response.state !== state) {
            setBusy(false);
            setError('Google authorization could not be verified. Please try again.');
            await prepare();
            return;
          }
          try {
            const result = await connectGoogleDrive(response.code, state);
            if (!active) return;
            if (!result.ok) setError(result.error);
            else { setError(''); onConnectedRef.current?.(); }
          } catch {
            if (active) setError('Could not finish connecting Google Drive. Please try again.');
          } finally {
            if (active) {
              setBusy(false);
              await prepare();
            }
          }
        },
        error_callback: (response) => {
          setBusy(false);
          setError(response.type === 'popup_failed_to_open'
            ? 'Google sign-in popup was blocked. Allow popups for this site and try again.'
            : response.type === 'popup_closed'
              ? 'Google Drive authorization was cancelled.'
              : 'Google authorization could not be started. Please try again.');
        },
      }));
    }
    (async () => {
      try {
        const config = await getConfig();
        if (!active) return;
        if (!config.ok) { setLoadingError(config.error); return; }
        if (!config.googleClientId) { setLoadingError('Google sign-in is not configured for this site.'); return; }
        clientId = config.googleClientId;
        await loadGsi();
        await prepare();
      } catch (e) {
        if (active) setLoadingError(e instanceof Error ? e.message : 'Could not load Google authorization.');
      }
    })();
    return () => { active = false; };
  }, []);

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Authorize this app to create and manage only the wedding photos and folders it adds to your Google Drive. Google sign-in alone does not grant Drive access.</p>
      {loadingError && <Notice kind="err">{loadingError}</Notice>}
      {error && <Notice kind="err">{error}</Notice>}
      {busy && <Spinner label="Connecting your Google Drive..." />}
      <button type="button" className="btn btn-ink" data-testid="connect-drive" disabled={!client || busy || !!loadingError} onClick={() => {
        setError('');
        setBusy(true);
        client?.requestCode();
      }}>
        <Icon name="cloud_upload" size={18} />Connect Google Drive
      </button>
    </div>
  );
}

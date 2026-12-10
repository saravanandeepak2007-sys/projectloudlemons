# Testing

## Automated checks (local stand-in for Google)
`npm test` runs with no internet and no Google:
- **Backend**: the real `.gs` code on fake Drive/Sheets/Cache/Lock/OAuth services, including failure injection (Sheets write fails, Drive fails), retries, Google sign-in and Drive account verification, personal-Drive isolation, tenant isolation, per-upload storage reservations, couple access, photo fetch/delete.
- Drive-specific cases validate session-bound one-use OAuth state (including wrong-session, replay, and expiry), exact popup-origin token exchange, account mismatch, refresh-token refresh, invalid-grant cleanup, disconnect/revocation, per-photographer Drive isolation, offline guest uploads, and legacy wedding storage preservation.
- **Browser modules** (30 checks): the real upload queue, IndexedDB queue behaviour, retries.
- **Live-test dry run** (28 checks): checks the live-test script itself.

`npm run test:browser` (install the project dependencies and run `npx playwright install chromium` once) starts an in-memory Google/Drive/Sheets stand-in and runs the built website in Chromium. It checks the pale blue-gray page and dashboard backgrounds, animated button glow, landing and Google/passphrase sign-in, impossible-date validation, wedding creation and QR/link generation, guest photo uploads and wishes, admin photo/CSV downloads, couple account and private-link access, ZIP downloads, account workspace isolation, close/reopen and emergency stop/resume, and horizontal overflow at 320 px. It never writes to a live Google account or Drive. Google sign-in and Drive consent are simulated, including the state-bound server-side authorization-code exchange.

## What the tests can NOT tell you
- Real Google behaviour: Lock/Cache/Sheets timing, Drive sharing e-mails, Apps Script quotas.
- That Google's sign-in and Drive consent screens work with **your** client id and site address, or that Google issues a refresh token for the exact consent history. The tests use a stand-in for Google's button, consent popup, token endpoint, refresh/revocation, and token checks.
- That Script Properties meet production credential-storage requirements. They are not encrypted by this app and are accessible to Apps Script project editors; production deployment remains blocked pending an approved managed credential store and IAM review.
- Real phones: iPhone Safari (HEIC photos, memory), Android Chrome, slow mobile networks.
- Touch swipe in the photo viewer and keyboard focus trapping were not checked.
So nothing here is "production ready" until the checklist below passes.

## Real-world checklist (you, on your own account)
1. **Live test page:** open `<your site>/phase2-live-test.html`, enter your `/exec` link and owner passphrase, press run. It uploads test photos to a temporary wedding and reports. Then open Drive: the `LOUD LEMONS` folder must contain the files and the Sheet rows. Delete the test wedding after.
2. **Owner sign-in:** Continue with Google using the owner e-mail. It should open the global owner dashboard.
3. **New-account sign-in:** Use a different verified Google account, then click **Connect Google Drive** and approve the `drive.file` permission. Confirm the account's own Drive now contains `LOUD LEMONS`, not the service owner's Drive. Create a test wedding and verify the account sees no other photographer's weddings. Sign out, then verify the owner can still see the event metadata.
4. **Create a wedding** with a couple e-mail you control. Check that the photographer's Drive shows the folder shared view-only with that e-mail.
5. **Guest upload, iPhone:** scan the QR with the Camera app. Upload 5 photos including one HEIC and one very large photo. Add a wish.
6. **Guest upload, Android:** same.
7. **Bad signal:** switch on airplane mode after choosing photos, then switch it off. They must finish by themselves. Close the tab mid-upload and reopen it: unfinished photos must resume.
8. **Verify in the photographer's Drive:** photo count, readable images, original names, and Sheet rows match. Repeat with a second Google account and confirm neither account can read the other's files.
   - Leave the photographer signed out after connecting, then upload through the guest QR. Confirm the guest upload completes through the server-side refresh token. Verify with two separate accounts that each photo is stored only in its photographer's Drive.
   - Wait for an access-token refresh or use a test deployment to exercise refresh, then revoke the app under Google Account > Security > Third-party connections. Confirm the next guest upload fails safely with a reconnect message and does not lose its retryable upload or consume a storage reservation.
   - On the dashboard choose **Disconnect Google Drive**. Confirm the Google grant is revoked, wedding files are not deleted, new personal-Drive weddings are blocked until reconnect, and reconnect restores access.
9. **Couple, Google sign-in** (use their account on their phone): gallery opens, big view works, download one photo, "Download all". Check the zip opens and photos match.
10. **Couple, secret link:** works without sign-in; after **Make a new link** the old one is refused.
11. **Emergency stop:** guests see "paused". Resume works. Run `setupAll` again and confirm uploads were NOT re-enabled by it.
12. **Fill a small wedding to its limit** (limit 3): the 4th photo is refused politely.
Only after all twelve pass can you honestly say it works on real Google.

The local suite is not evidence that these real Google checks passed. Do not deploy this integration to production while credentials remain in Script Properties or before the two-account, offline upload, refresh, revocation, disconnect, and legacy-compatibility checks pass.

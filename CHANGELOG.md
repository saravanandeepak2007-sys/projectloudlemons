# Changelog

## 3.0.0 (backend `phase3-1`)
### Backend: the six defects from the audit (each has a test that failed before the fix)
1. **Public link could block new guests.** Guest tickets are signed and stateless now; flooding the public link cannot use up any budget.
2. **Failed uploads used up the rate-limit and per-phone budgets.** Budgets are now spent only by photos that were really saved, so guests' retries during a Google hiccup cannot block recovery.
3. **Wishes silently lost.** The repeat-check now includes the guest's own ticket: two different guests with the same name and words both get saved; the same phone repeating itself is still ignored.
4. **"128-bit" key was 122 bits.** Secrets now use every random bit (gallery key = 128 real bits, owner passphrase = 96 bits).
5. **Wrong-guess slowdown could tie up Apps Script.** Capped at 1 second per request and it stops sleeping after 30 recent wrong guesses; real owners are never locked out.
6. **Invisible characters in the source** replaced by `\u` escapes (copy and paste safe); a test keeps the backend plain ASCII.
- Flaky `REFRESH` browser-module test fixed (the test never stopped its first uploader). 0 failures in 40 runs (was about 1 in 10).
### Backend: new (all additive; existing data and actions keep working)
- `googleLogin` (Google ID token checked with Google, audience checked against your client id, verified e-mail required): owner e-mails become admin, a couple's e-mail becomes a couple token for their own weddings only. Helpers: `setupGoogleSignIn`, `setGoogleClientId`, `setAdminEmails`. Owner passphrase still works.
- `coupleEvents`, `galleryWishes` (couple can read wishes), `photo` (one original as base64, for large view and download without Drive), `deletePhoto` (admin), `logout`, public `config`; gallery now also returns file name, size and Drive folder link.
- `appsscript.json` pins three permissions.
### Website: rebuilt
- New React + Tailwind site based on the QuickDrop designs, in LOUD LEMONS yellow and pink: landing page, Google sign-in, admin dashboard (stats, Drive space, emergency stop, wedding list), create/edit wedding, QR code (PNG and print card), photos tab (preview, delete, repair), wishes (CSV), guest upload page (phone first, resume, retry), couple albums (private link or Google), large viewer, single download, select and download, "Download all" in zip batches, wishes.
- Fonts and icons are bundled (nothing loads from Google Fonts); hash routing for GitHub Pages; no use of `innerHTML`.
- Old plain-HTML pages removed; the upload queue, retry and image-shrinking modules are unchanged.
### Tests
- Backend 62 -> 82, browser modules 30, live-test dry run 28, new real-browser suite of 20 checks.
### Not done (honest)
Photo categories, cover photo, search/sort by size, and a separate larger preview image (the 2000 px upload is used). Nothing was tested on real Google or real phones.

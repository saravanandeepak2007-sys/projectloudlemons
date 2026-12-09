# Testing

## What was run (on a pretend Google, inside this project)
`npm test` runs, with no internet and no Google:
- **Backend** (86 checks): the real `.gs` code on a fake Drive/Sheets/Cache/Lock, including failure injection (Sheets write fails, Drive fails), retries, the six audit fixes, Google sign-in verification, private account workspaces, tenant isolation, per-upload storage reservations, couple access, photo fetch/delete.
- **Browser modules** (30 checks): the real upload queue, IndexedDB queue behaviour, retries.
- **Live-test dry run** (28 checks): checks the live-test script itself.

`npm run test:browser` (needs `npm i` and `npx playwright install chromium` once) opens the real website in Chromium (phone and desktop sizes) against the fake Google and checks 20 flows: landing, sign-in (owner passphrase and a stand-in for Google's button), creating a wedding (30 Feb refused, 29 Feb 2028 accepted), QR drawing, a guest uploading 3 photos and a wish from a phone-sized screen, admin viewing and deleting a photo, the couple opening the private link, large view, download of the original (JPEG bytes checked), "Download all" zip (file count checked), a wrong key, a stranger Google account, emergency stop and resume, and no sideways scrolling at 320 px.

## What the tests can NOT tell you
- Real Google behaviour: Lock/Cache/Sheets timing, Drive sharing e-mails, Apps Script quotas.
- That Google's sign-in button works with **your** client id and site address. The tests use a stand-in for the button and for Google's token check.
- Real phones: iPhone Safari (HEIC photos, memory), Android Chrome, slow mobile networks.
- Touch swipe in the photo viewer and keyboard focus trapping were not checked.
So nothing here is "production ready" until the checklist below passes.

## Real-world checklist (you, on your own account)
1. **Live test page:** open `<your site>/phase2-live-test.html`, enter your `/exec` link and owner passphrase, press run. It uploads test photos to a temporary wedding and reports. Then open Drive: the `LOUD LEMONS` folder must contain the files and the Sheet rows. Delete the test wedding after.
2. **Owner sign-in:** Continue with Google using the owner e-mail. It should open the global owner dashboard.
3. **New-account sign-in:** Use a different verified Google account. It should get a private workspace under the service owner's `LOUD LEMONS` Drive folder and see no other account's weddings. Create a test wedding, sign out, then verify the owner can still see it.
4. **Create a wedding** with a couple e-mail you control. Check that Drive shows the folder shared view-only with that e-mail.
5. **Guest upload, iPhone:** scan the QR with the Camera app. Upload 5 photos including one HEIC and one very large photo. Add a wish.
6. **Guest upload, Android:** same.
7. **Bad signal:** switch on airplane mode after choosing photos, then switch it off. They must finish by themselves. Close the tab mid-upload and reopen it: unfinished photos must resume.
8. **Verify in Drive:** photo count, readable images, original names, Sheet rows match.
9. **Couple, Google sign-in** (use their account on their phone): gallery opens, big view works, download one photo, "Download all". Check the zip opens and photos match.
10. **Couple, secret link:** works without sign-in; after **Make a new link** the old one is refused.
11. **Emergency stop:** guests see "paused". Resume works. Run `setupAll` again and confirm uploads were NOT re-enabled by it.
12. **Fill a small wedding to its limit** (limit 3): the 4th photo is refused politely.
Only after all twelve pass can you honestly say it works on real Google.

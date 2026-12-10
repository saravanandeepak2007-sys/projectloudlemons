# LOUD LEMONS v3: setup, step by step (Rs 0, beginner friendly)

These instructions configure the existing LOUD LEMONS v3 integration. They do not deploy code, publish the website, or alter existing wedding records or photos. The existing GitHub Pages origin and Google Cloud project are used; do not create replacement projects or repositories.

You need: a Google account (it will own the photos), Chrome, a GitHub account.

> **Honest status:** automated checks use a local Google stand-in (see `docs/TESTING.md`); real Google OAuth, Drive, and phones have not been tested. Refresh-token handling must pass the real-world checklist before a pilot. Script Properties are not application-level encrypted: Apps Script project editors can access them. This storage is not approved for a production multi-tenant deployment; use a separately reviewed managed credential store or backend before production.

---
## Part A (optional, no Google): try it on your own computer
1. Install Node.js (LTS) from nodejs.org.
2. Unzip this project. In PowerShell: `cd "$HOME\Downloads\loud-lemons-v3"` then `npm install` then `npm run demo`.
3. Open the address it prints. Sign in with the **owner passphrase** it prints (Google sign-in is faked in the demo). Create a wedding, open its guest link in another tab, upload photos, open the couple link.
Everything lives in memory and disappears when you press Ctrl+C.

## Part B: the backend (Google Apps Script)
1. Go to https://script.google.com signed in with the account that will own the photos. **New project**, rename it **LOUD LEMONS**.
2. Delete the sample code. Paste the whole of `backend/ALL_IN_ONE.gs`. Save (Ctrl+S).
3. (Recommended) **Project Settings (gear) > tick "Show appsscript.json manifest file"**. Open `appsscript.json` in the editor and replace its content with `backend/appsscript.json`. This pins the Apps Script permissions to Drive, Sheets, and "connect to an external service". The broad Apps Script Drive permission is retained for existing legacy weddings; each photographer separately grants the frontend's `drive.file` OAuth permission.
4. Function dropdown > **setupAll** > **Run** > **Review permissions > Advanced > Go to LOUD LEMONS > Allow**.
5. In **Execution log** copy **YOUR ADMIN PASSPHRASE** into a password manager now. It is shown once (lost it? run `resetAdminPassphrase`).
6. Do not deploy the web app yet. Finish Part C first: the OAuth client, consent screen, client ID, secret, and popup origin must be configured before authorizing real accounts.

Changing the code later: paste the new `ALL_IN_ONE.gs`, then **Deploy > Manage deployments > pencil > Version: New version > Deploy**. The link stays the same.

## Part C: switch on "Sign in with Google" (free)
Google's screens change; follow the on-screen wording if it differs a little.
1. Go to https://console.cloud.google.com and select the existing project **loudlemons**. Do not create a replacement project. Confirm the OAuth client shown below belongs to this project.
2. **APIs & Services > Library**: enable **Google Drive API** for this Cloud project.
3. **APIs & Services > OAuth consent screen**: user type **External**; app name LOUD LEMONS; your e-mail as support and developer contact. Add the `drive.file` scope along with the basic `openid` and `email` scopes. This app scope allows LOUD LEMONS to create/manage only the wedding files and folders it creates; it does not grant general access to a user's Drive. Save.
4. Keep **Publishing status** at **Testing** during validation; only listed test users can authorize, and Google may expire their refresh tokens after seven days. Do not switch to **In production** until the credential-store limitation above is resolved and the real-world checks pass. Follow any verification prompts Google shows before public use.
5. **APIs & Services > Credentials**: verify the Web application OAuth client ID is `136500437411-nl6asja155qqfiseioplnkfdjvhqa9jj.apps.googleusercontent.com`. Its **Authorized JavaScript origins** must include exactly `https://saravanandeepak2007-sys.github.io` (no `/projectloudlemons/` path or trailing slash). The GIS popup code flow does not use a separately registered redirect URI; its token exchange uses this same page origin as `redirect_uri`. Obtain the client secret from Google Cloud for private Apps Script configuration only; never put it in source code or commit it.
6. In Apps Script open `Code.gs` and confirm `setupGoogleSignIn()` contains the public client ID above and the correct owner email. The checked-in helper retains the existing owner email `saravanandeepak2007@gmail.com`; change it locally only if that is not the intended global owner. Run **setupGoogleSignIn** from the editor. It stores the client ID and owner email in Script Properties.
7. In Apps Script, open **Project Settings > Script Properties** and set:
   - `GOOGLE_CLIENT_SECRET` to the OAuth web-client secret from your password manager.
   - `GOOGLE_OAUTH_REDIRECT_URI` to `https://saravanandeepak2007-sys.github.io` (the site origin; no path).

   Keep the client secret only in Apps Script; do not write it into a source file, GitHub, or chat. Refresh tokens are stored server-side per account in Script Properties and never returned to the browser.
   - **Storage limitation:** Script Properties are not encrypted by this application. Anyone with editor access to the Apps Script project can access them. Restrict project editors to trusted operators and do not treat this storage as suitable for production multi-tenant credentials. A managed credential store with separately configured IAM and an independently reviewed threat model is still required before production.
   - **Smallest Apps Script-only hardening:** keep a single trusted Apps Script owner, remove all untrusted project editors, restrict who can create/replace deployments, and treat that owner as having access to every connected photographer's Drive. Secret Manager can replace Script Properties without moving the app to Cloud Run, but needs a linked Cloud project, API/IAM setup, and backend changes; it does not protect tokens from an editor who can change and run the Apps Script code as the owner.
   - Several owners? Run `setAdminEmails('a@gmail.com,b@gmail.com')` from a small function of your own.
8. **Apps Script deployment, only after the above settings:** choose **Deploy > New deployment > Web app**, execute as **Me**, access **Anyone**, deploy and save the `/exec` URL. Open `/exec?action=config`; `googleClientId` should show the configured public client ID. The production website must be configured with this `/exec` URL only after the backend is ready.

After setup, any verified Google account can sign in without being added to `ADMIN_EMAILS`. A photographer must then click **Connect Google Drive** and explicitly approve `openid`, `email`, and `drive.file`; sign-in alone never grants Drive access. The server validates a short-lived, single-use state bound to that admin session, exchanges the code on the backend, verifies the Google account and Drive permission, and then creates a `LOUD LEMONS` folder in that person's Drive. Apps Script `doPost` does not expose request headers to validate the popup flow's `X-Requested-With` header, so this implementation uses that server-validated one-use state instead. New wedding folders, guest photos, and thumbnails use the photographer's Drive, including guest uploads while the photographer is offline. If refresh access is revoked or invalid, the backend clears the unusable token and requires reconnection; disconnect revokes the grant but does not delete wedding files. Existing weddings remain in their current service Drive; couple accounts still access linked galleries. The Apps Script backend itself is shared; it does not provision a separate Apps Script project for each photographer. New workspaces are limited to 25 per day. Each photographer account has a 1 TB (1024-based) application cap for original photos and each wedding can allow up to 5,000 photos. These are application limits, not extra Drive capacity: actual uploads may stop earlier if the photographer's Google Drive quota is exhausted.

The GIS popup code client does not document `access_type` or `prompt` as supported options, so the frontend intentionally does not send them. The GIS code-model guide describes the backend exchange as returning refresh and access tokens, but local stand-ins cannot verify Google's actual token response. The backend requires a refresh token for guest uploads when the photographer is offline and fails closed if Google does not return one. Before any production release, connect a newly consenting test account, confirm the refresh grant works after the photographer signs out, and test revocation/reconnection. Google generally returns refresh tokens on first authorization; if an existing grant gets no refresh token, revoke LOUD LEMONS in that test account's third-party connections and authorize again. If a real refresh token is still not returned, stop and redesign/verify the flow before deployment.

## Deployment order (after real-Google validation)
1. Configure and test the Google Cloud project and OAuth client; keep it in Testing with controlled test accounts.
2. Configure Apps Script Script Properties, paste the reviewed backend bundle and manifest, run setup, then deploy the Apps Script web app as above and confirm its `/exec?action=config` response.
3. Configure the frontend's Apps Script endpoint, build the site, inspect the generated assets, and only then publish Pages. Do not publish a frontend that points to an unverified backend, and do not update the existing live website as part of testing.

## Part D: existing website (GitHub Pages)
Do not perform a publish as part of OAuth validation. After the real-Google checks pass and publication is explicitly approved:
1. Configure `site/js/config.js` with the verified Apps Script `/exec` URL. It is public configuration, not a secret.
2. Build the React app and review the generated `site/` output.
3. Publish through the existing `projectloudlemons` repository's normal workflow. Do not create a replacement repository or upload manually; preserve the existing site URL `https://saravanandeepak2007-sys.github.io/projectloudlemons/`.

All pages use `#` addresses (for example `.../#/admin`), so refreshing never gives a "404" on GitHub Pages.

## Part E: your first wedding
1. Dashboard > **New wedding**. Fill names and date. New Google accounts must connect their Drive first. Enter the **couple's Google e-mail** and tick the confirmation: the couple can sign in with Google to see the gallery, and the wedding folder is shared view-only from the photographer's Drive (Google may e-mail them about it).
2. A box shows the **couple's secret link**. It is shown **once**. Copy it and send it to the couple (this is a second way in if they cannot use Google). Lost it? **Make a new link**; the old one dies instantly.
3. On the wedding's **Share** tab: download the QR PNG or print the **Table card**.
4. Guests scan the QR. They never sign in.

## Part F: prove it on real Google and real phones (do this BEFORE the wedding)
Follow `docs/TESTING.md`, section "Real-world checklist". In short: upload photos from a real iPhone and a real Android phone, check the files in Drive, check the couple can sign in with Google and download, try bad signal, and test the emergency stop.

## Changing the website design or code (optional)
The ready-made site is in `site/`. The source is in `app/` (React + Tailwind). To rebuild: install Node.js, then `cd app`, `npm install --legacy-peer-deps`, `npm run build`. The result is written to `site/`.

## Known limits (honest list)
- Apps Script cannot see visitors' IP addresses, so abuse protection is per wedding (rate limits, per-phone caps, strict JPEG checking), not per person.
- The photo limit per wedding can be filled by a determined stranger who has the guest link. Use **Close** or **Emergency stop** if that ever happens.
- "Download all" works through the page and zips in batches of 25. Very large albums are slow; "Open in Google Drive" is the alternative for the couple.
- Larger previews are the 2000 px photo that guests uploaded, not the camera original. Phones shrink photos before upload to keep it free and fast.
- Google Drive free space (15 GB) is shared with Gmail and Google Photos. Quotas and limits change; check Google's own quota pages.
- Not included: photo categories, cover photo, search by size. They were in the design mock-ups but need new backend columns.

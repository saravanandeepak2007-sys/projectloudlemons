# LOUD LEMONS v3: setup, step by step (Rs 0, beginner friendly)

Nothing here touches your existing website or your old Apps Script project. This is a **new** Apps Script project and a **new** GitHub repository. No card, no billing, no custom domain.

You need: a Google account (it will own the photos), Chrome, a GitHub account.

> **Honest status:** everything was tested on a pretend Google that runs on a computer (see `docs/TESTING.md`). Nothing has been tested on real Google or real phones yet. Part F is the checklist that does that. Until you finish Part F, do not trust it with a real wedding.

---
## Part A (optional, no Google): try it on your own computer
1. Install Node.js (LTS) from nodejs.org.
2. Unzip this project. In PowerShell: `cd "$HOME\Downloads\loud-lemons-v3"` then `npm install` then `npm run demo`.
3. Open the address it prints. Sign in with the **owner passphrase** it prints (Google sign-in is faked in the demo). Create a wedding, open its guest link in another tab, upload photos, open the couple link.
Everything lives in memory and disappears when you press Ctrl+C.

## Part B: the backend (Google Apps Script)
1. Go to https://script.google.com signed in with the account that will own the photos. **New project**, rename it **LOUD LEMONS**.
2. Delete the sample code. Paste the whole of `backend/ALL_IN_ONE.gs`. Save (Ctrl+S).
3. (Recommended) **Project Settings (gear) > tick "Show appsscript.json manifest file"**. Open `appsscript.json` in the editor and replace its content with `backend/appsscript.json`. This pins the permissions to exactly three: Drive, Sheets, and "connect to an external service" (needed only to ask Google to verify sign-ins).
4. Function dropdown > **setupAll** > **Run** > **Review permissions > Advanced > Go to LOUD LEMONS > Allow**.
5. In **Execution log** copy **YOUR ADMIN PASSPHRASE** into a password manager now. It is shown once (lost it? run `resetAdminPassphrase`).
6. **Deploy > New deployment > Web app.** Execute as **Me**. Who has access **Anyone**. **Deploy**, copy the link ending in **/exec**.
7. Open that link in Chrome. You must see `{"ok":true,"version":"phase3-1",...}`.

Changing the code later: paste the new `ALL_IN_ONE.gs`, then **Deploy > Manage deployments > pencil > Version: New version > Deploy**. The link stays the same.

## Part C: switch on "Sign in with Google" (free)
Google's screens change; follow the on-screen wording if it differs a little.
1. Go to https://console.cloud.google.com with the same Google account. Create a **new project** (name: LOUD LEMONS). Do not enable billing; you never need it for this.
2. **APIs & Services > OAuth consent screen**: user type **External**; app name LOUD LEMONS; your e-mail as support and developer contact. Scopes: leave the defaults (only basic sign-in: email, profile, openid). Save.
3. On the same screen, set **Publishing status** to **In production** (Publish app). Because the app only asks for basic sign-in, this needs no Google review. If you leave it in "Testing", only e-mails you add as **Test users** (max 100) can sign in; every couple's e-mail must then be added there.
4. **APIs & Services > Credentials > Create credentials > OAuth client ID.** Type **Web application**. Under **Authorized JavaScript origins** add your website's *origin only*: `https://YOURNAME.github.io` (no path, no trailing slash). Create. Copy the **Client ID** (ends in `.apps.googleusercontent.com`).
5. Back in Apps Script open `Code.gs`, find `function setupGoogleSignIn()`, put your Client ID and **your own Google e-mail** between the quotes, save, choose **setupGoogleSignIn** in the dropdown, **Run**. The log says "Done".
   - Several owners? Run `setAdminEmails('a@gmail.com,b@gmail.com')` from a small function of your own.
6. Open `/exec?action=config` in Chrome: `googleClientId` should now show your id.

After setup, any verified Google account can sign in without being added to `ADMIN_EMAILS`. A new account automatically gets a private workspace folder in the service owner's Drive and can manage only weddings created in that workspace. Couples whose email is registered on a wedding still open their linked galleries. Workspace data uses the service owner's Drive quota; it is not stored in, or charged to, each visitor's personal Drive. New workspaces are limited to 25 per day, and each account is limited to 1 GB of original photos.

## Part D: the website (GitHub Pages, free)
1. Open `site/js/config.js` in Notepad. Put your `/exec` link between the quotes and save. (It is public by design; it holds no password.)
2. On github.com create a **new public repository**, for example `loud-lemons-photos`. Do not use your existing website's repository.
3. Upload the **contents of the `site` folder** (so `index.html`, `assets`, `js` are at the top of the repo). Do **not** upload `backend`, `tests`, `tools`, `app`.
4. **Settings > Pages > Branch: main, folder: / (root) > Save.** After about a minute the site is at `https://YOURNAME.github.io/loud-lemons-photos/`. The origin `https://YOURNAME.github.io` must match what you typed in Part C step 4.
5. Open the site, press **Sign in**, then **Continue with Google** with the owner e-mail.

All pages use `#` addresses (for example `.../#/admin`), so refreshing never gives a "404" on GitHub Pages.

## Part E: your first wedding
1. Dashboard > **New wedding**. Fill names and date. Enter the **couple's Google e-mail** and tick the confirmation: the couple then signs in with Google to see the gallery, and their Drive folder is shared view-only (Google may e-mail them about it).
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

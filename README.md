# LOUD LEMONS v3

Free wedding photo sharing: guests scan a QR code and upload photos and wishes; the couple gets a private gallery with downloads. Runs on Google Apps Script, Drive, Sheets, and static hosting through GitHub Pages or Netlify. No paid services when using the free hosting subdomains.

| Folder | What it is |
|---|---|
| `site/` | The finished website. GitHub Actions publishes this folder to GitHub Pages on pushes to `main`; Netlify builds the app and publishes this folder. Edit `site/js/config.js` first. |
| `backend/` | Apps Script code. Paste `ALL_IN_ONE.gs` into your Apps Script project. |
| `app/` | Source code of the website (only needed if you want to change the design). |
| `tests/`, `tools/` | Automated tests and a local demo server (pretend Google). |
| `docs/` | `SETUP.md` (start here), `TESTING.md`, screenshots. |

GitHub Pages is deployed from `site/` by `.github/workflows/pages.yml`; Netlify uses the root `netlify.toml` to build `app/` and publish `site/`. Connect the repository in Netlify for automatic deploys. Both platforms provide a free hosting subdomain; custom domain names usually cost extra.

Start with `docs/SETUP.md`. Status: tested on a pretend Google only; real Google and real phone testing is still to be done by you (`docs/TESTING.md`).

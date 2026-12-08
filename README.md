# LOUD LEMONS v3

Free wedding photo sharing: guests scan a QR code and upload photos and wishes; the couple gets a private gallery with downloads. Runs on Google Apps Script, Drive, Sheets and GitHub Pages only. No paid services.

| Folder | What it is |
|---|---|
| `site/` | The finished website. GitHub Actions publishes this folder to GitHub Pages on pushes to `main`. Edit `site/js/config.js` first. |
| `backend/` | Apps Script code. Paste `ALL_IN_ONE.gs` into your Apps Script project. |
| `app/` | Source code of the website (only needed if you want to change the design). |

GitHub Pages is deployed from `site/` by `.github/workflows/pages.yml`; no manual file upload is needed after enabling GitHub Actions for the repository.
| `tests/`, `tools/` | Automated tests and a local demo server (pretend Google). |
| `docs/` | `SETUP.md` (start here), `TESTING.md`, screenshots. |

Start with `docs/SETUP.md`. Status: tested on a pretend Google only; real Google and real phone testing is still to be done by you (`docs/TESTING.md`).

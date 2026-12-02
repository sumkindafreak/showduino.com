# Deploy Showduino Website — GitHub Pages serves, Cloudflare provides the address

**Single host (Toby's decision, 2026-12-02, W04): GitHub Pages serves the
site; Cloudflare provides the address / DNS for `show-duino.com`.**
Cloudflare Pages is **not** used. Firebase Hosting is **retired**
(see `archive/firebase-hosting-retired-2026-12-02/README.md`).

- Serving host: GitHub Pages, from the `main` branch of
  `sumkindafreak/showduino.com`. Custom domain `show-duino.com` via the
  `CNAME` file in the repo root — do not delete `CNAME`.
- Address / DNS: Cloudflare DNS for `show-duino.com` (pointing at GitHub
  Pages). Whether Cloudflare proxying (orange-cloud) is on, and whether any
  Cloudflare zone rules apply, is to be confirmed by a live probe after
  deployment — do not assume any Cloudflare behaviour from this repo.
- Not used: Cloudflare Pages (`_headers` / `_redirects` were Cloudflare Pages
  format and have been deleted — they do not apply on GitHub Pages), Firebase
  Hosting (`firebase.json` / `functions/` retired to `archive/`).

## What GitHub Pages does NOT do (read before assuming a protection is live)

- No `_headers`: there is no CSP, HSTS, `X-Frame-Options`, Permissions-Policy
  or COOP header set from this repo. See
  `docs/GITHUB_PAGES_SECURITY_HEADERS.md` for exactly what was lost and what
  (if anything) replaces it. Do not claim those protections are live.
- No `_redirects`: no redirect file. Retired routes are removed from the repo
  instead of redirected. Extensionless pretty URLs (`/system` for
  `system.html`) do **not** work on GitHub Pages — canonical / OG / sitemap
  URLs using them are a known remaining gap (W05, not fixed by this patch).
- Everything in the repo is published at its real path, including `.md` docs,
  `supabase/*.sql`, `tests/`, `tools/` and `archive/`. Do not put secrets or
  anything that must not be public in this repo.

## Deploy procedure

1. Commit to `main` in `sumkindafreak/showduino.com` and push.
2. GitHub Pages rebuilds automatically (usually 1–2 minutes). Check
   Settings → Pages in the repo, and the Actions tab, for the deploy status.
3. Verify: visit `https://show-duino.com` and `https://show-duino.com/studio.html`.
   Run the **Website production smoke** workflow with `strict=true` against
   `https://show-duino.com` — note that it must now expect **no** CSP/HSTS
   headers from the repo (see W06); a strict run that still expects them will
   fail until its expectations are updated.
4. Roll back: revert the merge commit on `main` and push; GitHub Pages
   redeploys the previous commit. There is no separate hosting dashboard to
   roll back in.

## Superseded documents

- `docs/WEBSITE_PRODUCTION_DEPLOYMENT_W002.md` §1 ("Production is Cloudflare
  Pages", "GitHub Pages is not the current host") is superseded by this
  decision. The rest of that doc's release/verification procedure still
  applies where it does not depend on the host.
- `DEPLOYMENT_SUMMARY.md`, `GITHUB_UPDATE_INSTRUCTIONS.md` and `START_HERE.md`
  previously described GitHub Pages deployment with Firebase/PayPal setup;
  they have been updated to this host (Firebase/PayPal setup sections removed
  — no paid service is currently offered).

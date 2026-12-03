# Deployment host: GitHub Pages (W04 decision)

**Decision (Toby, 2026-12-02): GitHub Pages serves the site. Cloudflare
provides the address/DNS only for `show-duino.com` — not Cloudflare Pages,
not Firebase Hosting.**

## What this means

- `CNAME` (`show-duino.com`) is the live mechanism. `firebase.json` does
  not apply. `DEPLOY.md` / `START_HERE.md` / `GITHUB_UPDATE_INSTRUCTIONS.md`
  describe GitHub Pages and are the deploy docs to follow.
- `_headers` records intended edge headers. GitHub Pages does not serve those
  headers. The obsolete Cloudflare Pages `_redirects` file was removed.
- The Jekyll build uses `_config.yml` to exclude source-only directories and
  retired paths. The retired preview and forum are also removed from the
  source tree.

## What replaces the Cloudflare Pages protections

| Protection | GitHub Pages behaviour | Replacement |
|---|---|---|
| Security headers (`_headers`: HSTS, CSP, `X-Frame-Options`, …) | Not served | Cloudflare Transform Rules on the `show-duino.com` zone (dashboard change, W06). Must be verified by a strict production smoke run. |
| Redirects (`_redirects`) | Ignored | Cloudflare Bulk Redirects (dashboard), or a stub page with a meta refresh. Extensionless targets (`/retired`) do not work. |
| Extensionless pretty URLs (`/system`) | 404 | Use explicit `.html` URLs everywhere (W05): canonicals, `og:url`, sitemap, links. |
| Preview deployments | None on GitHub Pages | Branch previews are not a GitHub Pages feature; do not assume a preview URL is protected. |

## Verification required

- Run `website-production-smoke` with `strict=true` against
  `https://show-duino.com` after every deploy (the scheduled daily run is
  strict — W06). Until it passes, do not describe the site as having
  CSP/HSTS/frame protection.
- The W002 doc (`docs/WEBSITE_PRODUCTION_DEPLOYMENT_W002.md`) §1/§2/§5 still
  describes Cloudflare Pages as the host and contradicts this decision; it
  needs a rewrite to this host, and its "report-only" CSP wording needs
  reconciling with the verified live policy.

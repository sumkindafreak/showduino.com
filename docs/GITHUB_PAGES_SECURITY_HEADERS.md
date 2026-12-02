# Security headers on GitHub Pages (W04 / W06)

GitHub Pages serves this site (Toby's decision, 2026-12-02, W04). GitHub Pages
has no `_headers` file: **no security header in this repo is applied to the
live site.** This file records exactly what was lost when `_headers` (Cloudflare
Pages format) was deleted, so nobody claims a protection that is not live.

## Lost (were in the deleted `_headers`)

| Header | Was | Now |
|---|---|---|
| `Strict-Transport-Security: max-age=31536000` | Set by `_headers` | Not set by this repo. GitHub Pages serves its own HSTS on its domains; do not claim the repo's value is live. |
| `Content-Security-Policy` (enforced, 4 `sha256-…` hashes) | Set by `_headers` | **Gone.** No CSP header. See "Partial replacement" below. |
| `X-Frame-Options: DENY` | Set by `_headers` | Gone. No meta-tag equivalent. |
| `X-Content-Type-Options: nosniff` | Set by `_headers` | Gone as a repo header. The 2026-10-17 W002 probe found it live and attributed it to a probable Cloudflare zone rule — confirm by live probe, do not assume. |
| `Referrer-Policy: strict-origin-when-cross-origin` | Set by `_headers` | Gone as a repo header. Same Cloudflare zone-rule caveat as above. |
| `Permissions-Policy` | Set by `_headers` | Gone. No meta-tag equivalent. |
| `Cross-Origin-Opener-Policy: same-origin-allow-popups` | Set by `_headers` | Gone. No meta-tag equivalent. |

## Partial replacement (not yet applied — W06/W08 follow-up)

A `<meta http-equiv="Content-Security-Policy" content="…">` tag can carry a
CSP on GitHub Pages, with these limits: it cannot set `frame-ancestors` or
`report-uri`, and it must be added to every page (there is no shared include
in this repo). The CSP directives from the deleted `_headers` (minus
`frame-ancestors 'none'`) are the starting point for that follow-up; it must
be verified by a live probe, not by reading the repo.

## What to verify live after every deploy

Run the **Website production smoke** workflow with `strict=true` against
`https://show-duino.com`. Its expectations must be updated to the GitHub Pages
reality (W06): it must **not** expect a CSP/HSTS/`X-Frame-Options` header from
this repo, and it must record which headers (if any) come from Cloudflare zone
rules. A strict run that still expects the old `_headers` will fail — that
failure means the workflow is out of date, not that the site is broken.

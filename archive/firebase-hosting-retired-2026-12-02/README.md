# Firebase Hosting — retired 2026-12-02

Firebase Hosting was one of three deployment configs claiming to serve
show-duino.com (W04). Toby's decision, 2026-12-02: **GitHub Pages serves the
site; Cloudflare provides the address/DNS for show-duino.com. Firebase
Hosting is retired; Cloudflare Pages is not used.**

- `firebase.json` here configured Firebase Hosting (`"public": "."`, `/api/*`
  rewrites to Stripe Cloud Functions in `functions/`, Firestore rules in
  `firestore.rules`). None of it applies on GitHub Pages.
- The Stripe `/api/*` functions (`createCheckoutSession`, `createPortalSession`,
  `stripeWebhook`) are retired with this config. No paid service is currently
  offered through the site (see `terms.html` / `privacy.html`); do not
  re-enable them without a new decision.
- Nothing was deleted: these files were moved here with `git mv` from the repo
  root on 2026-12-02 so the history is preserved. To restore Firebase Hosting,
  `git mv` them back and follow the (then current) Firebase deploy procedure.
- Caveat: `archive/` is still published by GitHub Pages, so this folder is a
  historical record, not a hiding place. It must never contain secrets. The
  files moved here were checked at retirement and contain no keys (only
  function names, regions and public config) — re-check before any future move.
- Supersedes: `docs/WEBSITE_PRODUCTION_DEPLOYMENT_W002.md` §1 ("Production is
  Cloudflare Pages") and the W04 fix line in `BUG_REVIEW.md` that assumed
  Cloudflare Pages. Source of truth for deployment is now `DEPLOY.md`.

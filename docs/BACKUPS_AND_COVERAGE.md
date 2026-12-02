# Backups and docstring coverage (W21)

## Status

There is no backup tool, parity regenerator, or docstring/coverage check in
this repository. `tools/` holds only: `check-website.mjs`,
`community-api-env.sh`, `csp-inline-hashes.mjs`, `csp-report-scan.cjs`,
`db-test-local.sh`, `production-smoke.mjs`. No file named `backup-dump.sh`
exists here, so no claim about it is made or relied on.

## Backups — manual-only until decided otherwise

- **Database (Supabase):** manual. Supabase dashboard → Database →
  Backups, or `supabase db dump`. No automation, no scheduled verification,
  no restore drill exists. Record each manual backup (date, scope, who) in
  the deploy notes until an automated step is commissioned.
- **Website:** the site is a static GitHub Pages deployment. Rollback is a
  git revert / redeploy of the previous commit on `main`. No separate
  rollback tool exists.
- **Decision needed (Toby):** accept manual-only backups as the control, or
  commission an automated, tested backup step. If automated, the tool must be
  supplied and reviewed before it is cited anywhere.

## Docstring coverage

- PR #91's reported 100% docstring coverage was a CodeRabbit check on the
  PR, not a check in this repo. No docstring standard and no coverage check
  exist here.
- **Decision needed (Toby):** adopt a standard (e.g. JSDoc on every exported
  Studio function) and add a CI check for it, or drop the coverage claim.

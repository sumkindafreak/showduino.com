#!/usr/bin/env node
/* W60: verify every firmware-repo manual link on docs.html still resolves.
 * The firmware repo (sumkindafreak/new_showduino) is out of scope for the
 * website review and is in active editing, so these links rot silently.
 * Run: node tools/check-firmware-docs.mjs
 * Fails (exit 1) when any link is not HTTP 2xx/3xx. Uses GET with a short
 * timeout; GitHub blob URLs redirect, so redirects are followed (max 5).
 * NOTE: this is a live-network check — it must run in CI with network
 * access, not in the offline static-smoke job, unless that job allows it. */
const LINKS = [
  'https://github.com/sumkindafreak/new_showduino/blob/main/docs/manual/SHOWDUINO_USER_MANUAL.md',
  'https://github.com/sumkindafreak/new_showduino/blob/main/docs/manual/SHOWDUINO_QUICK_START.md',
  'https://github.com/sumkindafreak/new_showduino/blob/main/docs/manual/SHOWDUINO_DIRECTOR_OPERATOR_GUIDE.md',
  'https://github.com/sumkindafreak/new_showduino/blob/main/docs/manual/SHOWDUINO_PRE_OPENING_CHECKLIST.md',
  'https://github.com/sumkindafreak/new_showduino/blob/main/docs/manual/SHOWDUINO_BUILD_AND_PARTS_REGISTER.md',
  'https://github.com/sumkindafreak/new_showduino/blob/main/docs/manual/SHOWDUINO_FIRST_SHOW_AND_DOCUMENTATION_GUIDE.md',
  'https://github.com/sumkindafreak/new_showduino/blob/main/docs/hardware-pinout.md',
  // DOC-08: show-file-format.md is LEGACY / SUPERSEDED — kept in the
  // firmware repo as import/migration history, not a current reference.
  // The current SHDO v2 format doc is docs/studio/production-format.md.
  'https://github.com/sumkindafreak/new_showduino/blob/main/docs/studio/production-format.md',
  'https://github.com/sumkindafreak/new_showduino/blob/main/docs/manual/SHOWDUINO_MANUAL_GAPS.md',
  'https://github.com/sumkindafreak/new_showduino',
  'https://github.com/sumkindafreak/showduino.com/blob/main/docs/STUDIO_CREATOR_DEPLOYMENT.md'
];

let failures = 0;
for (const url of LINKS) {
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15000) });
    console.log(`${res.status} ${url}`);
    if (res.status < 200 || res.status >= 400) { failures += 1; console.error(`FAIL: ${url} returned ${res.status}`); }
  } catch (error) {
    failures += 1;
    console.error(`FAIL: ${url} — ${error.message}`);
  }
}
if (failures) { console.error(`${failures} firmware-doc link(s) failed.`); process.exit(1); }
console.log(`PASS: ${LINKS.length} firmware-doc links resolve.`);

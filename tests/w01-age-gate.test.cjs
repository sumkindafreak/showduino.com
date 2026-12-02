// W01: 14+ age gate. Registration without confirmation must be refused, and the
// server-side gate must exist. Static checks (no network, no Supabase).
// Run: node tests/w01-age-gate.test.cjs
const fs = require('node:fs');
const assert = require('node:assert/strict');

const accountHtml = fs.readFileSync('account.html', 'utf8');
assert.match(accountHtml, /id="register-age-confirm"/, 'register form needs the 14+ checkbox');
assert.match(accountHtml, /I am 14 years old or older/, 'checkbox label must state 14+');
assert.match(accountHtml, /id="age-confirm-panel"/, 'Google post-OAuth interstitial must exist');
assert.match(accountHtml, /14 or older/, 'account page must state 14+');

const accountPage = fs.readFileSync('js/account-page.js', 'utf8');
assert.match(accountPage, /registerAgeConfirm\?\.checked/, 'handleRegister must check the checkbox');
assert.match(accountPage, /showAgeInterstitialIfNeeded/, 'Google returnees must hit the interstitial gate');

const service = fs.readFileSync('js/cloud/supabase-service.js', 'utf8');
assert.match(service, /ageConfirmed !== true/, 'register() must refuse without confirmation');
assert.match(service, /confirm_age/, 'service must call the confirm_age RPC');
assert.match(service, /can_participate/, 'service must call the can_participate RPC');
assert.match(service, /confirmAge, getAgeConfirmation, requireAgeConfirmed/, 'age-gate API must be exported');
assert.match(service, /await requireAgeConfirmed\(\);\n    const profile = await getCreatorProfile/, 'publishCreatorProfile must require age confirmation');
assert.match(service, /await requireAgeConfirmed\(\);\n    if \(!window\.HauntSyncShare\)/, 'publishSharedShow must require age confirmation');

const migration = fs.readFileSync('supabase/migrations/20261202120000_w01_age_gate_14plus.sql', 'utf8');
assert.match(migration, /age_confirmed_at timestamptz/, 'migration must add age_confirmed_at');
assert.match(migration, /create or replace function public\.confirm_age/, 'migration must define confirm_age');
assert.match(migration, /create or replace function public\.can_participate/, 'migration must define can_participate');
assert.match(migration, /enforce_age_on_publish/, 'migration must block publishing server-side');

for (const page of ['terms.html', 'privacy.html']) {
  const html = fs.readFileSync(page, 'utf8');
  assert.match(html, /14 years old or older/, `${page} must state the 14+ minimum`);
}
console.log('W01 age gate: registration refusal, interstitial, RPCs, triggers and legal text present.');

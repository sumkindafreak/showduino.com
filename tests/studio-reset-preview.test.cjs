// W33: clicking #studio-reset-preview-button must issue NO api.* hardware calls.
// Run: node tests/studio-reset-preview.test.cjs
// NOTE: this is a static guard test — it asserts app.js contains no listener
// wiring panic() to #studio-reset-preview-button. The live-browser assertion
// (click the button with a device connected, assert no api calls) must be run
// manually; see BUG_REVIEW W33 (ordering bug reported, not observed live).
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const appJs = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
assert.ok(!/studio-reset-preview-button[\s\S]{0,200}panic/.test(appJs),
  'app.js still wires panic() to #studio-reset-preview-button');
assert.ok(!/addEventListener\('click',\s*panic\)/.test(appJs) ||
  !appJs.includes('studio-reset-preview-button'),
  'app.js still registers a panic click listener for the reset-preview button');
console.log('W33 guard OK: Reset Preview issues no panic path in app.js');

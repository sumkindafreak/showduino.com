// W31: shape-only check — config/runtime-config.example.js must contain every
// key path present in config/runtime-config.js (values ignored, so the live
// publishable key is never compared or printed). Run: node tests/runtime-config-shape.test.cjs
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
function keyPaths(obj, prefix, out) {
  for (const key of Object.keys(obj)) {
    const p = prefix ? prefix + '.' + key : key;
    out.add(p);
    if (obj[key] && typeof obj[key] === 'object') keyPaths(obj[key], p, out);
  }
  return out;
}
function loadConfig(file) {
  const src = fs.readFileSync(path.join(root, file), 'utf8');
  const sandbox = { window: {} };
  // eslint-disable-next-line no-new-func
  new Function('window', src)(sandbox.window);
  return sandbox.window.SHOWDUINO_CONFIG;
}
const live = loadConfig('config/runtime-config.js');
const example = loadConfig('config/runtime-config.example.js');
const liveKeys = keyPaths(live, '', new Set());
const exampleKeys = keyPaths(example, '', new Set());
for (const k of liveKeys) assert.ok(exampleKeys.has(k), 'example config missing key: ' + k);
// The example may carry extra documented keys (e.g. googleCallback.allowlistOrigins
// added by W39 before the live file gains it); that is allowed, drift the other way is not.
assert.strictEqual(example.environment, 'development', 'example environment must be development');
assert.strictEqual(example.supabase.url, '', 'example supabase.url must be blank');
assert.strictEqual(example.supabase.publishableKey, '', 'example supabase.publishableKey must be blank');
console.log('runtime-config shape OK (' + liveKeys.size + ' live keys present in example)');

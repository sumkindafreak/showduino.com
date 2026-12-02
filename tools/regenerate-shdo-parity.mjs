#!/usr/bin/env node
/* W64: regenerate the canonical SHDO from a fixture Studio project and diff
 * it against the committed fixture. The Studio <-> P4 SHDO round-trip
 * previously had parity tests that compared a FIXED fixture, so a real
 * Studio project could drift from the canonical format undetected (W12/W38).
 *
 *   node tools/regenerate-shdo-parity.mjs            # regenerate + diff, exit 1 on drift
 *   node tools/regenerate-shdo-parity.mjs --write    # overwrite the committed fixture
 *   node tools/regenerate-shdo-parity.mjs --check    # CI mode: diff only, exit 1 on drift
 *
 * Fixture source of truth: tests/fixtures/shdo-parity-canonical.shdo.
 * Canonical builder: SHDOModel (js/shdo_model.js) + ShowduinoPackage.toShdo()
 * (js/studio-package.js), entry points confirmed against
 * tests/studio-shdo-v2.test.cjs.
 *
 * ADAPTED at apply time: the patch as authored used ESM `import` for the two
 * modules, but they are browser-global scripts (window.SHDOModel /
 * window.ShowduinoPackage), not ESM modules — an import would fail. This tool
 * therefore loads them with vm.runInContext, exactly like
 * tests/studio-shdo-v2.test.cjs does. Do not invent a coverage claim: this
 * tool checks one canonical fixture, not the whole Studio surface.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixturePath = path.join(root, 'tests', 'fixtures', 'shdo-parity-canonical.shdo');
const write = process.argv.includes('--write');

// Mirror the harness in tests/studio-shdo-v2.test.cjs: the model/package
// modules are browser-oriented, so run them in a vm context with a window
// global instead of importing them as ESM.
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  crypto: webcrypto,
  location: { protocol: 'http:', origin: 'http://192.168.4.1' },
  document: {
    addEventListener() {},
    querySelector() { return null; },
    getElementById() { return null; },
    createElement() { return {}; },
    body: { appendChild() {} }
  },
  alert: () => {},
  fetch: async () => { throw new Error('network not used by parity regenerator'); },
  CustomEvent: class CustomEvent {
    constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
  }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
function load(rel) {
  vm.runInContext(readFileSync(path.join(root, rel), 'utf8'), sandbox, { filename: rel });
}
load('js/shdo_model.js');
load('js/studio-package.js');

const SHDOModel = sandbox.SHDOModel;
const toShdo = sandbox.ShowduinoPackage?.toShdo;
if (!SHDOModel?.createProject || typeof toShdo !== 'function') {
  console.error('FAIL: expected SHDOModel.createProject and ShowduinoPackage.toShdo exports were not found.');
  console.error('Check tests/studio-shdo-v2.test.cjs for the canonical entry points and fix the loader in this tool.');
  process.exit(2);
}

function buildFixtureProject() {
  const project = SHDOModel.createProject('Parity Fixture');
  // W64: the fixture must be deterministic — createProject/createTrack mint
  // random UUIDs and timestamps, which would make --check fail on every run.
  // Pin them so the regenerated output is byte-stable.
  project.id = '00000000-0000-4000-8000-000000000000';
  project.createdAt = '2026-12-02T00:00:00.000Z';
  project.updatedAt = '2026-12-02T00:00:00.000Z';
  const track = SHDOModel.createTrack('audio', 'Audio Track 1', 0);
  track.id = '00000000-0000-4000-8000-000000000002';
  project.tracks = [track];
  project.clips = [{
    id: '00000000-0000-4000-8000-000000000001',
    trackId: track.id,
    type: 'audio',
    label: 'Parity clip',
    startMs: 0,
    durationMs: 1000,
    params: { file: 'scream.wav', volume: 100 }
  }];
  return project;
}

const canonicalRaw = toShdo(buildFixtureProject());
// W64: toShdo re-stamps the project id and createdAt/updatedAt on every call,
// so pinning them in buildFixtureProject alone is not enough — normalise the
// serialised output too, or --check would fail on every run. These are
// metadata fields, not format content; the fixture still diffs on any real
// Studio export-path change.
let canonical = typeof canonicalRaw === 'string' ? JSON.parse(canonicalRaw) : canonicalRaw;
if (canonical?.project) {
  canonical.project.id = '00000000-0000-4000-8000-000000000000';
  canonical.project.createdAt = '2026-12-02T00:00:00.000Z';
  canonical.project.updatedAt = '2026-12-02T00:00:00.000Z';
}
const text = JSON.stringify(canonical, null, 2) + '\n';
if (write) {
  writeFileSync(fixturePath, text);
  console.log(`Wrote ${fixturePath}`);
  process.exit(0);
}
let committed;
try {
  committed = readFileSync(fixturePath, 'utf8');
} catch {
  console.error(`FAIL: committed fixture missing: ${fixturePath}. Run with --write once, review the diff, then commit it.`);
  process.exit(1);
}
if (committed !== text) {
  console.error('FAIL: regenerated canonical SHDO differs from the committed fixture.');
  console.error(`Diff: node tools/regenerate-shdo-parity.mjs --write (review first) vs ${fixturePath}`);
  console.error('Regenerated output (first 2000 chars):\n' + text.slice(0, 2000));
  process.exit(1);
}
console.log('PASS: regenerated canonical SHDO matches the committed fixture.');

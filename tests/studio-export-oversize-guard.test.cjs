/* Export oversize guard (V01 export-error semantics): Export .shdo must
 * REFUSE a production whose canonical export exceeds the P4's 48 KiB
 * Persist-to-SD limit, instead of warning and downloading a file the P4
 * will refuse. A fitting production must still download. RAM deploy is
 * unaffected (it never persists the file) and is not exercised here.
 *
 * Time Machine's canonical Studio export is 69,403 B (see
 * IMPLEMENTATION_STUDIO_2026-12-07 §5); first-audio-test fits. */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

global.window = global;
global.crypto = require('crypto').webcrypto;
global.location = { protocol: 'http:', origin: 'http://192.168.4.1' };

// --- Minimal browser/storage stubs ---------------------------------------
const store = new Map();
global.localStorage = {
  getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
  setItem: (k, v) => { store.set(String(k), String(v)); },
  removeItem: (k) => { store.delete(String(k)); },
  key: (i) => [...store.keys()][i] || null,
  get length() { return store.size; },
};
global.sessionStorage = {
  getItem: () => null, setItem: () => {}, removeItem: () => {},
};
const downloads = [];
global.document = {
  addEventListener() {},
  querySelector() { return null; },
  getElementById() { return null; },
  createElement() {
    return { click() { downloads.push(this); }, remove() {} };
  },
  body: { appendChild() {}, removeChild() {}, classList: { add() {}, remove() {} } },
  title: '',
};
global.alert = () => {};
global.CustomEvent = class CustomEvent {
  constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
};
global.dispatchEvent = () => true;
global.addEventListener = () => {};
global.Blob = class Blob {
  constructor(parts) { this.content = parts.map((p) => String(p)).join(''); }
};
global.URL = {
  createObjectURL: (blob) => { downloads.blob = blob; return 'blob:stub'; },
  revokeObjectURL: () => {},
};
const logLines = [];
global.studioLog = (message, level) => { logLines.push(`${level || 'INFO'}: ${message}`); };

const load = (path) => vm.runInThisContext(fs.readFileSync(path, 'utf8'), { filename: path });
load('js/showduino-pixel-constants.js');
load('js/shdo_model.js');
load('js/showduino-pixel-authoring.js');
load('js/studio-package.js');
load('js/showduino-mosfet-authoring.js');
load('js/studio-audio-check.js');
load('js/studio-firmware-limits.js');
load('js/studio-projects.js');

const fixture = (name) => JSON.parse(fs.readFileSync(`tests/fixtures/${name}`, 'utf8'));

// Time Machine: canonical Studio export must be REFUSED, nothing downloaded.
const timeMachine = ShowduinoPackage.fromShdo(fixture('time-machine-first-journey.shdo'));
const timeMachineDoc = ShowduinoPackage.toShdo(timeMachine);
const timeMachineReport = ShowduinoFirmwareLimits.inspect(timeMachineDoc);
console.log(`Time Machine canonical export: ${timeMachineReport.fileBytes} B (limit ${ShowduinoFirmwareLimits.LIMITS.fileBytes} B)`);
assert.ok(timeMachineReport.fileBytes > ShowduinoFirmwareLimits.LIMITS.fileBytes, 'fixture precondition: Time Machine export exceeds 48 KiB');
assert.ok(timeMachineReport.problems.some((p) => p.field === 'fileBytes'), 'fixture precondition: inspect flags fileBytes');
global.state = { project: timeMachine };
assert.throws(
  () => ShowduinoProjects.exportCurrentProject(),
  (error) => /Persist to SD accepts up to 48 KB/.test(error.message),
  'oversize export must throw naming the size and the limit',
);
assert.strictEqual(downloads.length, 0, 'oversize export must not download a file');

// first-audio-test: a fitting production must still download.
const fitting = ShowduinoPackage.fromShdo(fixture('first-audio-test.shdo'));
const fittingDoc = ShowduinoPackage.toShdo(fitting);
const fittingReport = ShowduinoFirmwareLimits.inspect(fittingDoc);
console.log(`first-audio-test canonical export: ${fittingReport.fileBytes} B (limit ${ShowduinoFirmwareLimits.LIMITS.fileBytes} B)`);
assert.ok(!fittingReport.problems.some((p) => p.field === 'fileBytes'), 'fixture precondition: fitting export has no fileBytes problem');
global.state = { project: fitting };
const exported = ShowduinoProjects.exportCurrentProject();
assert.ok(exported, 'fitting export returns the exported document');
assert.strictEqual(downloads.length, 1, 'fitting export downloads exactly one file');
assert.ok(downloads[0].download.endsWith('.shdo'), `download is a .shdo file (got ${downloads[0].download})`);
assert.ok(downloads.blob.content.length <= ShowduinoFirmwareLimits.LIMITS.fileBytes, 'downloaded file fits the 48 KiB limit');
assert.doesNotThrow(() => JSON.parse(downloads.blob.content), 'downloaded file is valid JSON');

console.log('Export oversize guard: Time Machine refused, fitting export downloads.');
// studio-projects.js starts an autosave setInterval at load; exit explicitly.
process.exit(0);

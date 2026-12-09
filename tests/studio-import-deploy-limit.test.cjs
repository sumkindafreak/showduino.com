/* AUD-L05: Studio import accepts files up to 5 MB while the P4 Persist to SD
 * limit is 48 KB — import success must not imply deployability. The import
 * path (js/studio-projects.js importProject) inspects the exported show
 * against the P4 limits and warns when it is over 48 KB. This test checks
 * the wiring statically (importProject has no DOM-free harness: it needs
 * FileReader and local storage) and checks the underlying mechanism
 * functionally: an oversized show is flagged fileBytes by inspect(). */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const { webcrypto } = require('crypto');
global.window = global; global.crypto = webcrypto;
global.document = { addEventListener() {}, querySelector() { return null; }, getElementById() { return null; }, createElement() { return {}; }, body: { appendChild() {} } };
global.CustomEvent = class { constructor(t, i = {}) { this.type = t; this.detail = i.detail; } };
for (const f of ['js/shdo_model.js', 'js/showduino-pixel-authoring.js', 'js/studio-package.js', 'js/studio-firmware-limits.js']) vm.runInThisContext(fs.readFileSync(f, 'utf8'), { filename: f });

const projects = fs.readFileSync('js/studio-projects.js', 'utf8');
assert.ok(projects.includes('IMPORT_MAX_BYTES = 5 * 1048576'), 'import still caps input at 5 MB (parsing guard)');
assert.ok(projects.includes('AUD-L05'), 'import path notes the AUD-L05 deploy-limit gap');
assert.ok(projects.includes("report.problems.some((p) => p.field === 'fileBytes')"), 'import inspects the exported show for the fileBytes problem');
assert.ok(projects.includes('over the P4'), 'import warns with the P4 deploy limit when the show is oversized');

// Functional half: the inspect() the warning relies on flags an oversized show.
const L = ShowduinoFirmwareLimits;
const big = ShowduinoPackage.toShdo((() => {
  const p = SHDOModel.createProject('Big show');
  p.assets = {}; p.scenes = []; p.globalSettings = {}; p.metadata = {};
  const au = SHDOModel.createTrack('audio', 'Audio', 0);
  p.tracks.push(au);
  for (let i = 0; i < 100; i++) {
    const c = SHDOModel.createClip(au.id, 'audio', i * 1000 + 500, 900, `Sting ${i}`);
    c.routing.nodeId = 'audio-node';
    Object.assign(c.params, { file: `sting${i % 9}.wav`, volume: 80 });
    p.clips.push(c);
  }
  return p;
})());
const report = L.inspect(big);
assert.ok(report.fileBytes > L.LIMITS.fileBytes, `oversized show is ${(report.fileBytes / 1024).toFixed(1)} KB, over the 48 KB limit`);
assert.ok(report.problems.some((p) => p.field === 'fileBytes'), 'oversized show is flagged fileBytes by inspect()');
console.log('AUD-L05 import deploy-limit warning: wiring present in importProject; oversized show flagged at ' + (report.fileBytes / 1024).toFixed(1) + ' KB.');

/* AUD-H23: pixel "line" 1-32 was a Studio-only fiction.
 * Firmware has one general-purpose show line (P4 GPIO23); neither compiler
 * reads `line`, so "L1"/"L2" clips always landed on the same strip. Studio
 * now offers a single line: the constant is 1, imported line values are
 * normalised to 1, and the deploy compiler already warns when a legacy clip
 * still carries a line other than 1.
 * DECISION FOR TOBY TO CONFIRM: the `line` field is kept (forced to 1) so
 * old projects still import, rather than being deleted from the format. */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const { webcrypto } = require('crypto');

global.window = global;
global.crypto = webcrypto;
global.location = { protocol: 'http:', origin: 'http://192.168.4.1' };
global.document = {
  addEventListener() {}, querySelector() { return null; }, getElementById() { return null; },
  createElement() { return {}; }, body: { appendChild() {} }
};
global.alert = () => {};
global.fetch = async () => { throw new Error('network not used by this test'); };
global.CustomEvent = class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };
global.setTimeout = setTimeout;
global.clearTimeout = clearTimeout;
const load = (path) => vm.runInThisContext(fs.readFileSync(path, 'utf8'), { filename: path });
load('js/showduino-pixel-constants.js');
load('js/shdo_model.js');
load('js/showduino-pixel-authoring.js');
load('js/studio-package.js');
load('js/showduino-mosfet-authoring.js');
load('js/studio-deploy.js');

// The single physical line: min and max are both 1.
assert.strictEqual(ShowduinoPixelConstants.PIXEL_LINE_MIN, 1);
assert.strictEqual(ShowduinoPixelConstants.PIXEL_LINE_MAX, 1);

// Imported clips that claimed lines 2-32 are normalised to the one line
// their cues always landed on; real addressing is startPixel + length.
for (const line of [2, 7, 16, 32]) {
  const migrated = ShowduinoPixelAuthoring.migratePixelParams({ line, startPixel: 0, length: 10, effect: 'SOLID' });
  assert.strictEqual(migrated.line, 1, `imported line ${line} must normalise to 1, got ${migrated.line}`);
  assert.strictEqual(migrated.startPixel, 0);
  assert.strictEqual(migrated.length, 10);
}
assert.strictEqual(SHDOModel._defaultParams('pixel').line, 1);

// A legacy hand-authored .shdo clip that still carries line 5 compiles to
// the same segment it always did (startPixel/length on the single strip)
// and warns instead of silently pretending L5 is a separate output.
// (A clip that goes through Studio's own migrate/save path is normalised
// to line 1 before export, so the warning only fires for hand-authored
// files that bypass migration.)
const legacyPlan = ShowduinoDeploy.compileShdoForStage({
  schema: ShowduinoPackage.SCHEMA_NAME,
  devices: [{ id: 'p4', type: 'p4-pixel-line', binding: { route: 'p4-show-pixels', nodeId: 'p4', pixelStart: 0, pixelCount: 10 } }],
  clips: [{ id: 'c1', name: 'Flash', type: 'pixel', startMs: 1000, durationMs: 2000, enabled: true,
    targetDeviceId: 'p4',
    action: { type: 'pixel', targetDeviceId: 'p4', params: { line: 5, startPixel: 0, length: 10, effect: 'SOLID' } } }]
});
assert.ok(legacyPlan.ok, legacyPlan.errors.join('; '));
assert.ok(legacyPlan.commands.some((item) => item.command === 'PIXEL:SEGMENT:0:RANGE:0:10'), 'legacy line-5 clip still addresses the single strip');
assert.ok(legacyPlan.warnings.some((warning) => /legacy pixel line 5 is not a separate output/.test(warning)), legacyPlan.warnings.join('; '));

console.log('Pixel line (AUD-H23): one physical line (PIXEL_LINE_MAX 1); imported lines 2-32 normalise to 1; legacy clips warn instead of pretending a separate output exists.');

/* AUD-H09: lamps are authorable in Studio.
 * A lamp track/clip type exists, Studio export routes lamp/lighting/fx clips
 * to lamp-node, and compileShdoForStage compiles them exactly the way the
 * firmware compiler (shdoCompileLamp) does: IGNITE / EXTINGUISH / FX with
 * BRI=, plus EXTINGUISH at the end of a timed clip. Unknown lamp effects are
 * refused instead of being exported as a cue the P4 would reject.
 * AUD-M34: SPD=/INT=/RAND= are emitted when they differ from the defaults
 * (50/100/0), on both compilers — the node parses them but both compilers
 * used to drop them. */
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

const commandsFor = (plan) => plan.commands.map((item) => `${item.timeMs}:${item.command}`);

// --- Model: a lamp track/clip type exists with firmware-valid defaults. ---
assert.deepStrictEqual(SHDOModel._defaultParams('lamp'), { effect: 'IGNITE', brightness: 80 });
const lampTrack = SHDOModel.createTrack('lamp', 'Lamp', 0);
assert.strictEqual(lampTrack.type, 'lamp');
assert.ok(lampTrack.color);
const lampClip = SHDOModel.createClip(lampTrack.id, 'lamp', 0, 0, 'Ignite');
assert.strictEqual(lampClip.params.effect, 'IGNITE');
assert.strictEqual(lampClip.params.brightness, 80);

// --- Export: lamp/lighting/fx clips derive a lamp-node device. ---
for (const type of ['lamp', 'lighting', 'fx']) {
  const project = SHDOModel.createProject(`Lamp ${type}`);
  project.assets = {}; project.scenes = []; project.globalSettings = {}; project.metadata = {};
  const track = SHDOModel.createTrack(type, `${type} track`, 0);
  const clip = SHDOModel.createClip(track.id, type, 1000, 0, 'Ignite');
  clip.routing.nodeId = 'LAMP-01';
  clip.params = { effect: 'IGNITE', brightness: 80 };
  project.tracks.push(track); project.clips.push(clip);
  const shdo = ShowduinoPackage.toShdo(project);
  const device = shdo.devices.find((item) => item.id === shdo.clips[0].targetDeviceId);
  assert.ok(device, `${type}: a device is derived`);
  assert.strictEqual(device.type, 'lamp', `${type}: device type is lamp, got ${device.type}`);
  assert.strictEqual(device.binding.route, 'lamp-node', `${type}: binding route is lamp-node, got ${device.binding.route}`);
  assert.strictEqual(device.binding.nodeId, 'LAMP-01');
  assert.deepStrictEqual(ShowduinoPackage.validateShdo(shdo).errors, [], `${type}: exported lamp production validates`);
}

// --- Deploy: compileLamp mirrors shdoCompileLamp. ---
function lampShdo(clips) {
  return {
    schema: ShowduinoPackage.SCHEMA_NAME,
    devices: [{ id: 'lamp-node', type: 'lamp', binding: { route: 'lamp-node', nodeId: 'LAMP-01' } }],
    clips: clips.map(([id, name, startMs, durationMs, params], index) => ({
      id, name, type: 'lamp', startMs, durationMs, enabled: true,
      targetDeviceId: 'lamp-node',
      action: { type: 'lamp', targetDeviceId: 'lamp-node', params }
    }))
  };
}

let plan = ShowduinoDeploy.compileShdoForStage(lampShdo([
  ['c1', 'Ignite', 1000, 0, { effect: 'IGNITE' }],
  ['c2', 'Flame', 2000, 0, { effect: 'UNSTABLE', brightness: 80 }],
  ['c3', 'Flare', 3000, 5000, { effect: 'FLARE', brightness: 100 }],
  ['c4', 'Out', 9000, 0, { effect: 'EXTINGUISH' }]
]));
assert.ok(plan.ok, plan.errors.join('; '));
assert.deepStrictEqual(commandsFor(plan), [
  '1000:LAMP:NODE:LAMP-01:IGNITE',
  '2000:LAMP:NODE:LAMP-01:FX:UNSTABLE:BRI=80',
  '3000:LAMP:NODE:LAMP-01:FX:FLARE:BRI=100',
  '8000:LAMP:NODE:LAMP-01:EXTINGUISH',
  '9000:LAMP:NODE:LAMP-01:EXTINGUISH'
]);

// Brightness mirrors the firmware rescale (0-255 -> 0-100) with fallback 80.
plan = ShowduinoDeploy.compileShdoForStage(lampShdo([
  ['c1', 'Full', 0, 0, { effect: 'SOLID', brightness: 255 }],
  ['c2', 'Mid', 1000, 0, { effect: 'SOLID', brightness: 200 }],
  ['c3', 'Over', 2000, 0, { effect: 'SOLID', brightness: 300 }]
]));
assert.ok(plan.ok, plan.errors.join('; '));
assert.deepStrictEqual(commandsFor(plan), [
  '0:LAMP:NODE:LAMP-01:FX:SOLID:BRI=100',
  '1000:LAMP:NODE:LAMP-01:FX:SOLID:BRI=78',
  '2000:LAMP:NODE:LAMP-01:FX:SOLID:BRI=80'
]);

// Effect tokens are canonicalised like shdoEffectToken, and the firmware
// aliases resolve; an unknown effect (including the old fx default
// 'custom') is refused instead of compiling to a cue the P4 rejects.
plan = ShowduinoDeploy.compileShdoForStage(lampShdo([
  ['c1', 'Burning', 0, 0, { effect: 'burning' }],
  ['c2', 'Steady', 1000, 0, { effect: 'steady flame' }]
]));
assert.ok(plan.ok, plan.errors.join('; '));
assert.deepStrictEqual(commandsFor(plan), [
  '0:LAMP:NODE:LAMP-01:FX:STEADY_FLAME:BRI=80',
  '1000:LAMP:NODE:LAMP-01:FX:STEADY_FLAME:BRI=80'
]);
plan = ShowduinoDeploy.compileShdoForStage(lampShdo([
  ['c1', 'Custom', 0, 0, { effect: 'custom' }]
]));
assert.strictEqual(plan.ok, false);
assert.ok(plan.errors.some((error) => /unsupported lamp effect/i.test(error)), plan.errors.join('; '));

// A lamp clip with no lamp-node binding is refused, and a lamp clip with
// an invalid node id is refused too (AUD-L04 fixed: the firmware compiler
// no longer degrades a typo'd id to a broadcast to every lamp).
plan = ShowduinoDeploy.compileShdoForStage({
  schema: ShowduinoPackage.SCHEMA_NAME,
  devices: [{ id: 'pixel-1', type: 'pixel-node', binding: { route: 'pixel-node', nodeId: 'LED-01' } }],
  clips: [{ id: 'c1', name: 'Ignite', type: 'lamp', startMs: 0, durationMs: 0, enabled: true,
    targetDeviceId: 'pixel-1', action: { type: 'lamp', targetDeviceId: 'pixel-1', params: { effect: 'IGNITE' } } }]
});
assert.strictEqual(plan.ok, false);
assert.ok(plan.errors.some((error) => /lamp-node/.test(error)), plan.errors.join('; '));
plan = ShowduinoDeploy.compileShdoForStage({
  schema: ShowduinoPackage.SCHEMA_NAME,
  devices: [{ id: 'lamp-x', type: 'lamp', binding: { route: 'lamp-node', nodeId: 'LANTERN-9' } }],
  clips: [{ id: 'c1', name: 'Ignite', type: 'lamp', startMs: 0, durationMs: 0, enabled: true,
    targetDeviceId: 'lamp-x', action: { type: 'lamp', targetDeviceId: 'lamp-x', params: { effect: 'IGNITE' } } }]
});
assert.strictEqual(plan.ok, false);
assert.ok(plan.errors.some((error) => /not LAMP-<1-4 digits>/.test(error)), plan.errors.join('; '));
// An empty nodeId still means broadcast — that is the deliberate
// no-target form, not a typo.
plan = ShowduinoDeploy.compileShdoForStage({
  schema: ShowduinoPackage.SCHEMA_NAME,
  devices: [{ id: 'lamp-b', type: 'lamp', binding: { route: 'lamp-node', nodeId: '' } }],
  clips: [{ id: 'c1', name: 'Ignite', type: 'lamp', startMs: 0, durationMs: 0, enabled: true,
    targetDeviceId: 'lamp-b', action: { type: 'lamp', targetDeviceId: 'lamp-b', params: { effect: 'IGNITE' } } }]
});
assert.ok(plan.ok, plan.errors.join('; '));
assert.deepStrictEqual(commandsFor(plan), ['0:LAMP:NODE:IGNITE']);

// Log/test clips compile to single INTERNAL cues (firmware shdoCompile
// test/log branch) and need no device.
plan = ShowduinoDeploy.compileShdoForStage({
  schema: ShowduinoPackage.SCHEMA_NAME,
  devices: [],
  clips: [
    { id: 'show-end', name: 'complete', type: 'log', startMs: 22000, durationMs: 0, enabled: true, action: { type: 'log', params: {} } },
    { id: 't1', name: 'check', type: 'test', startMs: 23000, durationMs: 0, enabled: true, action: { type: 'test', params: { file: 'marker.wav' } } }
  ]
});
assert.ok(plan.ok, plan.errors.join('; '));
assert.deepStrictEqual(commandsFor(plan), [
  '22000:INTERNAL:LOG:show-end:complete',
  '23000:INTERNAL:TEST:t1:marker.wav'
]);

// AUD-M34: authored lamp speed/intensity/randomness reach the node.
// Each is emitted only when it differs from the default (50/100/0);
// defaults stay silent, so the wire command stays inside the 63-char
// timeline cap for the longest tokens.
plan = ShowduinoDeploy.compileShdoForStage(lampShdo([
  ['c1', 'Fast flicker', 0, 0, { effect: 'FLICKER', brightness: 80, speed: 80, intensity: 60, randomness: 30 }],
  ['c2', 'Plain flicker', 1000, 0, { effect: 'FLICKER', brightness: 80 }],
  ['c3', 'Fast only', 2000, 0, { effect: 'FLICKER', brightness: 80, speed: 20 }]
]));
assert.ok(plan.ok, plan.errors.join('; '));
assert.deepStrictEqual(commandsFor(plan), [
  '0:LAMP:NODE:LAMP-01:FX:FLICKER:BRI=80:SPD=80:INT=60:RAND=30',
  '1000:LAMP:NODE:LAMP-01:FX:FLICKER:BRI=80',
  '2000:LAMP:NODE:LAMP-01:FX:FLICKER:BRI=80:SPD=20'
]);

console.log('Lamp authoring (AUD-H09): lamp track/clip type, lamp-node export for lamp/lighting/fx, deploy mirrors shdoCompileLamp, unknown effects refused, log/test compile to INTERNAL cues.');
console.log('AUD-M34: authored lamp speed/intensity/randomness are emitted as SPD=/INT=/RAND=; defaults stay silent.');

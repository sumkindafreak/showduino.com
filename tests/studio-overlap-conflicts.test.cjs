const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const { webcrypto } = require('crypto');

// AUD-M32: concurrent effects on the same target used to resolve
// silently, last-wins, with no conflict detection — overlapping pixel
// ranges ("Overlap is allowed. Later slot IDs win"), a MOSFET command
// overwriting the channel mode, a lamp FX replacing the running one.
// Last-wins is defined behaviour, so this is a warning, not an error:
// layering is legitimate, but the author must see which clips fight
// over the same pixels, channel or lamp at the same time.

global.window = global;
global.crypto = webcrypto;
global.location = { protocol: 'http:', origin: 'http://192.168.4.1' };
global.document = {
  addEventListener() {},
  querySelector() { return null; },
  getElementById() { return null; },
  createElement() { return {}; },
  body: { appendChild() {} }
};
global.alert = () => {};
global.fetch = async () => { throw new Error('network not used by compiler test'); };
global.CustomEvent = class CustomEvent {
  constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
};
global.setTimeout = setTimeout;
global.clearTimeout = clearTimeout;

function load(path) {
  vm.runInThisContext(fs.readFileSync(path, 'utf8'), { filename: path });
}

load('js/showduino-pixel-authoring.js');
load('js/showduino-mosfet-authoring.js');
load('js/shdo_model.js');
load('js/studio-package.js');
load('js/studio-deploy.js');

function pixelClip(id, name, startMs, durationMs, startPixel, length) {
  return {
    id, name, type: 'pixel', targetDeviceId: 'p4-line', startMs, durationMs, enabled: true,
    params: { effect: 'SOLID', startPixel, length, r: 255, g: 0, b: 0 }
  };
}
function pixelShow(clips) {
  return {
    schema: 'showduino-production-v2',
    devices: [{ id: 'p4-line', type: 'pixel', binding: { route: 'p4-show-pixels', pixelStart: 0, pixelCount: 100 } }],
    clips
  };
}

const overlap = ShowduinoDeploy.compileShdoForStage(pixelShow([
  pixelClip('a', 'Wash', 0, 60000, 0, 10),
  pixelClip('b', 'Chase', 5000, 5000, 5, 10)
]));
assert.ok(overlap.ok, `overlapping pixel clips still compile: ${overlap.errors.join('; ')}`);
assert.ok(overlap.warnings.some((w) => /"Wash" \(0–60000ms\) and "Chase" \(5000–10000ms\) overlap on pixels 5\.\.9/.test(w)),
  `pixel range overlap warns naming both clips: ${overlap.warnings.join(' | ')}`);

const disjointRange = ShowduinoDeploy.compileShdoForStage(pixelShow([
  pixelClip('a', 'Wash', 0, 60000, 0, 10),
  pixelClip('b', 'Chase', 5000, 5000, 10, 10)
]));
assert.ok(!disjointRange.warnings.some((w) => /overlap/.test(w)), 'disjoint ranges stay quiet');

const disjointTime = ShowduinoDeploy.compileShdoForStage(pixelShow([
  pixelClip('a', 'Wash', 0, 5000, 0, 10),
  pixelClip('b', 'Chase', 5000, 5000, 5, 10)
]));
assert.ok(!disjointTime.warnings.some((w) => /overlap/.test(w)), 'sequential clips stay quiet');

function mosfetClip(id, name, startMs, durationMs, out) {
  return {
    id, name, type: 'mosfet', targetDeviceId: 'smoke', startMs, durationMs, enabled: true,
    params: { out, mode: 'pulse', duty: 100, pulseMs: 500, safeOff: true }
  };
}
function mosfetShow(clips) {
  return {
    schema: 'showduino-production-v2',
    devices: [{ id: 'smoke', type: 'mosfet', binding: { route: 'mosfet-node', nodeId: 'MOSFET-01' } }],
    clips
  };
}
const mosfetOverlap = ShowduinoDeploy.compileShdoForStage(mosfetShow([
  mosfetClip('a', 'Long pulse', 0, 60000, 'out1'),
  mosfetClip('b', 'Short level', 5000, 5000, 'out1')
]));
assert.ok(mosfetOverlap.warnings.some((w) => /"Long pulse" \(0–60000ms\) and "Short level" \(5000–10000ms\) overlap on channel out1/.test(w)),
  `MOSFET channel overlap warns: ${mosfetOverlap.warnings.join(' | ')}`);
const mosfetOtherChannel = ShowduinoDeploy.compileShdoForStage(mosfetShow([
  mosfetClip('a', 'Long pulse', 0, 60000, 'out1'),
  mosfetClip('b', 'Short level', 5000, 5000, 'out2')
]));
assert.ok(!mosfetOtherChannel.warnings.some((w) => /overlap/.test(w)), 'different MOSFET channels stay quiet');

function lampClip(id, name, startMs, durationMs) {
  return {
    id, name, type: 'lamp', targetDeviceId: 'lamp-node', startMs, durationMs, enabled: true,
    params: { effect: 'FLICKER', brightness: 80 }
  };
}
function lampShow(clips) {
  return {
    schema: 'showduino-production-v2',
    devices: [{ id: 'lamp-node', type: 'lamp', binding: { route: 'lamp-node', nodeId: 'LAMP-01' } }],
    clips
  };
}
const lampOverlap = ShowduinoDeploy.compileShdoForStage(lampShow([
  lampClip('a', 'Flicker', 0, 60000),
  lampClip('b', 'Flare', 5000, 5000)
]));
assert.ok(lampOverlap.warnings.some((w) => /"Flicker" \(0–60000ms\) and "Flare" \(5000–10000ms\) overlap on the lamp/.test(w)),
  `lamp overlap warns: ${lampOverlap.warnings.join(' | ')}`);
const lampSequential = ShowduinoDeploy.compileShdoForStage(lampShow([
  lampClip('a', 'Flicker', 0, 0),
  lampClip('b', 'Flare', 5000, 0)
]));
assert.ok(!lampSequential.warnings.some((w) => /overlap/.test(w)), 'sequential held lamp clips stay quiet');

console.log('AUD-M32: overlapping clips on the same pixels, MOSFET channel or lamp warn naming both clips.');

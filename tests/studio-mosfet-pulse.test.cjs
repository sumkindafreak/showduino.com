const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const { webcrypto } = require('crypto');

// AUD-M30: MOSFET pulseMs longer than the clip duration was silently
// truncated — both compilers emit a trailing OFF at startMs +
// durationMs, so a 60 s pulse on a 5 s clip ran for 5 s with no
// warning. Both compilers now refuse the clip instead: the firmware
// compiler with SHDO_PULSE_TRUNCATED (protocol/showduino_shdo.h
// shdoCompileMosfet; host test in tools/production-tests/test_shdo.cpp)
// and Studio here. A pulse equal to or shorter than its clip still
// compiles, and a zero-duration clip emits no trailing OFF so it is
// not truncated.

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

load('js/showduino-mosfet-authoring.js');
load('js/shdo_model.js');
load('js/studio-package.js');
load('js/studio-deploy.js');

function mosfetShow(pulseMs, durationMs) {
  return {
    schema: 'showduino-production-v2',
    devices: [{
      id: 'smoke', type: 'mosfet',
      binding: { route: 'mosfet-node', nodeId: 'MOSFET-01' }
    }],
    clips: [{
      id: 'pulse-1', name: 'MOSFET pulse', type: 'mosfet',
      targetDeviceId: 'smoke', startMs: 0, durationMs, enabled: true,
      params: { out: 'out1', mode: 'pulse', duty: 100, pulseMs, safeOff: true }
    }]
  };
}

const tooLong = ShowduinoDeploy.compileShdoForStage(mosfetShow(60000, 5000));
assert.ok(!tooLong.ok && tooLong.errors.some((e) => /pulseMs 60000ms exceeds the clip duration 5000ms/.test(e)),
  `a 60 s pulse on a 5 s clip is refused: ${tooLong.errors.join('; ')}`);
const equal = ShowduinoDeploy.compileShdoForStage(mosfetShow(500, 500));
assert.ok(equal.ok, `a pulse equal to its clip duration compiles: ${equal.errors.join('; ')}`);
assert.ok(equal.commands.some((c) => c.command === 'MOSFET:NODE:MOSFET-01:OUT:1:PULSE:100:500'),
  'the equal pulse emits PULSE:100:500');
const shorter = ShowduinoDeploy.compileShdoForStage(mosfetShow(350, 1000));
assert.ok(shorter.ok, `a pulse shorter than its clip duration compiles: ${shorter.errors.join('; ')}`);
const zeroDuration = ShowduinoDeploy.compileShdoForStage(mosfetShow(500, 0));
assert.ok(zeroDuration.ok, `a zero-duration pulse clip is not truncated: ${zeroDuration.errors.join('; ')}`);

console.log('AUD-M30: a MOSFET pulse longer than its clip is refused, not silently truncated.');

const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const { webcrypto } = require('crypto');

// AUD-M11: pixel effects — firmware used to accept any token while Studio
// rejected unknown ones. The firmware compiler now refuses unknown effects
// (protocol/showduino_shdo.h shdoCompilePixel, via the shared
// protocol/showduino_pixel_fx.h vocabulary; host test in
// tools/production-tests/test_shdo.cpp) and the node engines answer
// PIXEL:ERROR:FX for one sent by hand. This test proves the Studio side
// of the same contract: all 25 canonical effects plus the firmware
// aliases deploy, an unknown effect is refused, and aliases deploy as
// their canonical token (FADE -> FADE_IN, never a raw alias on the wire).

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
load('js/shdo_model.js');
load('js/studio-package.js');
load('js/studio-deploy.js');

function pixelShow(effect) {
  return {
    schema: 'showduino-production-v2',
    devices: [{
      id: 'p4-line', type: 'pixel',
      binding: { route: 'p4-show-pixels', pixelStart: 0, pixelCount: 100 }
    }],
    clips: [{
      id: 'px-1', name: 'Pixel ' + effect, type: 'pixel',
      targetDeviceId: 'p4-line', startMs: 0, durationMs: 0, enabled: true,
      params: { effect, startPixel: 0, count: 10, r: 0, g: 255, b: 200 }
    }]
  };
}

const effects = ShowduinoPixelAuthoring.EFFECTS.map((fx) => fx.id);
assert.strictEqual(effects.length, 25, 'shared FX vocabulary remains 25');
for (const effect of effects) {
  const plan = ShowduinoDeploy.compileShdoForStage(pixelShow(effect));
  assert.strictEqual(plan.ok, true, `${effect} deploys: ${plan.errors.join('; ')}`);
  assert.ok(plan.commands.some((c) => c.command === `PIXEL:SEGMENT:0:FX:${effect}`),
    `${effect} emits FX:${effect}`);
}

// Firmware aliases (protocol/showduino_pixel_fx.h) deploy as canonical tokens.
const aliases = { FADE: 'FADE_IN', FLASH: 'STROBE', THEATRE: 'CHASE', BLACKOUT: 'OFF', WARNING_RED: 'WARNING', PORTAL_GLOW: 'PORTAL' };
for (const [alias, canonical] of Object.entries(aliases)) {
  const plan = ShowduinoDeploy.compileShdoForStage(pixelShow(alias));
  assert.strictEqual(plan.ok, true, `alias ${alias} deploys: ${plan.errors.join('; ')}`);
  assert.ok(plan.commands.some((c) => c.command === `PIXEL:SEGMENT:0:FX:${canonical}`),
    `alias ${alias} emits canonical FX:${canonical}`);
  assert.ok(!plan.commands.some((c) => c.command === `PIXEL:SEGMENT:0:FX:${alias}` && alias !== canonical),
    `alias ${alias} is not emitted raw`);
}

const refused = ShowduinoDeploy.compileShdoForStage(pixelShow('FOO'));
assert.strictEqual(refused.ok, false, 'unknown effect FOO deploys');
assert.ok(refused.errors.some((e) => /unsupported pixel effect/i.test(e)),
  `unknown effect refused with a clear error: ${refused.errors.join('; ')}`);

console.log('AUD-M11: all 25 pixel effects + firmware aliases deploy as canonical tokens; FX:FOO is refused.');

// AUD-M12: pixel parameter defaults match the firmware compiler
// (shdoParseParams: intensity 100, randomness 0, speed 50, brightness 255,
// g 255 / b 200). A Studio clip and a hand-authored clip omitting these
// fields now render the same; existing clips keep their authored values
// because migrate only fills missing fields.
const defaults = ShowduinoPixelAuthoring.defaultPixelParams();
assert.strictEqual(defaults.intensity, 100, 'default intensity is the firmware 100');
assert.strictEqual(defaults.randomness, 0, 'default randomness is the firmware 0');
assert.strictEqual(defaults.speed, 50, 'default speed is the firmware 50');
const migrated = ShowduinoPixelAuthoring.migratePixelParams({});
assert.strictEqual(migrated.intensity, 100, 'migrated intensity is the firmware 100');
assert.strictEqual(migrated.randomness, 0, 'migrated randomness is the firmware 0');
const kept = ShowduinoPixelAuthoring.migratePixelParams({ intensity: 80, randomness: 70 });
assert.strictEqual(kept.intensity, 80, 'an authored intensity of 80 is kept');
assert.strictEqual(kept.randomness, 70, 'an authored randomness of 70 is kept');
const modelDefaults = SHDOModel._defaultParams('pixel');
assert.strictEqual(modelDefaults.intensity, 100, 'model default intensity is the firmware 100');
assert.strictEqual(modelDefaults.randomness, 0, 'model default randomness is the firmware 0');

console.log('AUD-M12: pixel defaults match the firmware (intensity 100, randomness 0); authored values are kept.');

// AUD-M15: groupSize / markerOffset / segmentMode are preview-only —
// neither compiler reads them. Deploy warns when an author has set
// something non-default, so the preview is not mistaken for the show.
// (segmentName is a label only and needs no warning; `line` is covered
// by AUD-H23; fadeMs is covered by AUD-M31.)
function pixelShowWithParams(params) {
  const show = pixelShow('SOLID');
  Object.assign(show.clips[0].params, params);
  return show;
}
const previewOnly = ShowduinoDeploy.compileShdoForStage(pixelShowWithParams({ segmentMode: 'repeat-marker', groupSize: 4, markerOffset: 1 }));
assert.strictEqual(previewOnly.ok, true, previewOnly.errors.join('; '));
assert.ok(previewOnly.warnings.some((w) => /preview-only/.test(w)),
  `repeat-marker warns: ${previewOnly.warnings.join('; ')}`);
const grouped = ShowduinoDeploy.compileShdoForStage(pixelShowWithParams({ groupSize: 5 }));
assert.ok(grouped.warnings.some((w) => /groupSize\/markerOffset only change the Studio preview/.test(w)),
  `non-default groupSize warns: ${grouped.warnings.join('; ')}`);
const plain = ShowduinoDeploy.compileShdoForStage(pixelShowWithParams({}));
assert.ok(!plain.warnings.some((w) => /preview-only|groupSize/.test(w)),
  'a default pixel clip does not warn about preview-only fields');

console.log('AUD-M15: preview-only pixel fields (repeat-marker/groupSize/markerOffset) warn at deploy; defaults stay quiet.');

// AUD-M28: with an undeclared region (no pixelCount in the binding) the
// range check falls back to the output maximum instead of being skipped
// — a clip beyond it is refused at compile time, not by the node at
// runtime with PIXEL:ERROR:RANGE.
function undeclaredPixelShow(route, startPixel, length) {
  const show = pixelShow('SOLID');
  show.devices = [{ id: 'px', binding: { route, nodeId: route === 'p4-show-pixels' ? 'p4' : 'LED-01' } }];
  show.clips[0].targetDeviceId = 'px';
  show.clips[0].params.startPixel = startPixel;
  show.clips[0].params.length = length;
  return ShowduinoDeploy.compileShdoForStage(show);
}
const farNode = undeclaredPixelShow('pixel-node', 600, 10);
assert.ok(!farNode.ok && farNode.errors.some((e) => /exceeds the 512-pixel maximum/.test(e)),
  `600..609 on an undeclared node line refused: ${farNode.errors.join('; ')}`);
assert.ok(undeclaredPixelShow('pixel-node', 500, 12).ok, '500..511 fits the 512 maximum');
const farP4 = undeclaredPixelShow('p4-show-pixels', 1000, 100);
assert.ok(!farP4.ok && farP4.errors.some((e) => /exceeds the 1024-pixel maximum/.test(e)),
  `1000..1099 on an undeclared P4 line refused: ${farP4.errors.join('; ')}`);
assert.ok(undeclaredPixelShow('p4-show-pixels', 1000, 24).ok, '1000..1023 fits the 1024 maximum');
// validatePixelClip no longer stays quiet when the output is missing.
const unvalidated = ShowduinoPixelAuthoring.validatePixelClip(
  { name: 'Off', params: { startPixel: 0, length: 10, effect: 'SOLID' }, routing: { nodeId: 'LED-99' } }, false);
assert.ok(unvalidated.warnings.some((w) => w.code === 'RANGE_UNVERIFIED'),
  'a missing output warns that the range cannot be verified');

console.log('AUD-M28: undeclared pixel regions fall back to the output maximum (1024 P4 / 512 node); missing outputs warn.');

// AUD-M31: a fade clip always states its fade time. A 2 s fade-in that
// then holds for 60 s is DURATION:60000 + FADE:2000; a fade clip
// without fadeMs states FADE:0 (fade over the cue duration, the old
// behaviour); fadeMs on a non-fade effect warns and emits no FADE.
function fadeShow(effect, durationMs, fadeMs) {
  const show = pixelShow(effect);
  show.clips[0].durationMs = durationMs;
  if (fadeMs !== undefined) show.clips[0].params.fadeMs = fadeMs;
  return ShowduinoDeploy.compileShdoForStage(show);
}
const fadePlan = fadeShow('FADE_IN', 60000, 2000);
assert.ok(fadePlan.ok, `FADE_IN with fadeMs compiles: ${fadePlan.errors.join('; ')}`);
assert.ok(fadePlan.commands.some((c) => c.command === 'PIXEL:SEGMENT:0:DURATION:60000'), 'fade clip keeps its 60 s duration');
assert.ok(fadePlan.commands.some((c) => c.command === 'PIXEL:SEGMENT:0:FADE:2000'), 'fade clip states its 2 s fade time');
const noFadePlan = fadeShow('FADE_OUT', 5000);
assert.ok(noFadePlan.ok, `FADE_OUT without fadeMs compiles: ${noFadePlan.errors.join('; ')}`);
assert.ok(noFadePlan.commands.some((c) => c.command === 'PIXEL:SEGMENT:0:FADE:0'), 'a fade clip without fadeMs states FADE:0');
const solidFadePlan = fadeShow('SOLID', 5000, 2000);
assert.ok(solidFadePlan.ok, `SOLID with fadeMs compiles: ${solidFadePlan.errors.join('; ')}`);
assert.ok(!solidFadePlan.commands.some((c) => /:FADE:/.test(c.command)), 'a non-fade clip never emits FADE');
assert.ok(solidFadePlan.warnings.some((w) => /fadeMs is only used by FADE_IN \/ FADE_OUT/.test(w)),
  'fadeMs on a non-fade effect warns');

console.log('AUD-M31: fade clips state an independent fade time (DURATION + FADE); non-fade fadeMs warns.');

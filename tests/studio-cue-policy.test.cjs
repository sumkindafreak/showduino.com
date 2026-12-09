/* Round-2 cue failure policy (Toby's program items 3-4).
 * js/showduino-cue-policy.js mirrors firmware protocol/showduino_cue_policy.h:
 * three cue classes (decorative / production-critical / safety-critical),
 * retry bounds per class, failure actions, and the no-downgrade rule for
 * safety defaults. Studio exports the class on every clip (clip.cueClass
 * and action.cueClass), validates declared classes, and the deploy module
 * exposes the per-command retry policy. A missing pixel receipt is
 * decorative: log and continue, never abort the show. */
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
load('js/showduino-cue-policy.js');
load('js/showduino-pixel-constants.js');
load('js/shdo_model.js');
load('js/showduino-pixel-authoring.js');
load('js/studio-package.js');
load('js/showduino-mosfet-authoring.js');
load('js/studio-deploy.js');

const P = window.ShowduinoCuePolicy;
const { DECORATIVE, PRODUCTION_CRITICAL, SAFETY_CRITICAL } = P.CueClass;

// --- Policy mirror: command classification. ---
assert.strictEqual(P.classifyCommand('PIXEL:NODE:LED-01:FX:SOLID'), DECORATIVE, 'pixel effect is decorative');
assert.strictEqual(P.classifyCommand('PIXEL:NODE:LED-01:BLACKOUT'), PRODUCTION_CRITICAL, 'pixel blackout is production-critical');
assert.strictEqual(P.classifyCommand('PIXEL:NODE:LED-01:OFF'), PRODUCTION_CRITICAL, 'pixel off is production-critical');
assert.strictEqual(P.classifyCommand('AUDIO:NODE:PLAY:scene.wav'), PRODUCTION_CRITICAL, 'foreground audio is production-critical');
assert.strictEqual(P.classifyCommand('AUDIO:NODE:LOOP:bed.wav'), PRODUCTION_CRITICAL, 'audio loop is production-critical');
assert.strictEqual(P.classifyCommand('AUDIO:NODE:STOP'), PRODUCTION_CRITICAL, 'audio stop is production-critical');
assert.strictEqual(P.classifyCommand('AUDIO:NODE:VOLUME:80'), DECORATIVE, 'volume trim is decorative');
assert.strictEqual(P.classifyCommand('AUDIO:NODE:PIXEL:FX:SOLID'), DECORATIVE, 'audio-node pixel line is decorative');
assert.strictEqual(P.classifyCommand('LAMP:NODE:LAMP-01:IGNITE'), PRODUCTION_CRITICAL, 'lamp cue is production-critical');
assert.strictEqual(P.classifyCommand('AMBIENCE:START:bed'), DECORATIVE, 'ambience bed is decorative');
assert.strictEqual(P.classifyCommand('AMBIENCE:STOP'), PRODUCTION_CRITICAL, 'ambience stop is production-critical');
assert.strictEqual(P.classifyCommand('MOSFET:NODE:MOS-01:OUT:OUT1:ON'), SAFETY_CRITICAL, 'MOSFET cue is safety-critical');
assert.strictEqual(P.classifyCommand('ESTOP:NODE:PIXEL:WHITE'), SAFETY_CRITICAL, 'ESTOP pixel cue is safety-critical');
assert.strictEqual(P.classifyCommand('EMERGENCY:STOP'), SAFETY_CRITICAL, 'emergency cue is safety-critical');
assert.strictEqual(P.classifyCommand('INTERNAL:LOG:marker'), DECORATIVE, 'log marker is decorative');
assert.strictEqual(P.classifyCommand('INTERNAL:TEST:ping'), DECORATIVE, 'test marker is decorative');
assert.strictEqual(P.classifyCommand('SOMETHING:NEW:1'), PRODUCTION_CRITICAL, 'unknown command fails safe as production-critical');
assert.strictEqual(P.classifyCommand(''), PRODUCTION_CRITICAL, 'empty command fails safe');

// --- Policy mirror: clip-type defaults, retries, failure actions. ---
assert.strictEqual(P.classifyClipType('pixel', 'pixel-node'), DECORATIVE);
assert.strictEqual(P.classifyClipType('pixel', 'estop-node-pixels'), SAFETY_CRITICAL, 'ESTOP-node pixels are safety even though they look like pixels');
assert.strictEqual(P.classifyClipType('audio', 'audio-node'), PRODUCTION_CRITICAL);
assert.strictEqual(P.classifyClipType('audio', 'p4-ambience'), DECORATIVE, 'ambience bed is decorative');
assert.strictEqual(P.classifyClipType('mosfet', 'mosfet-node'), SAFETY_CRITICAL);
assert.strictEqual(P.classifyClipType('lamp', 'lamp-node'), PRODUCTION_CRITICAL);
assert.strictEqual(P.classifyClipType('lighting', 'lamp-node'), PRODUCTION_CRITICAL);
assert.strictEqual(P.classifyClipType('fx', 'lamp-node'), PRODUCTION_CRITICAL);
assert.strictEqual(P.classifyClipType('test', ''), DECORATIVE);
assert.strictEqual(P.classifyClipType('log', ''), DECORATIVE);
assert.strictEqual(P.classifyClipType('unknown-type', ''), PRODUCTION_CRITICAL);

assert.strictEqual(P.maxRetries(DECORATIVE), 2, 'decorative: 3 attempts total');
assert.strictEqual(P.maxRetries(PRODUCTION_CRITICAL), 3, 'production: 4 attempts total');
assert.strictEqual(P.maxRetries(SAFETY_CRITICAL), 0, 'safety: never retried, fail-safe instead');
assert.strictEqual(P.failureAction(DECORATIVE), 'continue', 'decorative failure continues the show');
assert.strictEqual(P.failureAction(PRODUCTION_CRITICAL), 'controlled-stop');
assert.strictEqual(P.failureAction(SAFETY_CRITICAL), 'fail-safe');
assert.strictEqual(P.countsTowardNodeLossEstop(DECORATIVE), false, 'decorative loss never counts toward the ESTOP streak');
assert.strictEqual(P.countsTowardNodeLossEstop(PRODUCTION_CRITICAL), true);
assert.strictEqual(P.countsTowardNodeLossEstop(SAFETY_CRITICAL), false, 'safety loss escalates immediately instead of counting');

// --- parseClass: canonical names + aliases, unknown refused. ---
assert.strictEqual(P.parseClass('decorative'), DECORATIVE);
assert.strictEqual(P.parseClass('deco'), DECORATIVE);
assert.strictEqual(P.parseClass('production-critical'), PRODUCTION_CRITICAL);
assert.strictEqual(P.parseClass('production'), PRODUCTION_CRITICAL);
assert.strictEqual(P.parseClass('critical'), PRODUCTION_CRITICAL);
assert.strictEqual(P.parseClass('safety-critical'), SAFETY_CRITICAL);
assert.strictEqual(P.parseClass('safety'), SAFETY_CRITICAL);
assert.strictEqual(P.parseClass('bogus'), null);
assert.strictEqual(P.parseClass(''), null);
assert.strictEqual(P.parseClass(null), null);

// --- No-downgrade rule: upgrades allowed, safety may never be downgraded. ---
assert.strictEqual(P.declarationAllowed(DECORATIVE, DECORATIVE), true);
assert.strictEqual(P.declarationAllowed(PRODUCTION_CRITICAL, DECORATIVE), true, 'upgrade decorative -> production is allowed');
assert.strictEqual(P.declarationAllowed(SAFETY_CRITICAL, DECORATIVE), true, 'upgrade to safety is allowed');
assert.strictEqual(P.declarationAllowed(SAFETY_CRITICAL, SAFETY_CRITICAL), true);
assert.strictEqual(P.declarationAllowed(DECORATIVE, SAFETY_CRITICAL), false, 'safety default may never be downgraded to decorative');
assert.strictEqual(P.declarationAllowed(PRODUCTION_CRITICAL, SAFETY_CRITICAL), false, 'safety default may never be downgraded to production');

// --- Model: new clips default their class per type; migration fills old clips. ---
assert.strictEqual(SHDOModel.createClip('t1', 'pixel', 0, 0, 'Pix').cueClass, DECORATIVE);
assert.strictEqual(SHDOModel.createClip('t1', 'audio', 0, 0, 'Snd').cueClass, PRODUCTION_CRITICAL);
assert.strictEqual(SHDOModel.createClip('t1', 'mosfet', 0, 0, 'Mos').cueClass, SAFETY_CRITICAL);
assert.strictEqual(SHDOModel.createClip('t1', 'lamp', 0, 0, 'Lamp').cueClass, PRODUCTION_CRITICAL);
assert.strictEqual(SHDOModel.createClip('t1', 'test', 0, 0, 'Test').cueClass, DECORATIVE);
assert.strictEqual(SHDOModel.createClip('t1', 'log', 0, 0, 'Log').cueClass, DECORATIVE);

const legacy = SHDOModel.createProject('Legacy');
legacy.tracks.push(SHDOModel.createTrack('pixel', 'Pixels', 0));
const legacyClip = SHDOModel.createClip(legacy.tracks[0].id, 'pixel', 0, 0, 'Old');
delete legacyClip.cueClass;
legacy.clips.push(legacyClip);
SHDOModel.migrate(legacy);
assert.strictEqual(legacy.clips[0].cueClass, DECORATIVE, 'migration defaults an old pixel clip to decorative');
const legacyMosfet = SHDOModel.createClip(legacy.tracks[0].id, 'mosfet', 0, 0, 'Old Mos');
delete legacyMosfet.cueClass;
legacy.clips.push(legacyMosfet);
SHDOModel.migrate(legacy);
assert.strictEqual(legacy.clips[1].cueClass, SAFETY_CRITICAL, 'migration defaults an old MOSFET clip to safety-critical');

// --- Package: toShdo exports cueClass on clip and action; validateShdo enforces it. ---
function projectWithClip(type, nodeId, cueClass) {
  const project = SHDOModel.createProject(`Cue ${type}`);
  project.assets = {}; project.scenes = []; project.globalSettings = {}; project.metadata = {};
  const track = SHDOModel.createTrack(type, `${type} track`, 0);
  const clip = SHDOModel.createClip(track.id, type, 1000, 0, 'Clip');
  clip.routing.nodeId = nodeId;
  if (type === 'audio') clip.params = { file: 'scene.wav', volume: 100, loop: false };
  if (cueClass !== undefined) clip.cueClass = cueClass;
  project.tracks.push(track); project.clips.push(clip);
  return { project, clip };
}

{
  const { project } = projectWithClip('pixel', 'LED-01');
  const shdo = ShowduinoPackage.toShdo(project);
  assert.strictEqual(shdo.clips[0].cueClass, DECORATIVE, 'pixel clip exports decorative');
  assert.strictEqual(shdo.clips[0].action.cueClass, DECORATIVE, 'action carries the same class');
  assert.deepStrictEqual(ShowduinoPackage.validateShdo(shdo).errors, []);
}
{
  const { project } = projectWithClip('pixel', 'ESTOP-01');
  const shdo = ShowduinoPackage.toShdo(project);
  assert.strictEqual(shdo.clips[0].cueClass, SAFETY_CRITICAL, 'ESTOP-node pixel clip exports safety-critical');
  assert.strictEqual(shdo.devices.find((d) => d.id === shdo.clips[0].targetDeviceId).binding.route, 'estop-node-pixels');
  assert.deepStrictEqual(ShowduinoPackage.validateShdo(shdo).errors, []);
}
{
  const { project } = projectWithClip('audio', 'p4');
  const shdo = ShowduinoPackage.toShdo(project);
  assert.strictEqual(shdo.clips[0].cueClass, DECORATIVE, 'p4-ambience audio clip exports decorative');
  assert.deepStrictEqual(ShowduinoPackage.validateShdo(shdo).errors, []);
}
{
  const { project } = projectWithClip('audio', 'AUD-01');
  const shdo = ShowduinoPackage.toShdo(project);
  assert.strictEqual(shdo.clips[0].cueClass, PRODUCTION_CRITICAL, 'foreground audio clip exports production-critical');
  assert.deepStrictEqual(ShowduinoPackage.validateShdo(shdo).errors, []);
}
{
  // Declared upgrade is kept and validates: a pixel clip may be raised to production.
  const { project } = projectWithClip('pixel', 'LED-01', 'production-critical');
  const shdo = ShowduinoPackage.toShdo(project);
  assert.strictEqual(shdo.clips[0].cueClass, PRODUCTION_CRITICAL);
  assert.deepStrictEqual(ShowduinoPackage.validateShdo(shdo).errors, []);
}
{
  // Declared downgrade is refused by validation: a MOSFET clip may not be decorative.
  const { project } = projectWithClip('mosfet', 'MOS-01', 'decorative');
  const shdo = ShowduinoPackage.toShdo(project);
  assert.strictEqual(shdo.clips[0].cueClass, DECORATIVE, 'export keeps the declared class so the validator can see it');
  const errors = ShowduinoPackage.validateShdo(shdo).errors;
  assert.strictEqual(errors.length, 1, `expected one validation error, got ${JSON.stringify(errors)}`);
  assert.ok(/safety-critical/.test(errors[0]), errors[0]);
}
{
  // Unknown cueClass is refused by validation.
  const { project } = projectWithClip('pixel', 'LED-01', 'mystery');
  const shdo = ShowduinoPackage.toShdo(project);
  // toShdo cannot parse the declared class, so it falls back to the type default;
  // the raw document must still be refused when the unknown value is present.
  shdo.clips[0].cueClass = 'mystery';
  shdo.clips[0].action.cueClass = 'mystery';
  const errors = ShowduinoPackage.validateShdo(shdo).errors;
  assert.strictEqual(errors.length, 1, `expected one validation error, got ${JSON.stringify(errors)}`);
  assert.ok(/unknown cueClass/.test(errors[0]), errors[0]);
}
{
  // fromShdo round-trips a declared class back into the Studio model.
  const { project } = projectWithClip('pixel', 'LED-01', 'production-critical');
  const shdo = ShowduinoPackage.toShdo(project);
  const roundTripped = ShowduinoPackage.fromShdo(shdo);
  assert.strictEqual(roundTripped.clips[0].cueClass, PRODUCTION_CRITICAL);
}

// --- Deploy: per-command retry policy (Studio owns only these functions). ---
const deploy = window.ShowduinoDeploy;
assert.deepStrictEqual(deploy.retryPolicyForCommand('PIXEL:NODE:LED-01:FX:SOLID'), {
  cueClass: DECORATIVE, maxRetries: 2, attempts: 3, failureAction: 'continue', retryIntervalMs: 500
}, 'decorative pixel cue: 2 retries, then continue');
assert.deepStrictEqual(deploy.retryPolicyForCommand('AUDIO:NODE:PLAY:scene.wav'), {
  cueClass: PRODUCTION_CRITICAL, maxRetries: 3, attempts: 4, failureAction: 'controlled-stop', retryIntervalMs: 500
}, 'foreground audio cue: 3 retries, then controlled stop');
assert.deepStrictEqual(deploy.retryPolicyForCommand('MOSFET:NODE:MOS-01:OUT:OUT1:ON'), {
  cueClass: SAFETY_CRITICAL, maxRetries: 0, attempts: 1, failureAction: 'fail-safe', retryIntervalMs: 500
}, 'safety cue: no retry, fail-safe immediately');
assert.strictEqual(deploy.shouldRetryCue('PIXEL:NODE:LED-01:FX:SOLID', 0), true);
assert.strictEqual(deploy.shouldRetryCue('PIXEL:NODE:LED-01:FX:SOLID', 1), true);
assert.strictEqual(deploy.shouldRetryCue('PIXEL:NODE:LED-01:FX:SOLID', 2), false, 'decorative budget is 2 retries');
assert.strictEqual(deploy.shouldRetryCue('AUDIO:NODE:PLAY:scene.wav', 3), false, 'production budget is 3 retries');
assert.strictEqual(deploy.shouldRetryCue('MOSFET:NODE:MOS-01:OUT:OUT1:ON', 0), false, 'safety cues are never retried');
assert.strictEqual(deploy.retryDelayMs(1), 500, 'retry pacing is 500 ms');
assert.strictEqual(deploy.retryDelayMs(0), 0, 'no delay before the first attempt');

console.log('cue policy: classes, retries, failure actions, no-downgrade rule, Studio export/validation and deploy retry policy');

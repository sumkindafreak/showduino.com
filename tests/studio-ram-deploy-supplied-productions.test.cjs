/* AUD-H21 / AUD-H13: supplied productions are RAM-deployable via Studio.
 *
 * Fixtures are verbatim copies of the supplied productions in the firmware
 * repo (new_showduino examples/productions/, firmware main 13dc44847c).
 * They are COPIES, not the originals: do not edit them here to make the
 * test pass — if a supplied production changes upstream, re-copy it and
 * update the test expectation. (The firmware originals were not touched.)
 *
 * What this proves, Studio-side only: compileShdoForStage + the upload
 * envelope accept three of the four supplied productions end to end, and
 * the fourth (time-machine) now fails on exactly one remaining cause — its
 * five p4-ambience audio clips, which Studio deploy still refuses because
 * compileAudio requires route audio-node (AUD-H10 deploy half, out of
 * scope for this pass). It does NOT prove the hardware accepts the upload:
 * the firmware upload policy (protocol/showduino_web_timeline_upload_policy.h
 * and the P4 WebApiHandler) still allows only PIXEL/AUDIO:NODE, so a real
 * RAM deploy of these shows still needs that firmware policy widened.
 * Bench tests B-CUE-2/B-REP-5 still required before any live use. */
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
load('js/studio-audio-check.js');
load('js/studio-deploy.js');

const fixture = (name) => JSON.parse(fs.readFileSync(`tests/fixtures/${name}`, 'utf8'));
const deployable = (name) => {
  const plan = ShowduinoDeploy.compileShdoForStage(fixture(name));
  assert.ok(plan.ok, `${name}: ${plan.errors.join('; ')}`);
  assert.deepStrictEqual(ShowduinoDeploy.uploadPolicyErrors(plan), [], `${name}: upload envelope refuses a cue`);
  assert.ok(plan.uploadCommands[0] === 'SHOW:TL:BEGIN' && plan.uploadCommands.at(-1) === 'SHOW:TL:END', `${name}: envelope framing`);
  assert.ok(plan.uploadCommands.every((command) => ShowduinoDeploy.uploadEnvelopeAllowed(command)), `${name}: every upload line passes the envelope`);
  return plan;
};

// first-audio-test: audio + log — was blocked by the log clip alone.
// AUD-H19/H06: one audio clip compiles to an atomic PLAY:<file>:VOL=<n>
// plus a per-clip STOP:<file> (3 commands, not VOLUME + PLAY + STOP = 4).
let plan = deployable('first-audio-test.shdo');
assert.strictEqual(plan.commands.length, 3);
assert.ok(plan.commands.some((item) => item.command === 'AUDIO:NODE:PLAY:test.wav:VOL=80'), 'atomic PLAY:VOL form');
assert.ok(plan.commands.some((item) => item.command === 'AUDIO:NODE:STOP:test.wav'), 'per-clip STOP');
assert.ok(plan.commands.some((item) => item.command === 'INTERNAL:LOG:show-end:complete'), 'log clip compiles');

// all-nodes: pixel + audio + lamp + MOSFET + log — was blocked by AUD-H09
// (lamp), AUD-H13 (MOSFET envelope) and the log clip together.
plan = deployable('all-nodes-bench-test.shdo');
// AUD-H19/H06: 45 commands, not 46 — the audio clip is one atomic
// PLAY:<file>:VOL=<n> plus a per-clip STOP:<file>, not VOLUME + PLAY + STOP.
assert.strictEqual(plan.commands.length, 45);
assert.ok(plan.commands.some((item) => item.command === 'AUDIO:NODE:PLAY:system-test.wav:VOL=50'), 'atomic PLAY:VOL form');
assert.ok(plan.commands.some((item) => item.command === 'AUDIO:NODE:STOP:system-test.wav'), 'per-clip STOP');
for (const expected of [
  'LAMP:NODE:LAMP-01:IGNITE',
  'LAMP:NODE:LAMP-01:FX:UNSTABLE:BRI=80',
  'LAMP:NODE:LAMP-01:FX:FLARE:BRI=100',
  'LAMP:NODE:LAMP-01:EXTINGUISH',
  'MOSFET:NODE:MOSFET-01:OUT:1:PULSE:25:500',
  'INTERNAL:LOG:show-end:complete'
]) assert.ok(plan.commands.some((item) => item.command === expected), `all-nodes is missing ${expected}`);

// audio-dual-pixel-bench: ESTOP-pixel cues + log — was blocked by the
// ESTOP envelope (AUD-H13) and the log clip.
plan = deployable('audio-dual-pixel-bench.shdo');
assert.ok(plan.commands.some((item) => item.command.startsWith('ESTOP:NODE:PIXEL:')), 'ESTOP-pixel cues compile');
assert.ok(plan.commands.some((item) => item.command === 'INTERNAL:LOG:show-end:Bench complete'), 'log clip compiles');

// time-machine: still NOT RAM-deployable, and only because of ambience.
// Every compile error must be one of its five p4-ambience audio clips —
// its lamp, MOSFET and log clips now compile (377 commands produced:
// AUD-H19 merged each of its 13 audio clips' VOLUME+PLAY into one atomic
// PLAY:<file>:VOL=<n>, so 390 - 13 = 377).
const timeMachine = ShowduinoDeploy.compileShdoForStage(fixture('time-machine-first-journey.shdo'));
assert.strictEqual(timeMachine.ok, false, 'time-machine must still fail (ambience)');
assert.strictEqual(timeMachine.errors.length, 5, `expected only the 5 ambience errors, got: ${timeMachine.errors.join('; ')}`);
assert.ok(timeMachine.errors.every((error) => /not bound to the Specialist Audio Node/.test(error)), timeMachine.errors.join('; '));
assert.strictEqual(timeMachine.commands.length, 377);
assert.ok(timeMachine.commands.some((item) => item.command.startsWith('LAMP:NODE:')), 'time-machine lamp clips compile');
assert.ok(timeMachine.commands.some((item) => item.command.startsWith('MOSFET:NODE:')), 'time-machine MOSFET clips compile');
assert.ok(timeMachine.commands.some((item) => item.command.startsWith('INTERNAL:LOG:')), 'time-machine log clips compile');

// AUD-H13: the widened envelope still applies the same integrity checks as
// the pixel path, and control commands are still refused.
const allowed = ShowduinoDeploy.uploadEnvelopeAllowed;
assert.strictEqual(allowed('SHOW:TL:C:0:MOSFET:NODE:MOSFET-01:OUT:1:PULSE:25:500'), true);
assert.strictEqual(allowed('SHOW:TL:C:0:ESTOP:NODE:PIXEL:SEGMENT:0:START'), true);
assert.strictEqual(allowed('SHOW:TL:C:0:LAMP:NODE:LAMP-01:IGNITE'), true);
assert.strictEqual(allowed('SHOW:TL:C:0:INTERNAL:LOG:show-end:complete'), true);
assert.strictEqual(allowed('SHOW:TL:C:0:INTERNAL:TEST:t1:check'), true);
assert.strictEqual(allowed('SHOW:TL:C:0:EMERGENCY:CLEAR'), false);
assert.strictEqual(allowed('SHOW:TL:C:0:SHOW:START'), false);
assert.strictEqual(allowed('SHOW:TL:C:0:AMBIENCE:PLAY:x.wav'), false, 'ambience is not in the RAM envelope');
assert.strictEqual(allowed('SHOW:TL:C:4294967296:MOSFET:NODE:X'), false, 'time above uint32 refused');
assert.strictEqual(allowed('SHOW:TL:C:1:MOSFET:NODE:' + 'x'.repeat(60)), false, 'payload above 63 chars refused');
assert.strictEqual(allowed('SHOW:TL:C:1:MOSFET:NODE:X\nEMERGENCY:CLEAR'), false, 'newline refused');

// AUD-M23: time-machine now carries scenes and sceneId/cueId on every
// clip, derived from its 10 log markers (9 scenes; the 'End of journey'
// log at 180000 closes the final scene). Import must keep all 9 scenes
// with no synthetic fallback, and a round-trip must preserve every
// assignment — before this fix Studio import dumped all 85 clips into
// one fallback scene.
const tmDoc = fixture('time-machine-first-journey.shdo');
assert.strictEqual(tmDoc.scenes.length, 9, 'time-machine has 9 scenes');
assert.ok(tmDoc.clips.every((c) => c.sceneId && c.cueId), 'every time-machine clip has sceneId + cueId');
assert.strictEqual(new Set(tmDoc.clips.map((c) => c.sceneId)).size, 9, 'clips span all 9 scenes');
const tmProject = ShowduinoPackage.fromShdo(tmDoc);
assert.strictEqual(tmProject.scenes.length, 9, 'import keeps the 9 scenes');
assert.ok(!tmProject.scenes.some((s) => s.id === 'scene-unassigned-timeline'), 'import creates no fallback scene');
const tmRoundtrip = ShowduinoPackage.toShdo(tmProject);
assert.strictEqual(tmRoundtrip.scenes.length, 9, 'round-trip keeps the 9 scenes');
assert.ok(tmRoundtrip.clips.every((c) => c.sceneId && c.cueId), 'round-trip keeps every sceneId + cueId');

console.log('RAM-deployable supplied productions (AUD-H21/H13): first-audio-test, all-nodes and audio-dual-pixel-bench compile and pass the widened upload envelope; time-machine still fails only on its 5 ambience clips.');

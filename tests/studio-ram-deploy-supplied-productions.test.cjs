/* AUD-H21 / AUD-H13 / AUD-H10 deploy half: all four supplied productions
 * are RAM-deployable via Studio.
 *
 * Fixtures are verbatim copies of the supplied productions in the firmware
 * repo (new_showduino examples/productions/, firmware main 13dc44847c).
 * They are COPIES, not the originals: do not edit them here to make the
 * test pass — if a supplied production changes upstream, re-copy it and
 * update the test expectation. (The firmware originals were not touched.)
 *
 * What this proves, Studio-side only: compileShdoForStage + the upload
 * envelope accept all four supplied productions end to end, including
 * time-machine, whose five p4-ambience clips now compile to
 * AMBIENCE:VOLUME + AMBIENCE:LOOP + per-clip AMBIENCE:STOP cues
 * (AUD-H10 deploy half). It does NOT prove the hardware accepts the
 * upload: that needs the firmware upload policy widened to match
 * (protocol/showduino_web_timeline_upload_policy.h + the P4
 * WebApiHandler, also done in this pass — see the round-2 report) and
 * the S3 reflashed with the regenerated bundle. It also does NOT prove
 * the ambience files are on the P4 SD: Studio has no P4 ambience
 * inventory to check against (same gap as AUD-H02), so a deploy
 * succeeds here even if machine.wav / whales.wav are missing — the P4
 * reports ERR:AMBIENCE at show time. Bench tests B-CUE-2/B-REP-5 and
 * B-AUD-1 still required before any live use. */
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

// time-machine: now RAM-deployable. Its five p4-ambience clips compile to
// AMBIENCE:VOLUME + AMBIENCE:LOOP + per-clip AMBIENCE:STOP (AUD-H10
// deploy half, AUD-H21): 377 + 15 = 392 commands, matching the firmware
// compiler's own count for this file
// (tools/production-tests/test_shdo_ambience.cpp asserts 392). None of
// the five is superseded — each later ambience clip starts after the
// previous one ends — so every clip keeps its end STOP.
plan = deployable('time-machine-first-journey.shdo');
assert.strictEqual(plan.commands.length, 392);
assert.ok(plan.commands.some((item) => item.command === 'AMBIENCE:VOLUME:30'), 'ambience volume cue');
assert.ok(plan.commands.some((item) => item.command === 'AMBIENCE:LOOP:/showduino/audio/ambience/machine.wav'), 'ambience loop cue');
assert.ok(plan.commands.some((item) => item.command === 'AMBIENCE:LOOP:/showduino/audio/ambience/whales.wav'), 'ambience whales loop cue');
assert.ok(plan.commands.some((item) => item.command === 'AMBIENCE:STOP:/showduino/audio/ambience/machine.wav'), 'ambience per-clip stop');
assert.ok(plan.commands.some((item) => item.command === 'AMBIENCE:STOP:/showduino/audio/ambience/whales.wav'), 'ambience whales stop');
assert.strictEqual(plan.commands.filter((item) => item.command.startsWith('AMBIENCE:')).length, 15, 'five ambience clips x VOLUME + LOOP + STOP');
assert.ok(plan.commands.some((item) => item.command.startsWith('LAMP:NODE:')), 'time-machine lamp clips compile');
assert.ok(plan.commands.some((item) => item.command.startsWith('MOSFET:NODE:')), 'time-machine MOSFET clips compile');
assert.ok(plan.commands.some((item) => item.command.startsWith('INTERNAL:LOG:')), 'time-machine log clips compile');
// Ambience ordering matches the firmware compiler: VOLUME first, then the
// PLAY/LOOP, then the end STOP (same timeMs, insertion order kept).
const ambienceAtZero = plan.commands.filter((item) => item.timeMs === 0 && item.command.startsWith('AMBIENCE:'));
assert.deepStrictEqual(ambienceAtZero.map((item) => item.command), [
  'AMBIENCE:VOLUME:30',
  'AMBIENCE:LOOP:/showduino/audio/ambience/machine.wav'
], 'first ambience clip compiles VOLUME then LOOP');

// Ambience path rules mirror showduinoAmbienceTimelineCommandAllowed():
// a path escaping the ambience directory, a non-.wav file, or an absolute
// path outside /showduino/audio/ambience/ is refused at compile time.
const ambienceBad = (file) => {
  const doc = fixture('time-machine-first-journey.shdo');
  doc.clips.find((clip) => clip.id === 'cue-048').action.params.file = file;
  return ShowduinoDeploy.compileShdoForStage(doc);
};
for (const bad of ['../secret.wav', 'machine.mp3', 'machine.WAV', '/showduino/audio/system/boot.wav', 'sub/machine.wav']) {
  const rejected = ambienceBad(bad);
  assert.strictEqual(rejected.ok, false, `${bad} must be refused`);
  assert.ok(rejected.errors.some((error) => /ambience file must be a \.wav under|audio path may not contain '\.\.'/.test(error)), `${bad}: ${rejected.errors.join('; ')}`);
}

// AUD-H13: the widened envelope still applies the same integrity checks as
// the pixel path, and control commands are still refused.
const allowed = ShowduinoDeploy.uploadEnvelopeAllowed;
assert.strictEqual(allowed('SHOW:TL:C:0:MOSFET:NODE:MOSFET-01:OUT:1:PULSE:25:500'), true);
assert.strictEqual(allowed('SHOW:TL:C:0:ESTOP:NODE:PIXEL:SEGMENT:0:START'), true);
assert.strictEqual(allowed('SHOW:TL:C:0:LAMP:NODE:LAMP-01:IGNITE'), true);
assert.strictEqual(allowed('SHOW:TL:C:0:INTERNAL:LOG:show-end:complete'), true);
assert.strictEqual(allowed('SHOW:TL:C:0:INTERNAL:TEST:t1:check'), true);
assert.strictEqual(allowed('SHOW:TL:C:0:AMBIENCE:PLAY:/showduino/audio/ambience/machine.wav'), true, 'ambience is in the RAM envelope');
assert.strictEqual(allowed('SHOW:TL:C:0:AMBIENCE:VOLUME:30'), true);
assert.strictEqual(allowed('SHOW:TL:C:0:AMBIENCE:STOP:/showduino/audio/ambience/machine.wav'), true);
// The envelope is a family gate only: a well-formed family prefix passes
// here and the P4's detailed validator (webCommandAllowed) refuses the
// bad payload — e.g. an ambience path outside the ambience directory is
// envelope-allowed but timeline-refused by the P4.
assert.strictEqual(allowed('SHOW:TL:C:0:AMBIENCE:PLAY:/showduino/audio/system/boot.wav'), true, 'family gate admits it; P4 detail validation refuses it');
assert.strictEqual(allowed('SHOW:TL:C:0:EMERGENCY:CLEAR'), false);
assert.strictEqual(allowed('SHOW:TL:C:0:SHOW:START'), false);
assert.strictEqual(allowed('SHOW:TL:C:0:AMBIENCE:STATUS'), true, 'STATUS passes the family gate; it is an operator query, never emitted by Studio deploy');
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

console.log('RAM-deployable supplied productions (AUD-H21/H13/H10): all four — first-audio-test, all-nodes, audio-dual-pixel-bench and time-machine (392 commands incl. 15 ambience cues) — compile and pass the widened upload envelope.');

// AUD-M18: audio is addressed by filename only (no track numbers), and the
// cue must fit the 63-character P4 command — so a filename longer than
// 47 characters can never play as an AUDIO:NODE cue. validateShdo used to
// pass such names and the file only failed at deploy / on the P4.
// The Audio Node file rule (fileRule) is applied when the audio-check
// module is loaded; without it, validateShdo enforces the firmware hard
// limits itself. Ambience clips get a route-aware check because their
// wire command carries the /showduino/audio/ambience/ prefix.
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const { webcrypto } = require('crypto');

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
global.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };

function load(path) {
  vm.runInThisContext(fs.readFileSync(path, 'utf8'), { filename: path });
}

load('js/shdo_model.js');
load('js/studio-package.js');
load('js/studio-audio-check.js');

function audioDoc(file, route = 'audio-node') {
  const project = SHDOModel.createProject('Audio limit');
  const track = SHDOModel.createTrack('audio', 'Audio', 0);
  project.tracks.push(track);
  const clip = SHDOModel.createClip(track.id, 'audio', 0, 1000, 'Cue');
  clip.params.file = file;
  clip.params.volume = 100;
  clip.routing = { nodeId: 'AUDIO-01', route };
  project.clips.push(clip);
  const doc = ShowduinoPackage.toShdo(project);
  // toShdo derives the device binding from the clip routing.
  return doc;
}

const good = ShowduinoPackage.validateShdo(audioDoc('scream.wav'));
assert.deepStrictEqual(good.errors, [], good.errors.join('; '));

const long47 = 'a'.repeat(43) + '.wav'; // 47 chars: the longest that fits the cue
assert.strictEqual(long47.length, 47);
assert.deepStrictEqual(ShowduinoPackage.validateShdo(audioDoc(long47)).errors, []);

const long48 = 'a'.repeat(44) + '.wav'; // 48 chars: PLAY command would be 64
const tooLong = ShowduinoPackage.validateShdo(audioDoc(long48));
assert.ok(tooLong.errors.some((e) => /47|63/.test(e)), `48-char name refused: ${tooLong.errors.join('; ')}`);

const wrongExt = ShowduinoPackage.validateShdo(audioDoc('scream.mp3'));
assert.ok(wrongExt.errors.some((e) => /\.wav/.test(e)), `non-WAV refused: ${wrongExt.errors.join('; ')}`);

const traversal = ShowduinoPackage.validateShdo(audioDoc('../secret.wav'));
assert.ok(traversal.errors.some((e) => /\.\./.test(e)), `traversal refused: ${traversal.errors.join('; ')}`);

const noFile = ShowduinoPackage.validateShdo(audioDoc(''));
assert.ok(noFile.errors.some((e) => /no audio file/.test(e)), `missing file refused: ${noFile.errors.join('; ')}`);

// Ambience route: the wire command carries /showduino/audio/ambience/,
// so a 30-char name (fine on the Audio Node) overflows the 63-char cap.
const ambienceDoc = audioDoc('a'.repeat(26) + '.wav', 'p4-ambience');
const ambience = ShowduinoPackage.validateShdo(ambienceDoc);
assert.ok(ambience.errors.some((e) => /AMBIENCE:PLAY.*63|63/.test(e)), `long ambience name refused: ${ambience.errors.join('; ')}`);
const ambienceShort = ShowduinoPackage.validateShdo(audioDoc('machine.wav', 'p4-ambience'));
assert.deepStrictEqual(ambienceShort.errors, [], ambienceShort.errors.join('; '));

console.log('AUD-M18: validateShdo enforces the audio filename rule (47-char cue limit, .wav, no traversal) and the ambience wire-length limit.');

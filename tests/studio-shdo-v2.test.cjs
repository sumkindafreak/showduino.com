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

function load(path) {
  vm.runInThisContext(fs.readFileSync(path, 'utf8'), { filename: path });
}

load('js/shdo_model.js');
load('js/showduino-pixel-authoring.js');
load('js/studio-package.js');
// Match the production script order: deploy uses the MOSFET authoring compiler.
load('js/showduino-mosfet-authoring.js');
load('js/studio-deploy.js');

const project = SHDOModel.createProject('Phone Test');
project.assets = {};
project.scenes = [];
project.globalSettings = {};
project.metadata = {};

const pixelTrack = SHDOModel.createTrack('pixel', 'Corridor Pixels', 0);
const audioTrack = SHDOModel.createTrack('audio', 'Scare Audio', 1);
const pixelClip = SHDOModel.createClip(pixelTrack.id, 'pixel', 1000, 2500, 'Lightning');
pixelClip.routing.nodeId = 'p4-local';
pixelClip.params.startPixel = 0;
pixelClip.params.length = 10;
pixelClip.params.effect = 'LIGHTNING';
pixelClip.params.speed = 82;

const audioClip = SHDOModel.createClip(audioTrack.id, 'audio', 2000, 3000, 'Roar');
audioClip.routing.nodeId = 'audio-1';
audioClip.params.file = 'monster_roar.wav';
audioClip.params.volume = 90;

project.tracks.push(pixelTrack, audioTrack);
project.clips.push(pixelClip, audioClip);

const shdo = ShowduinoPackage.toShdo(project);
assert.strictEqual(shdo.schema, 'showduino-production-v2');
assert.strictEqual(shdo.package.version, 2);
assert.strictEqual(shdo.architecture.runtimeAuthority, 'esp32-p4-show-engine');
assert.strictEqual(shdo.architecture.nodeAddressing, 'logical-device-id');
assert.ok(Array.isArray(shdo.devices));
assert.ok(Array.isArray(shdo.assets));
assert.strictEqual(shdo.assets.length, 0);
assert.strictEqual(shdo.safety.emergency.pixelOverride, 'all-white');
assert.strictEqual(shdo.safety.emergency.autoResume, false);
assert.strictEqual(shdo.safety.emergency.productionCannotDisable, true);
assert.strictEqual(shdo.scenes.length, 1);
assert.strictEqual(shdo.scenes[0].cues[0].clipIds.length, 2);
assert.strictEqual(shdo.clips.length, 2);
assert.ok(shdo.clips.every((clip) => clip.action && clip.sceneId && clip.cueId));
assert.ok(shdo.clips.every((clip) => clip.targetDeviceId));
assert.ok(ShowduinoPackage.validateShdo(shdo).valid);

const restored = ShowduinoPackage.fromShdo(shdo);
assert.strictEqual(restored.project.name, 'Phone Test');
assert.strictEqual(restored.tracks.length, 2);
assert.strictEqual(restored.clips.length, 2);
assert.strictEqual(restored.clips.find((clip) => clip.type === 'audio').params.file, 'monster_roar.wav');
assert.strictEqual(restored.clips.find((clip) => clip.type === 'pixel').params.effect, 'LIGHTNING');
assert.strictEqual(restored.clips.find((clip) => clip.type === 'pixel').routing.nodeId, 'p4');

const plan = ShowduinoDeploy.compileShdoForStage(shdo);
assert.strictEqual(plan.ok, true, plan.errors.join('\n'));
assert.ok(plan.uploadCommands[0] === 'SHOW:TL:BEGIN');
assert.ok(plan.uploadCommands.at(-1) === 'SHOW:TL:END');
assert.ok(plan.uploadCommands.some((cmd) => cmd.includes('PIXEL:SEGMENT:0:FX:LIGHTNING')));
assert.ok(plan.uploadCommands.some((cmd) => cmd.includes('AUDIO:NODE:PLAY:monster_roar.wav')));
assert.ok(plan.uploadCommands.every((cmd) => cmd === 'SHOW:TL:BEGIN' || cmd === 'SHOW:TL:END' ||
  cmd.replace(/^SHOW:TL:C:\d+:/, '').length <= 63),
  'AUD-M14: every upload payload fits the 63-char P4 command limit (the old <= 100 bound would pass commands the firmware refuses)');

const blocked = JSON.parse(JSON.stringify(shdo));
blocked.clips.push({
  id: 'mosfet-test',
  trackId: pixelTrack.id,
  sceneId: blocked.scenes[0].id,
  cueId: blocked.scenes[0].cues[0].id,
  name: 'Unrouted MOSFET',
  type: 'mosfet',
  startMs: 5000,
  durationMs: 100,
  enabled: true,
  action: { type: 'mosfet', label: 'Unrouted MOSFET', delayMs: 0, durationMs: 100, value: '', notes: '', params: {} }
});
const blockedPlan = ShowduinoDeploy.compileShdoForStage(blocked);
assert.strictEqual(blockedPlan.ok, false);
assert.ok(blockedPlan.errors.some((error) => error.includes('MOSFET Node ID missing or invalid')));

const tampered = JSON.parse(JSON.stringify(shdo));
tampered.safety.emergency.autoResume = true;
assert.strictEqual(ShowduinoPackage.validateShdo(tampered).valid, false);

console.log(`SHDO v2 round trip passed: ${shdo.devices.length} devices, ${shdo.clips.length} clips, ${plan.commands.length} P4 commands.`);

for (const type of ['relay','trigger','dmx','video','prop','fx','lighting']) {
  const bad = JSON.parse(JSON.stringify(shdo));
  bad.clips.push({id:'unsupported',name:'Unsupported',type,enabled:true});
  assert.equal(ShowduinoPackage.validateShdo(bad).valid,false,type);
  bad.clips.at(-1).enabled=false;
  assert.equal(ShowduinoPackage.validateShdo(bad).valid,true,type+' disabled');
}
const ambienceProject = SHDOModel.createProject('Ambience');
const ambienceTrack = SHDOModel.createTrack('audio','Background',0);
ambienceProject.tracks.push(ambienceTrack);
const ambience = SHDOModel.createClip(ambienceTrack.id,'audio',0,1000,'Machine');
ambience.routing.nodeId='p4'; ambience.routing.route='p4-ambience'; ambience.params.file='machine.wav';
ambienceProject.clips.push(ambience);
const ambienceDoc = ShowduinoPackage.toShdo(ambienceProject);
assert.equal(ambienceDoc.devices.find(d=>d.id===ambienceDoc.clips[0].targetDeviceId).binding.route,'p4-ambience');
const timed = {type:'pixel',targetDeviceId:'p4',startMs:0,durationMs:100,params:{segment:0}};
const held = {type:'pixel',targetDeviceId:'p4',startMs:100,durationMs:0,params:{segment:0}};
const overlap = {type:'pixel',targetDeviceId:'p4',startMs:101,durationMs:100,params:{segment:0}};
const allocated = ShowduinoPixelAuthoring.allocatePixelSegments([overlap,held,timed]);
assert.equal(allocated.slots.get(timed),0);
assert.equal(allocated.slots.get(held),0);
assert.equal(allocated.resetDuration.has(held),true);
assert.equal(allocated.slots.get(overlap),1);
assert.equal(allocated.errors.length,0);

const handPixel = {type:'pixel',name:'Hand authored',targetDeviceId:'local',startMs:0,durationMs:100,
  params:{segment:0,startPixel:2,length:7,effect:'FIRE',r:255,g:1,b:2}};
const pixelDoc = {schema:ShowduinoPackage.SCHEMA_NAME,devices:[{id:'local',binding:{route:'p4-show-pixels',nodeId:'p4',pixelCount:100}}],clips:[handPixel]};
const handPlan = ShowduinoDeploy.compileShdoForStage(pixelDoc);
assert.ok(handPlan.ok, handPlan.errors.join('; '));
assert.ok(handPlan.commands.some(c=>c.command==='PIXEL:SEGMENT:0:RANGE:2:7'));
assert.ok(handPlan.commands.some(c=>c.command==='PIXEL:SEGMENT:0:FX:FIRE'));
const tooMany = {...pixelDoc,clips:Array.from({length:60},(_,i)=>({...handPixel,startMs:i*200}))};
const oversizePlan = ShowduinoDeploy.compileShdoForStage(tooMany);
assert.ok(oversizePlan.commands.length > 512);
assert.ok(!oversizePlan.ok && oversizePlan.errors.some(e=>e.includes('512')));

function checkMosfet(params,durationMs,expected) {
  const commands=[],errors=[];
  ShowduinoMosfetAuthoring.compileClip({name:'MOSFET',startMs:0,durationMs,params},
    {binding:{nodeId:'MOSFET-01'}},(time,command)=>commands.push([time,command.split(':OUT:')[1]]),errors);
  assert.deepStrictEqual(errors,[]);
  assert.deepStrictEqual(commands,expected);
}
checkMosfet({state:false,duty:100,mode:'pulse'},1000,[[0,'1:OFF']]);
checkMosfet({duty:40,mode:'hold'},0,[[0,'1:LEVEL:40']]);
checkMosfet({duty:100,mode:'pulse',pulseMs:600001},1000,[[0,'1:PULSE:100:500'],[1000,'1:OFF']]);
checkMosfet({duty:40,mode:'fade',fadeInMs:600001,fadeOutMs:600001},1000,[[0,'1:LEVEL:40'],[1000,'1:OFF']]);

const overlapAudio = {schema:ShowduinoPackage.SCHEMA_NAME,devices:[{id:'audio',binding:{route:'audio-node'}}],clips:[
  {type:'audio',name:'First',targetDeviceId:'audio',startMs:0,durationMs:1000,params:{file:'same.wav',volume:60}},
  {type:'audio',name:'Second',targetDeviceId:'audio',startMs:500,durationMs:1500,params:{file:'same.wav',volume:60}}
]};
const overlapPlan = ShowduinoDeploy.compileShdoForStage(overlapAudio);
assert.ok(overlapPlan.ok,overlapPlan.errors.join('; '));
// AUD-H06: the surviving end STOP is per-clip (STOP:<file>), not bare.
assert.deepStrictEqual(overlapPlan.commands.filter(c=>c.command==='AUDIO:NODE:STOP:same.wav').map(c=>c.timeMs),[2000]);

// AUD-H19: a long filename whose atomic PLAY:<file>:VOL=<n> would exceed the
// 63-char P4 command cap falls back to the VOLUME+PLAY pair, as the firmware does.
const longName = 'a'.repeat(39) + '.wav'; // 43 chars: atomic form would be 67 chars
const longPlan = ShowduinoDeploy.compileShdoForStage({schema:ShowduinoPackage.SCHEMA_NAME,devices:[{id:'audio',binding:{route:'audio-node'}}],clips:[
  {type:'audio',name:'Long',targetDeviceId:'audio',startMs:0,durationMs:1000,params:{file:longName,volume:60}}
]});
assert.ok(longPlan.ok,longPlan.errors.join('; '));
assert.deepStrictEqual(longPlan.commands.map(c=>c.command),[`AUDIO:NODE:VOLUME:60`,`AUDIO:NODE:PLAY:${longName}`,`AUDIO:NODE:STOP:${longName}`]);

// AUD-M10: Studio validation mirrors the firmware on project.id and
// clip times. The firmware requires project.id + name and checks the
// id charset (shdoIdOk, lowercased first), and reads times as unsigned
// integers — a float or negative time fails the whole file at the P4.
// Studio used to pass all of these.
function m10Doc(mutator) {
  const doc = ShowduinoPackage.toShdo(SHDOModel.createProject('M10'));
  mutator(doc);
  return ShowduinoPackage.validateShdo(doc).errors;
}
assert.ok(m10Doc((doc) => { doc.project.id = 'My Show!'; }).some((e) => /project\.id/.test(e)),
  'an id with spaces/punctuation is refused');
assert.ok(m10Doc((doc) => { doc.project.id = ''; }).some((e) => /project\.id and project\.name are required/.test(e)),
  'a missing project.id is refused');
assert.ok(!m10Doc((doc) => { doc.project.id = 'MyShow'; }).some((e) => /project\.id/.test(e)),
  'an uppercase id passes: the firmware lowercases it before checking');
assert.ok(!m10Doc((doc) => {}).some((e) => /project\.id/.test(e)),
  'a Studio UUID project.id passes the charset check');
assert.ok(m10Doc((doc) => { doc.clips.push({ type: 'test', name: 'Float', startMs: 100.5, durationMs: 100 }); }).some((e) => /startMs must be a whole number/.test(e)),
  'a fractional startMs is refused');
assert.ok(m10Doc((doc) => { doc.clips.push({ type: 'test', name: 'Negative', startMs: 0, durationMs: -5 }); }).some((e) => /durationMs must be a whole number/.test(e)),
  'a negative durationMs is refused');
assert.ok(m10Doc((doc) => { doc.clips.push({ type: 'test', name: 'String', startMs: '100', durationMs: 100 }); }).some((e) => /startMs must be a whole number/.test(e)),
  'a string startMs is refused');

console.log('AUD-M10: validateShdo mirrors the firmware on project.id charset and integer clip times.');

// AUD-M13: raw-command clips compile on the P4 but Studio deploy used
// to ignore them. Deploy now passes them through with the firmware's
// family check; validation applies the same check.
const rawDoc = { schema: ShowduinoPackage.SCHEMA_NAME, devices: [], clips: [
  { type: 'test', name: 'Raw pixel', startMs: 0, durationMs: 0, command: 'PIXEL:SEGMENT:0:FX:SOLID' },
  { type: 'test', name: 'Raw audio', startMs: 100, durationMs: 0, command: 'AUDIO:NODE:PLAY:scream.wav' },
  { type: 'test', name: 'Raw log', startMs: 200, durationMs: 0, command: 'INTERNAL:LOG:raw:hello' },
  { type: 'test', name: 'Raw ambience', startMs: 300, durationMs: 0, command: 'AMBIENCE:PLAY:/showduino/audio/ambience/machine.wav' }
]};
const rawPlan = ShowduinoDeploy.compileShdoForStage(rawDoc);
assert.ok(rawPlan.ok, rawPlan.errors.join('; '));
assert.deepStrictEqual(rawPlan.commands.map((c) => c.command), [
  'PIXEL:SEGMENT:0:FX:SOLID', 'AUDIO:NODE:PLAY:scream.wav',
  'INTERNAL:LOG:raw:hello', 'AMBIENCE:PLAY:/showduino/audio/ambience/machine.wav']);
assert.ok(!rawPlan.warnings.some((w) => /RAM deploy refuses AMBIENCE/.test(w)),
  'raw AMBIENCE no longer warns: AMBIENCE: is an admitted RAM upload family (AUD-H10 deploy half)');
const rawBad = ShowduinoDeploy.compileShdoForStage({ schema: ShowduinoPackage.SCHEMA_NAME, devices: [], clips: [
  { type: 'test', name: 'Raw bogus', startMs: 0, durationMs: 0, command: 'FOO:BAR:baz' }] });
assert.ok(!rawBad.ok && rawBad.errors.some((e) => /unsupported raw clip command/.test(e)),
  'an unknown raw family is refused at compile');
const rawLong = ShowduinoDeploy.compileShdoForStage({ schema: ShowduinoPackage.SCHEMA_NAME, devices: [], clips: [
  { type: 'test', name: 'Raw long', startMs: 0, durationMs: 0, command: 'PIXEL:' + 'X'.repeat(60) }] });
assert.ok(!rawLong.ok && rawLong.errors.some((e) => /63/.test(e)),
  'a raw command over the 63-char cap is refused at compile');
const rawValid = m10Doc((doc) => {
  doc.clips.push({ type: 'test', name: 'Raw ok', startMs: 0, durationMs: 0, command: 'PIXEL:SEGMENT:0:FX:SOLID' });
  doc.clips.push({ type: 'test', name: 'Raw bad', startMs: 0, durationMs: 0, command: 'DMX:1:255' });
});
assert.ok(rawValid.some((e) => /unsupported raw clip command/.test(e)),
  `validation refuses an unknown raw family: ${rawValid.join('; ')}`);
assert.ok(!rawValid.some((e) => /Raw ok/.test(e)), 'a supported raw command passes validation');

console.log('AUD-M13: raw-command clips deploy through Studio with the firmware family check.');
// AUD-L08: a looped clip with no duration has no end cue — warn at deploy
// instead of letting it play forever unnoticed. A timed loop stays silent.
const loopPlan = ShowduinoDeploy.compileShdoForStage({schema:ShowduinoPackage.SCHEMA_NAME,devices:[{id:'audio',binding:{route:'audio-node'}}],clips:[
  {type:'audio',name:'Bed',targetDeviceId:'audio',startMs:0,durationMs:0,params:{file:'bed.wav',volume:60,loop:true}}
]});
assert.ok(loopPlan.ok,loopPlan.errors.join('; '));
assert.deepStrictEqual(loopPlan.commands.map(c=>c.command),['AUDIO:NODE:LOOP:bed.wav:VOL=60']);
assert.ok(loopPlan.warnings.some((w)=>/no duration.*plays until the show ends/.test(w)),loopPlan.warnings.join('; '));
const timedLoopPlan = ShowduinoDeploy.compileShdoForStage({schema:ShowduinoPackage.SCHEMA_NAME,devices:[{id:'audio',binding:{route:'audio-node'}}],clips:[
  {type:'audio',name:'Bed',targetDeviceId:'audio',startMs:0,durationMs:5000,params:{file:'bed.wav',volume:60,loop:true}}
]});
assert.ok(timedLoopPlan.ok,timedLoopPlan.errors.join('; '));
assert.ok(!timedLoopPlan.warnings.some((w)=>/no duration/.test(w)),timedLoopPlan.warnings.join('; '));

// AUD-L13: an invalid secondary colour still falls back to #101820 (the
// firmware default), but the author is warned instead of it happening
// silently. A valid secondary stays silent.
const badSecondaryPlan = ShowduinoDeploy.compileShdoForStage({schema:ShowduinoPackage.SCHEMA_NAME,devices:[{id:'local',binding:{route:'p4-show-pixels',nodeId:'p4',pixelCount:100}}],clips:[
  {type:'pixel',name:'Bad',targetDeviceId:'local',startMs:0,durationMs:100,params:{segment:0,startPixel:0,length:5,effect:'SOLID',r:255,g:0,b:0,secondary:'not-a-colour'}}
]});
assert.ok(badSecondaryPlan.ok,badSecondaryPlan.errors.join('; '));
assert.ok(badSecondaryPlan.commands.some(c=>c.command==='PIXEL:SEGMENT:0:COLOR2:16:24:32'));
assert.ok(badSecondaryPlan.warnings.some((w)=>/secondary colour "not-a-colour" is not a #RGB/.test(w)),badSecondaryPlan.warnings.join('; '));
const goodSecondaryPlan = ShowduinoDeploy.compileShdoForStage({schema:ShowduinoPackage.SCHEMA_NAME,devices:[{id:'local',binding:{route:'p4-show-pixels',nodeId:'p4',pixelCount:100}}],clips:[
  {type:'pixel',name:'Good',targetDeviceId:'local',startMs:0,durationMs:100,params:{segment:0,startPixel:0,length:5,effect:'SOLID',r:255,g:0,b:0,secondary:'#102030'}}
]});
assert.ok(goodSecondaryPlan.ok,goodSecondaryPlan.errors.join('; '));
assert.ok(goodSecondaryPlan.commands.some(c=>c.command==='PIXEL:SEGMENT:0:COLOR2:16:32:48'));
assert.ok(!goodSecondaryPlan.warnings.some((w)=>/secondary colour/.test(w)),goodSecondaryPlan.warnings.join('; '));

// AUD-L01: the deploy fingerprint matches the P4 scene fingerprint for
// the same cues (cross-checked against the firmware host test vector:
// two INTERNAL cues -> 4b3427b9; the changed second cue -> 89c9b946).
const fpCues = [
  { timeMs: 0, command: 'INTERNAL:TEST:first:start' },
  { timeMs: 1000, command: 'INTERNAL:TEST:second:end' }
];
assert.strictEqual(ShowduinoDeploy.timelineFingerprint(fpCues).toString(16).padStart(8, '0'), '4b3427b9');
assert.deepStrictEqual(ShowduinoDeploy.verifyTimelineEndReply('ACK:SHOW:TL:END:2:4b3427b9', fpCues), { ok: true, verified: 'content' });
// Same count, different content: the fingerprint disagrees.
assert.strictEqual(ShowduinoDeploy.verifyTimelineEndReply('ACK:SHOW:TL:END:2:89c9b946', fpCues).ok, false);
// Count mismatch is refused even with a matching fingerprint.
assert.strictEqual(ShowduinoDeploy.verifyTimelineEndReply('ACK:SHOW:TL:END:3:4b3427b9', fpCues).ok, false);
// Older firmware certifies the count only: accepted, flagged as count-only.
assert.deepStrictEqual(ShowduinoDeploy.verifyTimelineEndReply('ACK:SHOW:TL:END:2', fpCues), { ok: true, verified: 'count-only' });
// No acknowledgement at all is refused.
assert.strictEqual(ShowduinoDeploy.verifyTimelineEndReply('', fpCues).ok, false);

#!/usr/bin/env node
/* Generate the validator's rule fixtures.
 *
 * Usage: node tools/shdo-validator/fixtures/generate-fixtures.cjs
 *
 * Writes tests/fixtures/shdo-validator/v*.shdo — one minimal failing file
 * per rule (plus boundary twins that must PASS). The files are CHECKED IN;
 * re-running this script must reproduce them byte-for-byte, so a test
 * failure can never be masked by regenerating the fixtures.
 *
 * Expectations live in tests/shdo-validator.test.cjs, NOT here, so a bug in
 * this generator cannot silently make a test pass.
 *
 * The base document mirrors the supplied first-audio-test.shdo shapes
 * (device bindings, safety block, architecture) so every fixture is a
 * realistic production, not an abstract fragment.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const OUT = path.resolve(__dirname, '..', '..', '..', 'tests', 'fixtures', 'shdo-validator');

function base() {
  return {
    schema: 'showduino-production-v2',
    package: { format: 'showduino-production', version: 2 },
    project: { id: 'validator-base', name: 'Validator base', revision: 1 },
    architecture: {
      version: 1,
      creator: 'shdo-validator-fixtures',
      runtimeAuthority: 'esp32-p4-show-engine',
      operator: 'esp32-s3-director',
      transport: 'esp32-s3-comms-controller',
      nodeAddressing: 'logical-device-id'
    },
    safety: {
      runtimeAuthority: 'esp32-p4-show-engine',
      policy: 'firmware-authoritative',
      productionCannotDisable: true,
      emergency: {
        stopTimeline: true,
        pixelOverride: 'all-white',
        requiresManualClear: true,
        autoResume: false,
        productionCannotDisable: true
      }
    },
    devices: [
      { id: 'audio-1', name: 'Audio Node', type: 'audio-node', enabled: true,
        binding: { route: 'audio-node', nodeId: 'AUDIO-01' } },
      { id: 'pixel-line', name: 'Pixel Line', type: 'p4-pixel-line', enabled: true,
        // pixelStart/pixelCount live INSIDE binding: shdoParseDevice() only
        // reads them there. Device-level values are skipped by the P4
        // (AUD-C06: Studio writes them at device level, so a Studio export's
        // device-level pixelCount does NOT bound the V11 range check).
        binding: { route: 'p4-show-pixels', nodeId: 'p4', pixelStart: 0, pixelCount: 10 } },
      { id: 'mosfet-node', name: 'MOSFET Node', type: 'mosfet-node', enabled: true,
        binding: { route: 'mosfet-node', nodeId: 'MOSFET-01' } },
      { id: 'lamp-1', name: 'Lamp Node', type: 'lamp-node', enabled: true,
        binding: { route: 'lamp-node', nodeId: 'LAMP-01' } }
    ],
    scenes: [{ id: 'scene-main', name: 'Main', order: 0,
      cues: [{ id: 'cue-main', name: 'Main', trigger: 'Timeline', clipIds: ['clip-audio'] }] }],
    clips: [
      { id: 'clip-audio', name: 'Beep', type: 'audio', startMs: 0, durationMs: 1000,
        enabled: true, targetDeviceId: 'audio-1',
        action: { type: 'audio', params: { file: 'beep.wav', volume: 80 } } }
    ]
  };
}

function clone(doc) {
  return JSON.parse(JSON.stringify(doc));
}

function audioClip(id, startMs, durationMs, file, extraParams) {
  const params = Object.assign({ file, volume: 80 }, extraParams || {});
  return {
    id, name: id, type: 'audio', startMs, durationMs, enabled: true,
    targetDeviceId: 'audio-1', action: { type: 'audio', params }
  };
}

function pixelClip(id, startMs, durationMs, params) {
  return {
    id, name: id, type: 'pixel', startMs, durationMs, enabled: true,
    targetDeviceId: 'pixel-line',
    action: { type: 'pixel', params: Object.assign({
      segment: 0, startPixel: 0, length: 4, r: 255, g: 255, b: 255,
      brightness: 255, effect: 'SOLID', speed: 50, intensity: 80
    }, params || {}) }
  };
}

function autoPixelClip(id, startMs, durationMs) {
  // No segment: the firmware assigns successive slots (V13).
  return {
    id, name: id, type: 'pixel', startMs, durationMs, enabled: true,
    targetDeviceId: 'pixel-line',
    action: { type: 'pixel', params: {
      startPixel: 0, length: 4, r: 255, g: 255, b: 255, brightness: 255,
      effect: 'SOLID', speed: 50, intensity: 80
    } }
  };
}

function mosfetClip(id, startMs, durationMs, params) {
  return {
    id, name: id, type: 'mosfet', startMs, durationMs, enabled: true,
    targetDeviceId: 'mosfet-node',
    action: { type: 'mosfet', params: Object.assign({
      out: 'out1', mode: 'hold', duty: 50, safeOff: true
    }, params || {}) }
  };
}

function lampClip(id, startMs, durationMs, effect) {
  return {
    id, name: id, type: 'lamp', startMs, durationMs, enabled: true,
    targetDeviceId: 'lamp-1',
    action: { type: 'lamp', params: { effect: effect || 'STEADY_FLAME', brightness: 80 } }
  };
}

function relinkScenes(doc) {
  // Keep the scene's cue list in step with the fixture's clips, so V17's
  // scene-membership check does not fire on every fixture. Fixtures that
  // test V17 itself pass { relink: false } to write().
  if (!doc.scenes || !doc.clips) return;
  const ids = doc.clips.map((c) => c.id);
  doc.scenes.forEach((scene) => {
    scene.cues = [{ id: 'cue-main', name: 'Main', trigger: 'Timeline', clipIds: ids }];
  });
}

function write(name, doc, options) {
  if (!options || options.relink !== false) relinkScenes(doc);
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(doc, null, 2) + '\n');
}

function writeRaw(name, text) {
  fs.writeFileSync(path.join(OUT, name), text);
}

function nested(value, depth) {
  // depth nested single-element arrays around `value`.
  let out = value;
  for (let i = 0; i < depth; i += 1) out = [out];
  return out;
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });

  // --- The valid base: must PASS with no findings at all. ---
  write('v00-valid-base.shdo', base());

  // --- V01: single JSON object, ≤48 KiB, nesting ≤10 in skipped values ---
  {
    // Pad inside metadata (a skipped section with no length cap), not inside
    // project.description — that field is capped at 127 bytes (V03/V10).
    const doc = base();
    doc.metadata = { padding: 'x'.repeat(49152) };
    write('v01-too-large.shdo', doc);
  }
  writeRaw('v01-trailing-data.shdo',
    JSON.stringify(base(), null, 2) + '\n{"extra":true}\n');
  {
    // Depth counts the skipped value itself: metadata is the object at depth
    // 0, so 10 nested arrays put the string at depth 10 (allowed) and 11
    // put it at depth 11 (refused). The {deep:} wrapper would add one more
    // level, so the arrays sit directly in metadata here.
    const doc = base();
    doc.metadata = nested('bottom', 11);
    write('v01-deep-nesting.shdo', doc);
  }
  {
    const doc = base();
    doc.metadata = nested('bottom', 10);
    write('v01-nesting-10-ok.shdo', doc);
  }

  // --- V02: schema / package ---
  {
    const doc = base();
    doc.schema = 'showduino-production-v1';
    write('v02-wrong-schema.shdo', doc);
  }
  {
    const doc = base();
    doc.package.format = 'something-else';
    write('v02-wrong-package-format.shdo', doc);
  }
  {
    const doc = base();
    doc.package.version = 1;
    write('v02-wrong-package-version.shdo', doc);
  }

  // --- V03: project id / name ---
  {
    const doc = base();
    delete doc.project.name;
    write('v03-missing-project-name.shdo', doc);
  }
  {
    const doc = base();
    doc.project.id = 'Bad ID!';
    write('v03-bad-production-id.shdo', doc);
  }
  {
    const doc = base();
    delete doc.project;
    write('v03-missing-project.shdo', doc);
  }

  // --- V04: safety block exact, safeOff ---
  {
    const doc = base();
    delete doc.safety;
    write('v04-no-safety.shdo', doc);
  }
  {
    const doc = base();
    doc.safety.emergency.autoResume = true;
    write('v04-safety-autoresume.shdo', doc);
  }
  {
    const doc = base();
    doc.safety.emergency.pixelOverride = 'all-off';
    write('v04-safety-pixel-override.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [mosfetClip('clip-mosfet', 0, 1000, { safeOff: false })];
    write('v04-safeoff-false.shdo', doc);
  }
  {
    const doc = base();
    const dup = clone(doc);
    dup.safety = clone(doc.safety);
    // A duplicate safety key cannot be expressed as a JS object; the raw
    // text fixture below covers it. This file keeps the full safety block.
    write('v04-safety-ok.shdo', dup);
  }
  {
    // Duplicate "safety" key: the second occurrence is what the P4 refuses.
    const text = JSON.stringify(base(), null, 2);
    const safetyJson = JSON.stringify(base().safety);
    writeRaw('v04-duplicate-safety.shdo',
      text.replace('"devices"', '"safety": ' + safetyJson + ',\n  "devices"'));
  }

  // --- V05: architecture ---
  {
    const doc = base();
    doc.architecture.transport = 'esp32-c3-comms';
    write('v05-obsolete-transport.shdo', doc);
  }
  {
    const doc = base();
    doc.architecture.runtimeAuthority = 'esp32-s3-director';
    write('v05-wrong-runtime-authority.shdo', doc);
  }

  // --- V06: clip types / raw commands ---
  {
    const doc = base();
    doc.clips = [{ id: 'clip-dmx', name: 'DMX', type: 'dmx', startMs: 0, durationMs: 1000,
      enabled: true, targetDeviceId: 'audio-1', action: { type: 'dmx', params: {} } }];
    write('v06-dmx-type.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [{ id: 'clip-relay', name: 'Relay', type: 'relay', startMs: 0, durationMs: 1000,
      enabled: true, targetDeviceId: 'audio-1', action: { type: 'relay', params: {} } }];
    write('v06-relay-type.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [{ id: 'clip-trigger', name: 'Trigger', type: 'trigger', startMs: 0, durationMs: 1000,
      enabled: true, targetDeviceId: 'audio-1', action: { type: 'trigger', params: {} } }];
    write('v06-trigger-type.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [{ id: 'clip-estop', name: 'Raw ESTOP', type: 'test', startMs: 0, durationMs: 0,
      enabled: true, command: 'ESTOP:ASSERT' }];
    write('v06-raw-estop-command.shdo', doc);
  }

  // --- V07: declared device + route ---
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav')];
    doc.clips[0].targetDeviceId = 'no-such-device';
    write('v07-missing-device.shdo', doc);
  }
  {
    const doc = base();
    // Audio clip routed at the pixel line: wrong route for the type.
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav')];
    doc.clips[0].targetDeviceId = 'pixel-line';
    write('v07-wrong-route.shdo', doc);
  }

  // --- V08: counts ---
  {
    const doc = base();
    doc.clips = [];
    write('v08-empty-clips.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav')];
    doc.clips[0].enabled = false;
    write('v08-all-disabled.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [];
    for (let i = 0; i < 513; i += 1) {
      doc.clips.push(audioClip('clip-' + i, i * 100, 50, 'beep.wav'));
    }
    write('v08-too-many-clips.shdo', doc);
  }

  // --- V09: command length / audio & ambience file rules ---
  {
    const doc = base();
    // 48-char file name: atomic PLAY:VOL is 64 chars, so the P4 refuses it.
    doc.clips = [audioClip('clip-audio', 0, 1000, 'a'.repeat(44) + '.wav')];
    write('v09-long-audio-name.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'a'.repeat(43) + '.wav')];
    write('v09-audio-name-47-ok.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, '../secret.wav')];
    write('v09-audio-traversal.shdo', doc);
  }
  {
    // The ambience branch is selected by device route "p4-ambience"; the
    // file must then be a lowercase .wav under /showduino/audio/ambience/.
    const doc = base();
    doc.devices.push({ id: 'p4-ambience', name: 'P4 Ambience', type: 'p4-ambience', enabled: true,
      binding: { route: 'p4-ambience', nodeId: 'p4' } });
    doc.clips = [{
      id: 'clip-ambience', name: 'Bed', type: 'audio', startMs: 0, durationMs: 5000,
      enabled: true, targetDeviceId: 'p4-ambience',
      action: { type: 'audio', params: { file: 'bed.mp3', volume: 50 } }
    }];
    write('v09-ambience-bad-path.shdo', doc);
  }
  {
    const doc = base();
    doc.devices.push({ id: 'p4-ambience', name: 'P4 Ambience', type: 'p4-ambience', enabled: true,
      binding: { route: 'p4-ambience', nodeId: 'p4' } });
    doc.clips = [{
      id: 'clip-ambience', name: 'Bed', type: 'audio', startMs: 0, durationMs: 5000,
      enabled: true, targetDeviceId: 'p4-ambience',
      action: { type: 'audio', params: { file: 'bed.wav', volume: 50 } }
    }];
    write('v09-ambience-ok.shdo', doc);
  }

  // --- V10: typed params, string buffers, escapes, keys ---
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav')];
    doc.clips[0].action.params['k'.repeat(32)] = 1;
    write('v10-long-key.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav')];
    doc.clips[0].action.params['k'.repeat(31)] = 1;
    write('v10-key-31-ok.shdo', doc);
  }
  writeRaw('v10-bad-escape.shdo',
    JSON.stringify(base()).replace('"Validator base"', '"Validat\\u006fr base"'));
  {
    const doc = base();
    doc.metadata = { note: 'A' };
    writeRaw('v10-escape-in-metadata-ok.shdo',
      JSON.stringify(doc).replace('"A"', '"\\u0041"'));
  }
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav')];
    doc.clips[0].startMs = 1.5;
    write('v10-fractional-start.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav')];
    doc.clips[0].startMs = -100;
    write('v10-negative-start.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav')];
    doc.clips[0].startMs = '0';
    write('v10-string-start.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [audioClip('c'.repeat(48), 0, 1000, 'beep.wav')];
    write('v10-long-id.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav')];
    doc.clips[0].name = 'n'.repeat(64);
    write('v10-long-name.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [pixelClip('clip-pixel', 0, 1000, { effect: 'E'.repeat(24) })];
    write('v10-long-effect.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav')];
    doc.clips[0].type = 't'.repeat(24);
    write('v10-long-type.shdo', doc);
  }

  // --- V11: node-ID formats + pixel region ---
  {
    const doc = base();
    doc.devices[2].binding.nodeId = 'MOSFET-0';
    doc.clips = [mosfetClip('clip-mosfet', 0, 1000, {})];
    write('v11-mosfet-0.shdo', doc);
  }
  {
    const doc = base();
    doc.devices[2].binding.nodeId = 'MOSFET-9';
    doc.clips = [mosfetClip('clip-mosfet', 0, 1000, {})];
    write('v11-mosfet-9.shdo', doc);
  }
  {
    const doc = base();
    doc.devices[3].binding.nodeId = 'bad';
    doc.clips = [lampClip('clip-lamp', 0, 1000, 'STEADY_FLAME')];
    write('v11-bad-lamp-node.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [lampClip('clip-lamp', 0, 1000, 'STEADY_FLAME')];
    write('v11-lamp-node-ok.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [pixelClip('clip-pixel', 0, 1000, { startPixel: 8, length: 5 })];
    write('v11-bad-pixel-range.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [pixelClip('clip-pixel', 0, 1000, { startPixel: 6, length: 4 })];
    write('v11-pixel-range-ok.shdo', doc);
  }
  {
    // The same over-range clip, but with pixelCount at DEVICE level instead
    // of inside binding: the P4 skips device-level pixelCount (AUD-C06), so
    // the range check does not apply and the file compiles. This is the
    // Studio/firmware disagreement the validator follows the firmware on.
    const doc = base();
    doc.devices[1].binding = { route: 'p4-show-pixels', nodeId: 'p4' };
    doc.devices[1].pixelStart = 0;
    doc.devices[1].pixelCount = 10;
    doc.clips = [pixelClip('clip-pixel', 0, 1000, { startPixel: 8, length: 5 })];
    write('v11-pixel-range-device-level-ignored.shdo', doc);
  }

  // --- V12: MOSFET channel / mode / timings ---
  {
    const doc = base();
    doc.clips = [mosfetClip('clip-mosfet', 0, 1000, { out: 'out5' })];
    write('v12-out5.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [mosfetClip('clip-mosfet', 0, 1000, { mode: 'weird' })];
    write('v12-unknown-mode.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [mosfetClip('clip-mosfet', 0, 1000, { mode: 'pwm' })];
    write('v12-pwm-mode.shdo', doc);
  }

  // --- V13: pixel slot allocation ---
  {
    const doc = base();
    doc.clips = [];
    for (let i = 0; i < 17; i += 1) doc.clips.push(autoPixelClip('clip-auto-' + i, i * 1000, 800));
    write('v13-seventeen-auto-pixel.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [];
    for (let i = 0; i < 16; i += 1) doc.clips.push(autoPixelClip('clip-auto-' + i, i * 1000, 800));
    write('v13-sixteen-auto-pixel-ok.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [];
    for (let i = 0; i < 17; i += 1) doc.clips.push(autoPixelClip('clip-auto-' + i, 0, 800));
    write('v13-seventeen-simultaneous.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [];
    for (let i = 0; i < 17; i += 1) doc.clips.push(pixelClip('clip-named-' + i, i * 1000, 800, { segment: 0 }));
    write('v13-named-segment-17-ok.shdo', doc);
  }

  // --- V14: duplicate IDs ---
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav'), audioClip('clip-audio', 2000, 1000, 'beep.wav')];
    write('v14-duplicate-clip-ids.shdo', doc);
  }
  {
    const doc = base();
    doc.devices.push(clone(doc.devices[0]));
    write('v14-duplicate-device-ids.shdo', doc);
  }

  // --- V15: conflicting outputs ---
  {
    const doc = base();
    doc.clips = [audioClip('clip-a', 0, 5000, 'a.wav'), audioClip('clip-b', 2000, 5000, 'b.wav')];
    write('v15-audio-overlap.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [audioClip('clip-a', 0, 1000, 'a.wav'), audioClip('clip-b', 1000, 1000, 'b.wav')];
    write('v15-audio-sequential-ok.shdo', doc);
  }

  // --- V16: unsafe held states ---
  {
    const doc = base();
    doc.clips = [mosfetClip('clip-mosfet', 0, 0, { mode: 'hold' })];
    write('v16-held-mosfet.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [
      mosfetClip('clip-hold', 0, 0, { mode: 'hold' }),
      mosfetClip('clip-off', 5000, 0, { mode: 'hold', duty: 0 })
    ];
    write('v16-held-mosfet-terminated-ok.shdo', doc);
  }

  // --- V17: unreachable / dead cues ---
  {
    const doc = base();
    delete doc.scenes;
    write('v17-no-scenes.shdo', doc);
  }
  {
    // Scenes exist, but the clip is in no scene cue: V17 warning only.
    // (The scene still references 'clip-audio' from the base; this clip is
    // 'clip-orphan', and relink is off so the scene is not updated.)
    const doc = base();
    doc.clips = [audioClip('clip-orphan', 0, 1000, 'beep.wav')];
    write('v17-unreferenced-clip.shdo', doc, { relink: false });
  }
  {
    const doc = base();
    doc.clips = [{ id: 'clip-empty', name: 'Empty', type: '', startMs: 0, durationMs: 1000,
      enabled: true, targetDeviceId: 'audio-1', action: { type: '', params: {} } }];
    write('v17-empty-type.shdo', doc);
  }

  // --- V18: production duration vs cue ends ---
  {
    const doc = base();
    doc.project.duration = 300000;
    write('v18-duration-mismatch.shdo', doc);
  }

  // --- V19: silent clamps ---
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav', { volume: 101 })];
    write('v19-volume-101.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [audioClip('clip-audio', 0, 1000, 'beep.wav', { volume: 100 })];
    write('v19-volume-100-ok.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [pixelClip('clip-pixel', 0, 1000, { r: 999 })];
    write('v19-red-clamp.shdo', doc);
  }

  // --- V20: effect vocabulary ---
  {
    const doc = base();
    doc.clips = [pixelClip('clip-pixel', 0, 1000, { effect: 'DISCO' })];
    write('v20-unknown-pixel-effect.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [pixelClip('clip-pixel', 0, 1000, { effect: 'BLACKOUT' })];
    write('v20-pixel-effect-alias-ok.shdo', doc);
  }
  {
    const doc = base();
    doc.clips = [lampClip('clip-lamp', 0, 1000, 'DISCO')];
    write('v20-unknown-lamp-effect.shdo', doc);
  }

  // --- V21: audio polyphony (same-millisecond starts) ---
  {
    const doc = base();
    doc.clips = [audioClip('clip-a', 0, 1000, 'a.wav'), audioClip('clip-b', 0, 1000, 'b.wav')];
    write('v21-audio-same-ms.shdo', doc);
  }

  // --- V22: raw command clips (allowed prefixes, info only) ---
  {
    const doc = base();
    doc.clips = [{ id: 'clip-raw', name: 'Raw pixel', type: 'test', startMs: 0, durationMs: 0,
      enabled: true, command: 'PIXEL:0:SOLID:255,0,0' }];
    write('v22-raw-pixel-ok.shdo', doc);
  }

  // --- V23: firmware-ignored sections ---
  {
    const doc = base();
    doc.tracks = [{ id: 'track-audio', name: 'Audio' }];
    doc.assets = [{ id: 'asset-beep', file: 'beep.wav' }];
    doc.markers = [{ id: 'marker-1', timeMs: 500 }];
    doc.compatibility = { minStudio: '1.0' };
    doc.metadata = { author: 'validator fixtures' };
    write('v23-ignored-sections.shdo', doc);
  }

  console.log('Wrote fixtures to ' + OUT);
}

if (require.main === module) main();

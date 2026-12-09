#!/usr/bin/env node
/* Regenerate the validator's limits table from the firmware headers.
 *
 * Usage:
 *   node tools/shdo-validator/generate-limits.mjs --firmware-root <dir> [--check]
 *
 * Reads the #defines and effect tables out of protocol/*.h in a new_showduino
 * checkout and rewrites two artifacts in this directory:
 *   - limits.json (the machine-readable table, for CI and other tools)
 *   - the GENERATED blocks inside shdo-validate.cjs (the runtime table)
 *
 * With --check it exits non-zero when either artifact differs from what the
 * headers say — that is the drift check that would have caught the
 * e4df5e0 → 94080bb staleness behind the pixel-17 failure (AUD-C06).
 *
 * The firmware checkout is found via --firmware-root, $SHDO_FIRMWARE_ROOT,
 * or ../new_showduino next to this repo. In website CI the workflow checks
 * the firmware repo out at a pinned commit and passes its path here.
 */
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VALIDATOR = path.join(HERE, 'shdo-validate.cjs');
const LIMITS_JSON = path.join(HERE, 'limits.json');

function readHeader(root, rel) {
  const file = path.join(root, rel);
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new Error('Cannot read firmware header ' + file + ': ' + e.message);
  }
}

function defineValue(src, name) {
  const m = new RegExp('#define\\s+' + name + '\\s+\\(?([0-9]+)u?\\)?').exec(src);
  if (!m) throw new Error('Missing #define ' + name);
  return Number(m[1]);
}

function defineString(src, name) {
  const m = new RegExp('#define\\s+' + name + '\\s+"([^"]+)"').exec(src);
  if (!m) throw new Error('Missing #define ' + name);
  return m[1];
}

function firstMatch(src, re, what) {
  const m = re.exec(src);
  if (!m) throw new Error('Cannot find ' + what);
  return m[1];
}

function structBlock(src, name) {
  const m = new RegExp('struct ' + name + ' \\{([\\s\\S]*?)\\};').exec(src);
  if (!m) throw new Error('Missing struct ' + name);
  return m[1];
}

function fieldSize(block, field, what) {
  const m = new RegExp('char ' + field + '\\[(\\d+)\\]').exec(block);
  if (!m) throw new Error('Cannot find ' + what);
  return Number(m[1]);
}

function uniformSizes(src, re, what) {
  const sizes = allMatches(src, re).map(Number);
  if (sizes.length === 0) throw new Error('Cannot find ' + what);
  if (new Set(sizes).size !== 1) throw new Error(what + ' disagree: ' + sizes.join(','));
  return sizes[0];
}

function allMatches(src, re) {
  const out = [];
  let m;
  const re2 = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  while ((m = re2.exec(src)) !== null) out.push(m[1]);
  return out;
}

function toUpperSnake(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
}

function extract(root) {
  const shdo = readHeader(root, 'protocol/showduino_shdo.h');
  const deploy = readHeader(root, 'protocol/showduino_deploy.h');
  const version = readHeader(root, 'protocol/showduino_version.h');
  const pixelNode = readHeader(root, 'protocol/showduino_pixel_node.h');
  const mosfetNode = readHeader(root, 'protocol/showduino_mosfet_node.h');
  const audioNode = readHeader(root, 'protocol/showduino_audio_node.h');
  const pixelFx = readHeader(root, 'protocol/showduino_pixel_fx.h');
  const lampNode = readHeader(root, 'protocol/showduino_lamp_node.h');
  const ambience = readHeader(root, 'protocol/showduino_ambience_command.h');
  const protocolVersion = readHeader(root, 'protocol/showduino_protocol_version.h');

  const maxBytes = /SHOWDUINO_SHDO_MAX_BYTES\s+\((\d+)u\s*\*\s*(\d+)u\)/.exec(deploy);
  if (!maxBytes) throw new Error('Cannot find SHOWDUINO_SHDO_MAX_BYTES');
  const fileBytes = Number(maxBytes[1]) * Number(maxBytes[2]);

  // Pixel FX: canonical names come from the enum, aliases from the FromName table.
  const enumBlock = firstMatch(pixelFx, /enum class ShowduinoPixelFx[^{]*\{([\s\S]*?)\};/, 'ShowduinoPixelFx enum');
  const enumMembers = allMatches(enumBlock, /^\s*(\w+)\s*(?:=\s*\d+)?\s*,?\s*$/m)
    .filter((n) => n !== 'Count');
  const canonicalFx = enumMembers.map(toUpperSnake);
  const fromNameEntries = allMatches(pixelFx, /\{\s*"([A-Z_]+)",\s*ShowduinoPixelFx::\w+\s*\}/g);
  const pixelAliases = {};
  fromNameEntries.forEach((name) => {
    if (canonicalFx.indexOf(name) === -1) {
      const entry = new RegExp('\\{\\s*"' + name + '",\\s*ShowduinoPixelFx::(\\w+)\\s*\\}').exec(pixelFx);
      if (entry) pixelAliases[name] = toUpperSnake(entry[1]);
    }
  });

  // Lamp FX: table tokens, plus the aliases in showduino_lamp_fx_from_token().
  const lampTable = allMatches(lampNode, /\{\s*SHOWDUINO_LAMP_FX_\w+,\s*"([A-Z_]+)"/g);
  const lampAliases = {};
  const lampAliasBlock = firstMatch(lampNode, /(if \(strcmp\(token, "BURNING"\)[\s\S]*?return -1;)/, 'lamp FX aliases');
  allMatches(lampAliasBlock, /strcmp\(token, "([A-Z_]+)"\)/g).forEach((alias) => {
    const m = new RegExp('strcmp\\(token, "' + alias + '"\\)[\\s\\S]*?\\*out = SHOWDUINO_LAMP_FX_(\\w+);').exec(lampAliasBlock);
    if (m) lampAliases[alias] = toUpperSnake(m[1]);
  });
  // Lamp cue tokens (IGNITE/STRIKE/EXTINGUISH/OFF) come from shdoCompileLamp().
  const lampCueTokens = {};
  allMatches(shdo, /strcmp\(fx, "([A-Z_]+)"\)/g).forEach((token) => {
    if (token === 'IGNITE' || token === 'STRIKE') lampCueTokens[token] = 'IGNITE';
    if (token === 'EXTINGUISH' || token === 'OFF') lampCueTokens[token] = 'EXTINGUISH';
  });

  // ShdoJson has two key buffers: char key[32] in the parsed-object parsers
  // (the limit the validator enforces) and char key[2] in skipObject, which
  // discards keys in skipped values. The parsed limit is the larger one.
  const keySizes = allMatches(shdo, /char key\[(\d+)\]/g).map(Number);
  if (keySizes.length === 0 || keySizes.some((n) => n !== 2 && n !== 32)) {
    throw new Error('Unexpected ShdoJson key buffers: ' + keySizes.join(','));
  }
  const nesting = Number(firstMatch(shdo, /if \(depth > (\d+)\) return false;/, 'skipValue depth'));

  const shdoDevice = structBlock(shdo, 'ShdoDevice');
  const shdoParams = structBlock(shdo, 'ShdoParams');
  const shdoClip = structBlock(shdo, 'ShdoClip');
  return {
    fileBytes,
    maxDevices: defineValue(shdo, 'SHOWDUINO_SHDO_MAX_DEVICES'),
    maxClips: defineValue(shdo, 'SHOWDUINO_SHDO_MAX_CUES'),
    maxCues: defineValue(shdo, 'SHOWDUINO_SHDO_MAX_CUES'),
    maxPixelSlots: defineValue(shdo, 'SHOWDUINO_SHDO_PIXEL_SLOTS'),
    cmdMax: defineValue(shdo, 'SHOWDUINO_SHDO_CMD_MAX'),
    idMax: defineValue(shdo, 'SHOWDUINO_SHDO_ID_MAX'),
    nameMax: defineValue(shdo, 'SHOWDUINO_SHDO_NAME_MAX'),
    textMax: defineValue(shdo, 'SHOWDUINO_SHDO_TEXT_MAX'),
    authorMax: defineValue(shdo, 'SHOWDUINO_SHDO_AUTHOR_MAX'),
    cueIdMax: defineValue(shdo, 'SHOWDUINO_SHDO_CUE_ID_MAX'),
    // SHOWDUINO_SHDO_TYPE_MAX is the compiled cue's ShdoCue.type[12], NOT
    // the clip/device type buffer (those are char type[24] in ShdoClip /
    // ShdoDevice). Confusing the two made the validator over-reject
    // "p4-pixel-line" device types; the differential test caught it.
    typeMax: defineValue(shdo, 'SHOWDUINO_SHDO_TYPE_MAX'),
    deviceTypeMax: fieldSize(shdoDevice, 'type', 'ShdoDevice.type'),
    clipTypeMax: fieldSize(shdoClip, 'type', 'ShdoClip.type'),
    paramsEffectMax: fieldSize(shdoParams, 'effect', 'ShdoParams.effect'),
    paramsSecondaryMax: fieldSize(shdoParams, 'secondary', 'ShdoParams.secondary'),
    paramsOutMax: fieldSize(shdoParams, 'out', 'ShdoParams.out'),
    paramsModeMax: fieldSize(shdoParams, 'mode', 'ShdoParams.mode'),
    fxMax: uniformSizes(shdo, /char fx\[(\d+)\]/g, 'lamp/pixel fx buffers'),
    projectVersionMax: uniformSizes(shdo, /char ver\[(\d+)\]/g, 'project version buffer'),
    keyMax: Math.max.apply(null, keySizes),
    nestingMax: nesting,
    paramsFileMax: Number(firstMatch(shdo, /char file\[(\d+)\]/, 'ShdoParams.file')),
    deviceNodeIdMax: Number(firstMatch(shdo, /char nodeId\[(\d+)\]/, 'ShdoDevice.nodeId')),
    pixelIdMax: defineValue(pixelNode, 'SHOWDUINO_PIXEL_ID_MAX'),
    pixelNodeMaxPixels: defineValue(pixelNode, 'SHOWDUINO_PIXEL_NODE_MAX_PIXELS'),
    mosfetIdMax: defineValue(mosfetNode, 'SHOWDUINO_MOSFET_ID_MAX'),
    mosfetMaxNodes: defineValue(mosfetNode, 'SHOWDUINO_MOSFET_NODE_MAX_NODES'),
    mosfetOutCount: defineValue(mosfetNode, 'SHOWDUINO_MOSFET_OUT_COUNT'),
    mosfetDurationMaxMs: defineValue(mosfetNode, 'SHOWDUINO_MOSFET_DURATION_MAX_MS'),
    audioPathMax: defineValue(audioNode, 'SHOWDUINO_AUDIO_PATH_MAX'),
    audioRelMax: defineValue(audioNode, 'SHOWDUINO_AUDIO_REL_MAX'),
    // 63 - len("AUDIO:NODE:PLAY:"); derived, not a #define.
    audioFileMax: defineValue(shdo, 'SHOWDUINO_SHDO_CMD_MAX') - 'AUDIO:NODE:PLAY:'.length - 1,
    ambiencePathMax: Number(firstMatch(ambience, /strlen\(p\)>=(\d+)\)/, 'ambience path cap')),
    deskCommandMax: defineValue(protocolVersion, 'SHOWDUINO_DESK_COMMAND_MAX'),
    schema: defineString(version, 'SHOWDUINO_SHDO_SCHEMA_NAME'),
    packageFormat: defineString(version, 'SHOWDUINO_SHDO_PACKAGE_FORMAT'),
    packageVersion: defineValue(version, 'SHOWDUINO_SHDO_PACKAGE_VERSION'),
    runtimeAuthority: firstMatch(shdo, /strcmp\(runtimeAuthority, "([^"]+)"\)/, 'runtimeAuthority literal'),
    transport: firstMatch(shdo, /strcmp\(transport, "([^"]+)"\)/, 'transport literal'),
    pixelFx: canonicalFx,
    pixelFxAliases: pixelAliases,
    lampFx: lampTable,
    lampFxAliases: lampAliases,
    lampCueTokens
  };
}

function firmwareCommit(root) {
  try {
    return execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch (e) {
    return 'unknown (not a git checkout)';
  }
}

function renderLimitsBlock(limits) {
  const lines = [
    '  var LIMITS = Object.freeze({',
    '    fileBytes: ' + limits.fileBytes + ', // SHOWDUINO_SHDO_MAX_BYTES (showduino_deploy.h:26)',
    '    maxDevices: ' + limits.maxDevices + ', // SHOWDUINO_SHDO_MAX_DEVICES (showduino_shdo.h:30)',
    '    maxClips: ' + limits.maxClips + ', // SHOWDUINO_SHDO_MAX_CUES, clips parsed (showduino_shdo.h:31)',
    '    maxCues: ' + limits.maxCues + ', // SHOWDUINO_SHDO_MAX_CUES, compiled cues (shdoAddCue)',
    '    maxPixelSlots: ' + limits.maxPixelSlots + ', // SHOWDUINO_SHDO_PIXEL_SLOTS (showduino_shdo.h:32)',
    '    cmdMax: ' + limits.cmdMax + ', // SHOWDUINO_SHDO_CMD_MAX incl. NUL; commands must be <64 chars',
    '    idMax: ' + limits.idMax + ', // SHOWDUINO_SHDO_ID_MAX; IDs fit 47 bytes',
    '    nameMax: ' + limits.nameMax + ', // SHOWDUINO_SHDO_NAME_MAX; names fit 63 bytes',
    '    textMax: ' + limits.textMax + ', // SHOWDUINO_SHDO_TEXT_MAX; descriptions fit 127 bytes',
    '    authorMax: ' + limits.authorMax + ', // SHOWDUINO_SHDO_AUTHOR_MAX; authors fit 63 bytes',
    '    cueIdMax: ' + limits.cueIdMax + ', // SHOWDUINO_SHDO_CUE_ID_MAX (compiled cue ids c0001…)',
    '    typeMax: ' + limits.typeMax + ', // SHOWDUINO_SHDO_TYPE_MAX; compiled cue type only (ShdoCue.type), NOT clip/device types',
    '    deviceTypeMax: ' + limits.deviceTypeMax + ', // ShdoDevice.type; device types fit 23 bytes',
    '    clipTypeMax: ' + limits.clipTypeMax + ', // ShdoClip.type; clip types fit 23 bytes',
    '    paramsEffectMax: ' + limits.paramsEffectMax + ', // ShdoParams.effect; effect names fit 23 bytes',
    '    paramsSecondaryMax: ' + limits.paramsSecondaryMax + ', // ShdoParams.secondary; secondary colours fit 15 bytes',
    '    paramsOutMax: ' + limits.paramsOutMax + ', // ShdoParams.out; MOSFET outputs fit 11 bytes',
    '    paramsModeMax: ' + limits.paramsModeMax + ', // ShdoParams.mode; MOSFET modes fit 11 bytes',
    '    fxMax: ' + limits.fxMax + ', // lamp/pixel fx buffers; effect tokens fit 23 bytes',
    '    projectVersionMax: ' + limits.projectVersionMax + ', // project revision/version string buffer',
    '    keyMax: ' + limits.keyMax + ', // ShdoJson key buffers are char[32]; keys fit 31 bytes',
    '    nestingMax: ' + limits.nestingMax + ', // ShdoJson::skipValue depth',
    '    paramsFileMax: ' + limits.paramsFileMax + ', // ShdoParams.file[80]; audio/asset names fit 79 bytes',
    '    deviceNodeIdMax: ' + limits.deviceNodeIdMax + ', // ShdoDevice.nodeId[16]; binding nodeIds fit 15 bytes',
    '    pixelIdMax: ' + limits.pixelIdMax + ', // SHOWDUINO_PIXEL_ID_MAX (showduino_pixel_node.h:30)',
    '    pixelNodeMaxPixels: ' + limits.pixelNodeMaxPixels + ', // SHOWDUINO_PIXEL_NODE_MAX_PIXELS',
    '    mosfetIdMax: ' + limits.mosfetIdMax + ', // SHOWDUINO_MOSFET_ID_MAX',
    '    mosfetMaxNodes: ' + limits.mosfetMaxNodes + ', // SHOWDUINO_MOSFET_NODE_MAX_NODES',
    '    mosfetOutCount: ' + limits.mosfetOutCount + ', // SHOWDUINO_MOSFET_OUT_COUNT',
    '    mosfetDurationMaxMs: ' + limits.mosfetDurationMaxMs + ', // SHOWDUINO_MOSFET_DURATION_MAX_MS',
    '    audioPathMax: ' + limits.audioPathMax + ', // SHOWDUINO_AUDIO_PATH_MAX',
    '    audioRelMax: ' + limits.audioRelMax + ', // SHOWDUINO_AUDIO_REL_MAX',
    '    audioFileMax: ' + limits.audioFileMax + ', // 63 - len("AUDIO:NODE:PLAY:"); audio file names fit 47 chars',
    '    ambiencePathMax: ' + limits.ambiencePathMax + ', // showduinoAmbienceTimelineCommandAllowed: path <96 chars',
    '    deskCommandMax: ' + limits.deskCommandMax + ', // SHOWDUINO_DESK_COMMAND_MAX',
    "    schema: '" + limits.schema + "', // SHOWDUINO_SHDO_SCHEMA_NAME",
    "    packageFormat: '" + limits.packageFormat + "', // SHOWDUINO_SHDO_PACKAGE_FORMAT",
    '    packageVersion: ' + limits.packageVersion + ', // SHOWDUINO_SHDO_PACKAGE_VERSION',
    "    runtimeAuthority: '" + limits.runtimeAuthority + "',",
    "    transport: '" + limits.transport + "'",
    '  });'
  ];
  return lines.join('\n');
}

function wrapList(items, perLine) {
  const rows = [];
  for (let i = 0; i < items.length; i += perLine) {
    rows.push('    ' + items.slice(i, i + perLine).map((s) => "'" + s + "'").join(', ') + (i + perLine < items.length ? ',' : ''));
  }
  return rows.join('\n');
}

function renderFxBlock(limits) {
  const lines = [
    '  var PIXEL_FX = Object.freeze([',
    wrapList(limits.pixelFx, 8),
    '  ]);',
    '  var PIXEL_FX_ALIASES = Object.freeze(' + JSON.stringify(limits.pixelFxAliases) + ');',
    '  var LAMP_FX = Object.freeze([',
    wrapList(limits.lampFx, 4),
    '  ]);',
    '  var LAMP_FX_ALIASES = Object.freeze(' + JSON.stringify(limits.lampFxAliases) + ');',
    '  var LAMP_CUE_TOKENS = Object.freeze(' + JSON.stringify(limits.lampCueTokens) + ');'
  ];
  return lines.join('\n');
}

function replaceBlock(text, begin, end, replacement) {
  const start = text.indexOf(begin);
  const stop = text.indexOf(end);
  if (start === -1 || stop === -1 || stop < start) throw new Error('Generated block markers not found in shdo-validate.cjs');
  const lineStart = text.lastIndexOf('\n', start) + 1;
  const lineEnd = text.indexOf('\n', stop) + 1;
  return text.slice(0, lineStart) + '  ' + begin + '\n' + replacement + '\n  ' + end + '\n' + text.slice(lineEnd);
}

function main(argv) {
  let firmwareRoot = process.env.SHDO_FIRMWARE_ROOT || null;
  let check = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--firmware-root') firmwareRoot = argv[i + 1], i += 1;
    else if (argv[i] === '--check') check = true;
    else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log('Usage: node tools/shdo-validator/generate-limits.mjs --firmware-root <dir> [--check]');
      return 0;
    }
  }
  if (!firmwareRoot) {
    const sibling = path.resolve(HERE, '..', '..', '..', 'new_showduino');
    firmwareRoot = fs.existsSync(path.join(sibling, 'protocol', 'showduino_shdo.h')) ? sibling : null;
  }
  if (!firmwareRoot) {
    console.error('No firmware checkout found. Pass --firmware-root <new_showduino checkout>.');
    return 2;
  }
  const limits = extract(firmwareRoot);
  const commit = firmwareCommit(firmwareRoot);
  const jsonDoc = {
    generatedFrom: {
      repo: 'sumkindafreak/new_showduino',
      commit,
      headers: [
        'protocol/showduino_shdo.h', 'protocol/showduino_deploy.h', 'protocol/showduino_version.h',
        'protocol/showduino_pixel_node.h', 'protocol/showduino_mosfet_node.h',
        'protocol/showduino_audio_node.h', 'protocol/showduino_pixel_fx.h',
        'protocol/showduino_lamp_node.h', 'protocol/showduino_ambience_command.h',
        'protocol/showduino_protocol_version.h'
      ]
    },
    limits: (({ pixelFx, pixelFxAliases, lampFx, lampFxAliases, lampCueTokens, ...rest }) => rest)(limits),
    pixelFx: limits.pixelFx,
    pixelFxAliases: limits.pixelFxAliases,
    lampFx: limits.lampFx,
    lampFxAliases: limits.lampFxAliases,
    lampCueTokens: limits.lampCueTokens
  };
  const jsonText = JSON.stringify(jsonDoc, null, 2) + '\n';
  const currentValidator = fs.readFileSync(VALIDATOR, 'utf8');
  const nextValidator = replaceBlock(
    replaceBlock(currentValidator,
      '/* BEGIN GENERATED LIMITS */',
      '/* END GENERATED LIMITS */',
      renderLimitsBlock(limits)),
    '/* BEGIN GENERATED FX TABLES */',
    '/* END GENERATED FX TABLES */',
    renderFxBlock(limits));
  const currentJson = fs.existsSync(LIMITS_JSON) ? fs.readFileSync(LIMITS_JSON, 'utf8') : null;
  if (check) {
    const problems = [];
    // The commit hash is provenance, not a limit: a firmware commit that
    // does not touch the headers must not report drift. Compare the table
    // content with the commit normalised out.
    let currentJsonNormalised = currentJson;
    if (currentJson) {
      try {
        const parsed = JSON.parse(currentJson);
        if (parsed.generatedFrom) parsed.generatedFrom.commit = commit;
        currentJsonNormalised = JSON.stringify(parsed, null, 2) + '\n';
      } catch (e) {
        currentJsonNormalised = null;
      }
    }
    if (currentJsonNormalised !== jsonText) problems.push('limits.json differs from the firmware headers at ' + commit);
    if (currentValidator !== nextValidator) problems.push('shdo-validate.cjs GENERATED blocks differ from the firmware headers at ' + commit);
    if (problems.length) {
      problems.forEach((p) => console.error('DRIFT: ' + p));
      console.error('Run generate-limits.mjs (without --check) against the same firmware checkout to update the table.');
      return 1;
    }
    console.log('Limits table matches the firmware headers at ' + commit + '.');
    return 0;
  }
  fs.writeFileSync(LIMITS_JSON, jsonText);
  fs.writeFileSync(VALIDATOR, nextValidator);
  console.log('Limits table regenerated from firmware headers at ' + commit + '.');
  return 0;
}

process.exit(main(process.argv.slice(2)));

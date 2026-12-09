/* Showduino .shdo validator — one canonical implementation of audit §11 rules V01–V23.
 *
 * Validates a .shdo production file against the P4 Show Engine compiler
 * (protocol/showduino_shdo.h, shdoCompile()) as it stands on the firmware
 * branch this validator was built against, plus the deploy-session gate
 * (protocol/showduino_deploy.h, SHOWDUINO_SHDO_MAX_BYTES) and the on-SD
 * runtime parser (ProductionFormat.cpp, duplicate cue IDs).
 *
 * Dependency-free. UMD: `require()` in Node, `window.ShdoValidator` in a browser.
 * No network, no hardware, no file access — callers pass the file text in.
 *
 * Finding shape: { rule, severity, level, clipId?, deviceId?, message, firmwareRef }
 *   severity: CRITICAL | HIGH | MEDIUM | LOW  (audit §11.2 — how bad it is for the show)
 *   level:    error | warning | info         (whether the P4 refuses the file)
 *   - level "error" mirrors a firmware refusal: shdoCompile() != SHDO_OK, or the
 *     deploy session would refuse the file (>48 KiB). The differential test
 *     (firmware tools/production-tests/shdo_validator_diff.cjs) asserts exactly this:
 *     validator-has-error == firmware-refuses for every corpus file.
 *   - level "warning" is a real hazard the firmware silently accepts (overlapping
 *     audio, held outputs, silent clamps, duplicate IDs). Warnings never fail the
 *     differential test and never fail the CLI unless --warnings-as-errors is given.
 *   - level "info" is authoring-only noise (disabled clips, raw commands, ignored sections).
 *
 * Where the audit's §11.2 severity table differs from the firmware at this branch,
 * the validator follows the firmware and says so in the finding and in README.md:
 *   - V04 safety: the firmware now REQUIRES the safety block (AUD-F12, commit
 *     a486be4), so a missing/weak safety block is an error, not a warning.
 *   - V20 pixel effects: the firmware now refuses unknown pixel effects
 *     (commit 8530522), so an unknown effect is an error, not a warning.
 *   - V15 audio overlap: per-clip STOP + end-STOP suppression (AUD-H06/H09,
 *     commit 7c2f854) mean an overlap no longer kills a different clip — it cuts
 *     the earlier clip short. Firmware accepts it, so it is a warning, not an error.
 *   - V02 package.format: the firmware never reads it (only package.version),
 *     so a wrong format is a Studio-level warning, not an error.
 *   - V11 lamp node ID: the firmware silently falls back to the broadcast
 *     LAMP:NODE: prefix for an invalid node ID instead of refusing, so it is a
 *     warning, not an error.
 *   - V14 duplicate IDs: the firmware never checks them in shdoCompile()
 *     (the runtime parser checks compiled cue IDs, which are generated
 *     c0001…, so they cannot collide), so duplicates are warnings.
 *   - Audio volume >100: the firmware now REFUSES it (AUD-F24, commit 8bf730f),
 *     so V19 reports it as an error, not a silent-clamp warning.
 *   - Audio rate: an audio clip with NO params object anywhere compiles with
 *     rate 0 and is refused (shdoParseClip zero-initialises params; only a
 *     parsed params object sets rate 1). Verified against the real compiler.
 *
 * Limits table: the LIMITS literal below is the pinned table; regenerate it
 * from the firmware headers with tools/shdo-validator/generate-limits.mjs
 * (and --check in CI). The generator rewrites the marked block in this file.
 */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.ShdoValidator = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';

  /* Limits below are generated from the firmware headers by
   * tools/shdo-validator/generate-limits.mjs — edit the headers, then re-run
   * the generator; do not hand-edit values inside the GENERATED blocks. */
  /* BEGIN GENERATED LIMITS */
  var LIMITS = Object.freeze({
    fileBytes: 49152, // SHOWDUINO_SHDO_MAX_BYTES (showduino_deploy.h:26)
    maxDevices: 32, // SHOWDUINO_SHDO_MAX_DEVICES (showduino_shdo.h:30)
    maxClips: 512, // SHOWDUINO_SHDO_MAX_CUES, clips parsed (showduino_shdo.h:31)
    maxCues: 512, // SHOWDUINO_SHDO_MAX_CUES, compiled cues (shdoAddCue)
    maxPixelSlots: 16, // SHOWDUINO_SHDO_PIXEL_SLOTS (showduino_shdo.h:32)
    cmdMax: 64, // SHOWDUINO_SHDO_CMD_MAX incl. NUL; commands must be <64 chars
    idMax: 48, // SHOWDUINO_SHDO_ID_MAX; IDs fit 47 bytes
    nameMax: 64, // SHOWDUINO_SHDO_NAME_MAX; names fit 63 bytes
    textMax: 128, // SHOWDUINO_SHDO_TEXT_MAX; descriptions fit 127 bytes
    authorMax: 64, // SHOWDUINO_SHDO_AUTHOR_MAX; authors fit 63 bytes
    cueIdMax: 40, // SHOWDUINO_SHDO_CUE_ID_MAX (compiled cue ids c0001…)
    typeMax: 12, // SHOWDUINO_SHDO_TYPE_MAX; compiled cue type only (ShdoCue.type), NOT clip/device types
    deviceTypeMax: 24, // ShdoDevice.type; device types fit 23 bytes
    clipTypeMax: 24, // ShdoClip.type; clip types fit 23 bytes
    paramsEffectMax: 24, // ShdoParams.effect; effect names fit 23 bytes
    paramsSecondaryMax: 16, // ShdoParams.secondary; secondary colours fit 15 bytes
    paramsOutMax: 12, // ShdoParams.out; MOSFET outputs fit 11 bytes
    paramsModeMax: 12, // ShdoParams.mode; MOSFET modes fit 11 bytes
    fxMax: 24, // lamp/pixel fx buffers; effect tokens fit 23 bytes
    projectVersionMax: 24, // project revision/version string buffer
    keyMax: 32, // ShdoJson key buffers are char[32]; keys fit 31 bytes
    nestingMax: 10, // ShdoJson::skipValue depth
    paramsFileMax: 80, // ShdoParams.file[80]; audio/asset names fit 79 bytes
    deviceNodeIdMax: 16, // ShdoDevice.nodeId[16]; binding nodeIds fit 15 bytes
    pixelIdMax: 12, // SHOWDUINO_PIXEL_ID_MAX (showduino_pixel_node.h:30)
    pixelNodeMaxPixels: 512, // SHOWDUINO_PIXEL_NODE_MAX_PIXELS
    mosfetIdMax: 12, // SHOWDUINO_MOSFET_ID_MAX
    mosfetMaxNodes: 8, // SHOWDUINO_MOSFET_NODE_MAX_NODES
    mosfetOutCount: 4, // SHOWDUINO_MOSFET_OUT_COUNT
    mosfetDurationMaxMs: 600000, // SHOWDUINO_MOSFET_DURATION_MAX_MS
    audioPathMax: 79, // SHOWDUINO_AUDIO_PATH_MAX
    audioRelMax: 63, // SHOWDUINO_AUDIO_REL_MAX
    audioFileMax: 47, // 63 - len("AUDIO:NODE:PLAY:"); audio file names fit 47 chars
    ambiencePathMax: 96, // showduinoAmbienceTimelineCommandAllowed: path <96 chars
    deskCommandMax: 96, // SHOWDUINO_DESK_COMMAND_MAX
    schema: 'showduino-production-v2', // SHOWDUINO_SHDO_SCHEMA_NAME
    packageFormat: 'showduino-production', // SHOWDUINO_SHDO_PACKAGE_FORMAT
    packageVersion: 2, // SHOWDUINO_SHDO_PACKAGE_VERSION
    runtimeAuthority: 'esp32-p4-show-engine',
    transport: 'esp32-s3-comms-controller'
  });
  /* END GENERATED LIMITS */

  /* BEGIN GENERATED FX TABLES */
  var PIXEL_FX = Object.freeze([
    'OFF', 'SOLID', 'FADE_IN', 'FADE_OUT', 'PULSE', 'BREATHE', 'FLICKER', 'CANDLE',
    'FIRE', 'LIGHTNING', 'STROBE', 'RANDOM_STROBE', 'CHASE', 'BOUNCE', 'COMET', 'WIPE',
    'REVERSE_WIPE', 'BUILD', 'SPARKLE', 'TWINKLE', 'GLITCH', 'WARNING', 'PORTAL', 'RAINBOW',
    'CUSTOM_SEQUENCE'
  ]);
  var PIXEL_FX_ALIASES = Object.freeze({"BLACKOUT":"OFF","WARNING_RED":"WARNING","PORTAL_GLOW":"PORTAL"});
  var LAMP_FX = Object.freeze([
    'CARBIDE_FLAME', 'CARBIDE_FLUTTER', 'MINER_FLAME', 'GAS_LEAK',
    'HEADLAMP_BEAM', 'OLD_FLAME', 'CAVE_EXPLORER', 'LOW_FUEL',
    'CANARY_WARNING', 'FLICKER', 'GLOW', 'COLOR_SHIFT',
    'STROBE', 'POLICE_STROBE', 'SOLID', 'FADE_IN',
    'FADE_OUT', 'PULSE', 'BREATHE', 'CANDLE',
    'FIRE', 'RANDOM_FLICKER', 'FAULT_FLICKER', 'STEADY_FLAME',
    'LOW_FLAME', 'UNSTABLE', 'FLARE', 'DYING_FLAME'
  ]);
  var LAMP_FX_ALIASES = Object.freeze({"BURNING":"STEADY_FLAME","STEADY":"STEADY_FLAME","UNSTABLE_FLAME":"UNSTABLE"});
  var LAMP_CUE_TOKENS = Object.freeze({"IGNITE":"IGNITE","STRIKE":"IGNITE","EXTINGUISH":"EXTINGUISH","OFF":"EXTINGUISH"});
  /* END GENERATED FX TABLES */

  var RULES = Object.freeze({
    V01: { severity: 'CRITICAL', title: 'Single JSON object, no trailing data, ≤48 KiB, nesting ≤10 in skipped values' },
    V02: { severity: 'CRITICAL', title: 'schema is showduino-production-v2; package.version absent or 2' },
    V03: { severity: 'CRITICAL', title: 'project.id + project.name present, valid ID, field byte caps' },
    V04: { severity: 'CRITICAL', title: 'Safety block present and exact; safeOff must not be false on any MOSFET clip' },
    V05: { severity: 'CRITICAL', title: 'architecture.runtimeAuthority / transport rules' },
    V06: { severity: 'CRITICAL', title: 'Every clip type is supported (or a raw command from the allowlist)' },
    V07: { severity: 'CRITICAL', title: 'Every enabled non-test/log clip names a declared device with a matching route' },
    V08: { severity: 'CRITICAL', title: 'Counts: ≤32 devices, ≤512 clips, ≤512 compiled cues, non-empty timeline' },
    V09: { severity: 'CRITICAL', title: 'Every generated command <64 chars; audio/ambience file rules' },
    V10: { severity: 'CRITICAL', title: 'Typed params: u32 integers, JSON booleans, string buffers, readable escapes, keys ≤31 bytes' },
    V11: { severity: 'CRITICAL', title: 'Node-ID formats; startPixel+count within the declared pixel region' },
    V12: { severity: 'CRITICAL', title: 'MOSFET channel 1–4; mode hold/pulse/fade; timings within 1–600000 ms' },
    V13: { severity: 'HIGH', title: 'Pixel slot allocation simulated exactly as firmware (time-aware, 16 slots)' },
    V14: { severity: 'HIGH', title: 'Duplicate clip / device IDs' },
    V15: { severity: 'HIGH', title: 'Conflicting outputs at the same time (audio overlap, MOSFET end-OFF, lamp double-IGNITE)' },
    V16: { severity: 'HIGH', title: 'Unsafe held states (duration 0 with no later OFF/STOP/EXTINGUISH)' },
    V17: { severity: 'HIGH', title: 'Unreachable / dead cues (disabled, empty type, unreferenced by any scene)' },
    V18: { severity: 'MEDIUM', title: 'Production duration vs max cue end time' },
    V19: { severity: 'MEDIUM', title: 'Silent-clamp audit: report the value the firmware actually uses' },
    V20: { severity: 'MEDIUM', title: 'Effect tokens are in the firmware vocabulary' },
    V21: { severity: 'MEDIUM', title: 'Audio polyphony: >1 audio clip starting at the same millisecond' },
    V22: { severity: 'LOW', title: 'Raw command clips use allowed prefixes only' },
    V23: { severity: 'LOW', title: 'Firmware-ignored sections and scene-membership mismatches' }
  });

  var ROUTES_BY_TYPE = Object.freeze({
    pixel: ['p4-show-pixels', 'pixel-node', 'audio-node-pixels', 'estop-node-pixels'],
    audio: ['audio-node', 'p4-ambience'],
    mosfet: ['mosfet-node'],
    lamp: ['lamp-node'], lighting: ['lamp-node'], fx: ['lamp-node']
  });
  var COMPILED_TYPES = ['pixel', 'audio', 'mosfet', 'lamp', 'lighting', 'fx', 'test', 'log'];
  var RAW_PREFIXES = ['PIXEL:', 'AUDIO:NODE:', 'LAMP:', 'MOSFET:NODE:', 'INTERNAL:'];
  var U32_MAX = 4294967295;

  var encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;
  function utf8Bytes(text) {
    var value = String(text);
    if (encoder) return encoder.encode(value).length;
    return unescape(encodeURIComponent(value)).length;
  }

  function clampU32(value, lo, hi, fallback) {
    if (value < lo || value > hi) return fallback;
    return value;
  }

  // shdoEffectToken(): uppercase, space/dash -> _, other chars stripped, empty -> SOLID.
  function effectToken(input) {
    var src = (input && String(input).length) ? String(input) : 'SOLID';
    var out = '';
    for (var i = 0; i < src.length && out.length < LIMITS.fxMax - 1; i += 1) {
      var c = src[i];
      if (c === ' ' || c === '-') c = '_';
      else c = c.toUpperCase();
      if (!/[A-Z0-9_]/.test(c)) continue;
      out += c;
    }
    return out.length ? out : 'SOLID';
  }

  function lowerCopy(text, maxLen) {
    return String(text).toLowerCase().slice(0, maxLen);
  }

  // shdoIdOk() on the lower-cased production ID.
  function productionIdOk(id) {
    var value = String(id);
    if (!value || value.length >= LIMITS.idMax) return false;
    if (!/^[a-z0-9]/.test(value)) return false;
    return /^[a-z0-9_-]+$/.test(value);
  }

  // showduino_mosfet_id_ok(): MOSFET-<1..8>, 8..12 chars, case-insensitive prefix.
  function mosfetIdOk(id) {
    var value = String(id || '');
    if (value.length < 8 || value.length > LIMITS.mosfetIdMax) return false;
    var m = /^(?:MOSFET|mosfet)-(\d+)$/.exec(value);
    if (!m) return false;
    var n = Number(m[1]);
    return n >= 1 && n <= LIMITS.mosfetMaxNodes;
  }

  // showduino_lamp_is_logical_id() + showduino_lamp_id_ok(): LAMP-<1..4 digits>, no colon.
  function lampIdOk(id) {
    var value = String(id || '');
    if (value.indexOf(':') !== -1) return false;
    return /^LAMP-\d{1,4}$/.test(value);
  }

  // shdoMosfetChannel(): "out1".."out4" (case-insensitive) or "1".."4"; empty -> 1; else 0.
  function mosfetChannel(outToken) {
    if (!outToken) return 1;
    var value = String(outToken);
    var m = /^[Oo][Uu][Tt]([1-4])$/.exec(value);
    if (m) return Number(m[1]);
    if (/^[1-4]$/.test(value)) return Number(value);
    return 0;
  }

  // showduino_audio_path_check() + showduino_audio_resolve_asset_path().
  // Returns 'OK' or a reason string. Mirrors the firmware exactly, including that
  // .wav and .mp3 are both accepted (MP3 playback on hardware is UNVERIFIED).
  function audioPathCheck(rel) {
    if (!rel) return 'empty file name';
    var n = rel.length;
    if (n > LIMITS.audioRelMax) return 'file name is longer than ' + LIMITS.audioRelMax + ' characters';
    if (rel.indexOf('..') !== -1 || rel.indexOf('\\') !== -1 || rel.indexOf('//') !== -1) {
      return 'file name contains "..", "\\" or "//"';
    }
    for (var i = 0; i < n; i += 1) {
      var c = rel[i];
      if (!/[A-Za-z0-9_.\/-]/.test(c)) return 'file name contains a character the Audio Node refuses: ' + JSON.stringify(c);
    }
    var lower = rel.toLowerCase();
    if (lower.slice(-4) !== '.wav' && lower.slice(-4) !== '.mp3') {
      return 'file name must end in .wav or .mp3';
    }
    return 'OK';
  }

  function audioResolveAssetPath(file) {
    var SHOW_ROOT = '/showduino/audio';
    var CHAMBER_ROOT = '/The_Chamber';
    if (!file) return 'empty file name';
    if (file.slice(0, CHAMBER_ROOT.length) === CHAMBER_ROOT && file[CHAMBER_ROOT.length] === '/') {
      var rel = file.slice(CHAMBER_ROOT.length + 1);
      var checked = audioPathCheck(rel);
      if (checked !== 'OK') return checked;
      if (file.length > LIMITS.audioPathMax) return 'resolved path is longer than ' + LIMITS.audioPathMax + ' characters';
      return 'OK';
    }
    var use = file;
    if (file[0] === '/') {
      if (file.slice(0, SHOW_ROOT.length) !== SHOW_ROOT) return 'absolute path is outside /showduino/audio';
      if (file[SHOW_ROOT.length] !== '/' && file[SHOW_ROOT.length] !== undefined && file.length !== SHOW_ROOT.length) {
        return 'absolute path is outside /showduino/audio';
      }
      use = file[SHOW_ROOT.length] === '/' ? file.slice(SHOW_ROOT.length + 1) : '';
      if (!use) return 'empty file name';
    }
    var result = audioPathCheck(use);
    if (result !== 'OK') return result;
    if (SHOW_ROOT.length + 1 + use.length > LIMITS.audioPathMax) {
      return 'resolved path is longer than ' + LIMITS.audioPathMax + ' characters';
    }
    return 'OK';
  }

  // showduinoAmbienceTimelineCommandAllowed().
  function ambienceTimelineCommandAllowed(cmd) {
    if (!cmd || cmd.length >= LIMITS.deskCommandMax) return false;
    if (cmd === 'AMBIENCE:STOP') return true;
    if (cmd.slice(0, 14) === 'AMBIENCE:STOP:') return ambiencePathOk(cmd.slice(14));
    if (cmd.slice(0, 16) === 'AMBIENCE:VOLUME:') {
      var digits = cmd.slice(16);
      if (!/^\d{1,3}$/.test(digits)) return false;
      return Number(digits) <= 100;
    }
    if (cmd.slice(0, 14) === 'AMBIENCE:PLAY:' || cmd.slice(0, 14) === 'AMBIENCE:LOOP:') {
      return ambiencePathOk(cmd.slice(14));
    }
    return false;
  }

  function ambiencePathOk(path) {
    var base = '/showduino/audio/ambience/';
    if (path.slice(0, base.length) !== base || path.length >= LIMITS.ambiencePathMax) return false;
    var file = path.slice(base.length);
    var n = file.length;
    if (n < 5 || file.slice(-4) !== '.wav' || file.indexOf('..') !== -1) return false;
    for (var i = 0; i < n; i += 1) {
      if (!/[A-Za-z0-9_.\- ]/.test(file[i])) return false;
    }
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* JSON parsing                                                        */
  /*                                                                     */
  /* The firmware has TWO string readers: ShdoJson::string() (strict —  */
  /* only \" \\ \/ \n \r \t, with \n\r\t mapped to space) for fields it */
  /* parses, and skipString() (any escape, no length limit) for skipped */
  /* values. A \u escape in project.name is INVALID_JSON; the same      */
  /* escape inside metadata is fine. So this parser keeps the raw       */
  /* literal of every string/number/boolean and lets the model builder  */
  /* apply the strict rule only where the firmware does. Raw control    */
  /* characters are rejected everywhere (both firmware readers do).     */
  /* ------------------------------------------------------------------ */

  function ParseError(message, at) {
    this.name = 'ShdoParseError';
    this.message = message;
    this.at = at || 0;
  }
  ParseError.prototype = Object.create(Error.prototype);

  function JsonParser(text) {
    this.text = text;
    this.pos = 0;
    this.len = text.length;
  }

  JsonParser.prototype.error = function (message) {
    throw new ParseError(message + ' (at byte ' + this.pos + ')', this.pos);
  };

  JsonParser.prototype.ws = function () {
    while (this.pos < this.len) {
      var c = this.text[this.pos];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') this.pos += 1;
      else break;
    }
  };

  JsonParser.prototype.parse = function () {
    if (this.len > 0 && this.text.charCodeAt(0) === 0xfeff) this.error('file starts with a byte-order mark; the P4 JSON reader rejects it');
    this.ws();
    var value = this.value();
    this.ws();
    if (this.pos !== this.len) this.error('trailing data after the JSON document');
    return value;
  };

  JsonParser.prototype.value = function () {
    this.ws();
    if (this.pos >= this.len) this.error('unexpected end of file');
    var c = this.text[this.pos];
    if (c === '{') return this.object();
    if (c === '[') return this.array();
    if (c === '"') return this.stringNode();
    if (c === 't' || c === 'f') return this.boolNode();
    if (c === 'n') {
      if (this.text.slice(this.pos, this.pos + 4) !== 'null') this.error('invalid literal');
      this.pos += 4;
      return { t: 'null' };
    }
    if (c === '-' || (c >= '0' && c <= '9')) return this.numberNode();
    this.error('unexpected character ' + JSON.stringify(c));
    return null;
  };

  // Lax string read (firmware skipString semantics): any escape is skipped,
  // raw control characters are rejected. Decodes the standard escapes and
  // \uXXXX so the value is usable; strictness is checked later, per position.
  JsonParser.prototype.stringNode = function () {
    var start = this.pos;
    if (this.text[this.pos] !== '"') this.error('expected a string');
    this.pos += 1;
    var out = '';
    while (this.pos < this.len) {
      var c = this.text[this.pos];
      if (c === '"') {
        this.pos += 1;
        return { t: 'str', v: out, raw: this.text.slice(start, this.pos) };
      }
      var code = this.text.charCodeAt(this.pos);
      if (code < 0x20) this.error('raw control character in string');
      if (c === '\\') {
        this.pos += 1;
        if (this.pos >= this.len) this.error('dangling escape at end of file');
        var esc = this.text[this.pos];
        if (esc === 'u') {
          var hex = this.text.slice(this.pos + 1, this.pos + 5);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) this.error('invalid \\u escape');
          out += String.fromCharCode(parseInt(hex, 16));
          this.pos += 5;
        } else {
          if (esc === 'n') out += '\n';
          else if (esc === 'r') out += '\r';
          else if (esc === 't') out += '\t';
          else if (esc === 'b') out += '\b';
          else if (esc === 'f') out += '\f';
          else if (esc === '/') out += '/';
          else if (esc === '\\') out += '\\';
          else if (esc === '"') out += '"';
          else this.error('invalid escape \\' + esc);
          this.pos += 1;
        }
      } else {
        out += c;
        this.pos += 1;
      }
    }
    this.error('unterminated string');
    return null;
  };

  JsonParser.prototype.numberNode = function () {
    var start = this.pos;
    if (this.text[this.pos] === '-') this.pos += 1;
    if (this.text[this.pos] === '0') this.pos += 1;
    else if (this.text[this.pos] >= '1' && this.text[this.pos] <= '9') {
      while (this.pos < this.len && this.text[this.pos] >= '0' && this.text[this.pos] <= '9') this.pos += 1;
    } else this.error('invalid number');
    if (this.text[this.pos] === '.') {
      this.pos += 1;
      if (!(this.text[this.pos] >= '0' && this.text[this.pos] <= '9')) this.error('invalid number');
      while (this.pos < this.len && this.text[this.pos] >= '0' && this.text[this.pos] <= '9') this.pos += 1;
    }
    if (this.text[this.pos] === 'e' || this.text[this.pos] === 'E') {
      this.pos += 1;
      if (this.text[this.pos] === '+' || this.text[this.pos] === '-') this.pos += 1;
      if (!(this.text[this.pos] >= '0' && this.text[this.pos] <= '9')) this.error('invalid number');
      while (this.pos < this.len && this.text[this.pos] >= '0' && this.text[this.pos] <= '9') this.pos += 1;
    }
    var raw = this.text.slice(start, this.pos);
    return { t: 'num', v: Number(raw), raw: raw };
  };

  JsonParser.prototype.boolNode = function () {
    if (this.text.slice(this.pos, this.pos + 4) === 'true') {
      this.pos += 4;
      return { t: 'bool', v: true, raw: 'true' };
    }
    if (this.text.slice(this.pos, this.pos + 5) === 'false') {
      this.pos += 5;
      return { t: 'bool', v: false, raw: 'false' };
    }
    this.error('invalid literal');
    return null;
  };

  JsonParser.prototype.object = function () {
    this.pos += 1;
    var members = [];
    this.ws();
    if (this.text[this.pos] === '}') {
      this.pos += 1;
      return { t: 'obj', m: members };
    }
    for (;;) {
      this.ws();
      if (this.text[this.pos] !== '"') this.error('expected an object key string');
      var key = this.stringNode();
      this.ws();
      if (this.text[this.pos] !== ':') this.error('expected ":" after object key');
      this.pos += 1;
      var val = this.value();
      members.push({ k: key.v, kr: key.raw, v: val });
      this.ws();
      if (this.text[this.pos] === '}') {
        this.pos += 1;
        return { t: 'obj', m: members };
      }
      if (this.text[this.pos] !== ',') this.error('expected "," or "}" in object');
      this.pos += 1;
    }
  };

  JsonParser.prototype.array = function () {
    this.pos += 1;
    var items = [];
    this.ws();
    if (this.text[this.pos] === ']') {
      this.pos += 1;
      return { t: 'arr', items: items };
    }
    for (;;) {
      items.push(this.value());
      this.ws();
      if (this.text[this.pos] === ']') {
        this.pos += 1;
        return { t: 'arr', items: items };
      }
      if (this.text[this.pos] !== ',') this.error('expected "," or "]" in array');
      this.pos += 1;
    }
  };

  // Max nesting depth of a skipped subtree (root = 0). Firmware skipValue()
  // fails when depth > 10, so a skipped value nested deeper than 10 is an error.
  function skippedDepth(node, depth) {
    if (!node || node.t === 'str' || node.t === 'num' || node.t === 'bool' || node.t === 'null') return depth;
    var max = depth;
    if (node.t === 'obj') {
      for (var i = 0; i < node.m.length; i += 1) {
        max = Math.max(max, skippedDepth(node.m[i].v, depth + 1));
      }
    } else if (node.t === 'arr') {
      for (var j = 0; j < node.items.length; j += 1) {
        max = Math.max(max, skippedDepth(node.items[j], depth + 1));
      }
    }
    return max;
  }

  // Strict string check (ShdoJson::string): only \" \\ \/ \n \r \t escapes,
  // with \n \r \t mapped to a space in the stored value. Returns the stored
  // value, or null when the raw literal is unreadable by the P4.
  function strictStringValue(node) {
    if (!node || node.t !== 'str') return null;
    var raw = node.raw;
    var inner = raw.slice(1, -1);
    var out = '';
    for (var i = 0; i < inner.length; i += 1) {
      var c = inner[i];
      if (c === '\\') {
        var esc = inner[i + 1];
        if (esc === 'n' || esc === 'r' || esc === 't') { out += ' '; i += 1; }
        else if (esc === '"' || esc === '\\' || esc === '/') { out += esc; i += 1; }
        else return null;
      } else {
        out += c;
      }
    }
    return out;
  }

  function lastMember(obj, key) {
    if (!obj || obj.t !== 'obj') return null;
    var found = null;
    for (var i = 0; i < obj.m.length; i += 1) {
      if (obj.m[i].k === key) found = obj.m[i].v;
    }
    return found;
  }

  function isU32Node(node) {
    return !!node && node.t === 'num' && /^\d+$/.test(node.raw) && node.v >= 0 && node.v <= U32_MAX;
  }

  /* ------------------------------------------------------------------ */
  /* Model builder — mirrors shdoCompile()'s parsers, in document order */
  /*                                                                     */
  /* Deliberately order-sensitive, exactly like the firmware:            */
  /*  - the LAST params object (top-level or action) wins entirely;     */
  /*    parsing one resets the params to defaults first.                */
  /*  - action.type fills the clip type only if it is still empty when  */
  /*    the action is read; action.targetDeviceId always overwrites.    */
  /*  - action.value becomes params.file only if no file is set yet.    */
  /*  - an audio clip with NO params object anywhere keeps rate 0 and   */
  /*    is refused by the firmware (verified against shdoCompile).       */
  /* ------------------------------------------------------------------ */

  function Findings() {
    this.list = [];
  }
  Findings.prototype.add = function (rule, level, message, firmwareRef, clipId, deviceId) {
    var finding = {
      rule: rule,
      severity: RULES[rule].severity,
      level: level,
      message: message,
      firmwareRef: firmwareRef || ''
    };
    if (clipId !== undefined && clipId !== null && clipId !== '') finding.clipId = clipId;
    if (deviceId !== undefined && deviceId !== null && deviceId !== '') finding.deviceId = deviceId;
    this.list.push(finding);
    return finding;
  };

  function strictKey(node) {
    // Returns the stored key (escape-mapped) or null when unreadable.
    if (!node) return null;
    var value = strictStringValue(node);
    if (value === null) return null;
    return value;
  }

  function checkParsedKeys(obj, where, findings) {
    if (!obj || obj.t !== 'obj') return;
    for (var i = 0; i < obj.m.length; i += 1) {
      var keyNode = { t: 'str', raw: obj.m[i].kr, v: obj.m[i].k };
      var stored = strictKey(keyNode);
      if (stored === null) {
        findings.add('V10', 'error', where + ': field name ' + JSON.stringify(obj.m[i].k) +
          ' contains an escape the P4 JSON reader cannot read.', 'ShdoJson::string()');
      } else if (utf8Bytes(stored) > LIMITS.keyMax - 1) {
        findings.add('V10', 'error', where + ': field name ' + JSON.stringify(obj.m[i].k) +
          ' is ' + utf8Bytes(stored) + ' bytes; parsed-object keys fit ' + (LIMITS.keyMax - 1) + '.',
          'ShdoJson key buffer char[32]');
      }
    }
  }

  function readString(node, capBytes, where, findings) {
    if (!node || node.t !== 'str') {
      findings.add('V10', 'error', where + ' must be a string.', 'ShdoJson::string()');
      return null;
    }
    var stored = strictStringValue(node);
    if (stored === null) {
      findings.add('V10', 'error', where + ' contains an escape (\\b, \\f or \\u) the P4 JSON reader cannot read.',
        'ShdoJson::string() accepts only \\" \\\\ \\/ \\n \\r \\t');
      return null;
    }
    if (utf8Bytes(stored) > capBytes) {
      findings.add('V10', 'error', where + ' is ' + utf8Bytes(stored) + ' bytes; the P4 accepts up to ' + capBytes + '.',
        'ShdoJson::string() buffer');
      return null;
    }
    return stored;
  }

  function readU32(node, where, findings) {
    if (!isU32Node(node)) {
      findings.add('V10', 'error', where + ' must be a whole number from 0 to ' + U32_MAX +
        ' (it is ' + (node ? node.raw : 'missing') + ').', 'ShdoJson::u32()');
      return null;
    }
    return node.v;
  }

  function readBool(node, where, findings, rule) {
    if (!node || node.t !== 'bool') {
      findings.add(rule || 'V10', 'error', where + ' must be true or false.',
        'ShdoJson::boolean()');
      return null;
    }
    return node.v;
  }

  function checkSkipped(node, where, findings) {
    if (!node) return;
    if (skippedDepth(node, 0) > LIMITS.nestingMax) {
      findings.add('V01', 'error', where + ' is nested more than ' + LIMITS.nestingMax +
        ' levels deep; the P4 JSON reader refuses it.', 'ShdoJson::skipValue() depth 10');
    }
  }

  function clipParamDefaults() {
    // shdoParseParams() defaults (applied when a params object is parsed).
    return {
      file: '', effect: '', secondary: '', out: '', mode: '',
      startPixel: 0, segment: 0, haveSegment: false, length: 1, count: 0,
      haveLength: false, haveCount: false,
      r: 0, g: 255, b: 200, haveR: false, haveG: false, haveB: false,
      brightness: 255, speed: 50, intensity: 100, randomness: 0,
      volume: 100, duty: 100, haveDuty: false,
      state: false, haveState: false,
      pulseMs: 0, fadeInMs: 0, fadeOutMs: 0,
      fadeIn: 0, fadeOut: 0, pan: 0, rate: 1,
      reverse: false, loop: false, blackoutAtEnd: false,
      safeOff: true, haveSafeOff: false,
      sawParams: true
    };
  }

  function clipDefaults() {
    // shdoParseClip() zero-init + the defaults it sets before walking members.
    // NOTE: duty/safeOff/rate are NOT set here — without any params object
    // they stay 0/false/0, which is why a params-less audio clip is refused.
    var params = clipParamDefaults();
    params.duty = 0;
    params.safeOff = false;
    params.rate = 0;
    params.sawParams = false;
    return params;
  }

  var U32_PARAM_KEYS = ['startPixel', 'length', 'count', 'r', 'g', 'b', 'brightness',
    'speed', 'intensity', 'randomness', 'volume', 'duty', 'pulseMs', 'fadeInMs',
    'fadeOutMs', 'fadeIn', 'fadeOut', 'pan', 'rate'];
  var BOOL_PARAM_KEYS = ['reverse', 'loop', 'blackoutAtEnd', 'safeOff', 'state'];

  function parseParams(node, clip, where, findings) {
    var params = clipParamDefaults();
    if (!node || node.t !== 'obj') {
      findings.add('V01', 'error', where + ' must be an object.', 'shdoParseParams()');
      clip.params = params;
      return params;
    }
    checkParsedKeys(node, where, findings);
    for (var i = 0; i < node.m.length; i += 1) {
      var member = node.m[i];
      var key = member.k;
      var value = member.v;
      var path = where + '.' + key;
      if (key === 'file' || key === 'asset') {
        var file = readString(value, LIMITS.paramsFileMax - 1, path, findings);
        if (file !== null) params.file = file;
      } else if (key === 'effect') {
        var effect = readString(value, LIMITS.paramsEffectMax - 1, path, findings);
        if (effect !== null) params.effect = effect;
      } else if (key === 'secondary' || key === 'color') {
        var secondary = readString(value, LIMITS.paramsSecondaryMax - 1, path, findings);
        if (secondary !== null) params.secondary = secondary;
      } else if (key === 'out') {
        var out = readString(value, LIMITS.paramsOutMax - 1, path, findings);
        if (out !== null) params.out = out;
      } else if (key === 'mode') {
        var mode = readString(value, LIMITS.paramsModeMax - 1, path, findings);
        if (mode !== null) params.mode = mode;
      } else if (key === 'segment') {
        // Firmware peeks: a digit-led value must be a u32; anything else
        // (null, "", text) means "not chosen" and is skipped.
        if (value && value.t === 'num' && /^\d/.test(value.raw)) {
          var segment = readU32(value, path, findings);
          if (segment !== null) { params.segment = segment; params.haveSegment = true; }
        } else {
          checkSkipped(value, path, findings);
        }
      } else if (U32_PARAM_KEYS.indexOf(key) !== -1) {
        var num = readU32(value, path, findings);
        if (num !== null) {
          params[key] = num;
          if (key === 'length') params.haveLength = true;
          if (key === 'count') params.haveCount = true;
          if (key === 'r') params.haveR = true;
          if (key === 'g') params.haveG = true;
          if (key === 'b') params.haveB = true;
          if (key === 'duty') params.haveDuty = true;
        }
      } else if (BOOL_PARAM_KEYS.indexOf(key) !== -1) {
        var flag = readBool(value, path, findings, 'V10');
        if (flag !== null) {
          params[key] = flag;
          if (key === 'safeOff') params.haveSafeOff = true;
          if (key === 'state') params.haveState = true;
        }
      } else {
        checkSkipped(value, path, findings);
      }
    }
    clip.params = params;
    return params;
  }

  function parseAction(node, clip, where, findings) {
    if (!node || node.t !== 'obj') {
      findings.add('V01', 'error', where + ' must be an object.', 'shdoParseAction()');
      return;
    }
    checkParsedKeys(node, where, findings);
    for (var i = 0; i < node.m.length; i += 1) {
      var member = node.m[i];
      var key = member.k;
      var value = member.v;
      var path = where + '.' + key;
      if (key === 'type') {
        var type = readString(value, LIMITS.clipTypeMax - 1, path, findings);
        if (type !== null && !clip.type) clip.type = lowerCopy(type, LIMITS.clipTypeMax - 1);
      } else if (key === 'targetDeviceId') {
        var target = readString(value, LIMITS.idMax - 1, path, findings);
        if (target !== null) clip.targetDeviceId = target;
      } else if (key === 'value') {
        // Consume exactly one action.value: if a file is already set the
        // value is skipped, otherwise it must be a string (params.file).
        if (clip.params.file) {
          checkSkipped(value, path, findings);
        } else {
          var file = readString(value, LIMITS.paramsFileMax - 1, path, findings);
          if (file !== null) clip.params.file = file;
        }
      } else if (key === 'params') {
        parseParams(value, clip, path, findings);
      } else {
        checkSkipped(value, path, findings);
      }
    }
  }

  function parseDevice(node, index, findings) {
    var device = {
      id: '', type: '', route: '', nodeId: '',
      pixelStart: 0, pixelCount: 0, index: index
    };
    if (!node || node.t !== 'obj') {
      findings.add('V01', 'error', 'devices[' + index + '] must be an object.', 'shdoParseDevice()');
      return device;
    }
    var where = 'devices[' + index + ']';
    checkParsedKeys(node, where, findings);
    for (var i = 0; i < node.m.length; i += 1) {
      var member = node.m[i];
      var key = member.k;
      var value = member.v;
      var path = where + '.' + key;
      if (key === 'id') {
        var id = readString(value, LIMITS.idMax - 1, path, findings);
        if (id !== null) device.id = id;
      } else if (key === 'type') {
        var type = readString(value, LIMITS.deviceTypeMax - 1, path, findings);
        if (type !== null) device.type = type;
      } else if (key === 'binding') {
        if (!value || value.t !== 'obj') {
          findings.add('V01', 'error', path + ' must be an object.', 'shdoParseDevice()');
          continue;
        }
        checkParsedKeys(value, path, findings);
        for (var j = 0; j < value.m.length; j += 1) {
          var b = value.m[j];
          var bpath = path + '.' + b.k;
          if (b.k === 'route') {
            var route = readString(b.v, 31, bpath, findings);
            if (route !== null) device.route = route;
          } else if (b.k === 'nodeId') {
            var nodeId = readString(b.v, LIMITS.deviceNodeIdMax - 1, bpath, findings);
            if (nodeId !== null) device.nodeId = nodeId;
          } else if (b.k === 'pixelStart') {
            var start = readU32(b.v, bpath, findings);
            if (start !== null) device.pixelStart = start;
          } else if (b.k === 'pixelCount') {
            var count = readU32(b.v, bpath, findings);
            if (count !== null) device.pixelCount = count;
          } else {
            checkSkipped(b.v, bpath, findings);
          }
        }
      } else {
        checkSkipped(value, path, findings);
      }
    }
    return device;
  }

  function parseClip(node, index, findings) {
    var clip = {
      id: '', name: '', type: '', targetDeviceId: '', command: '',
      startMs: 0, durationMs: 0, enabled: true, sceneId: '',
      params: clipDefaults(), index: index
    };
    if (!node || node.t !== 'obj') {
      findings.add('V01', 'error', 'clips[' + index + '] must be an object.', 'shdoParseClip()');
      return clip;
    }
    var where = 'clips[' + index + ']';
    checkParsedKeys(node, where, findings);
    for (var i = 0; i < node.m.length; i += 1) {
      var member = node.m[i];
      var key = member.k;
      var value = member.v;
      var path = where + '.' + key;
      if (key === 'id') {
        var id = readString(value, LIMITS.idMax - 1, path, findings);
        if (id !== null) clip.id = id;
      } else if (key === 'name') {
        var name = readString(value, LIMITS.nameMax - 1, path, findings);
        if (name !== null) clip.name = name;
      } else if (key === 'type') {
        var type = readString(value, LIMITS.clipTypeMax - 1, path, findings);
        if (type !== null) clip.type = lowerCopy(type, LIMITS.clipTypeMax - 1);
      } else if (key === 'targetDeviceId') {
        var target = readString(value, LIMITS.idMax - 1, path, findings);
        if (target !== null) clip.targetDeviceId = target;
      } else if (key === 'command') {
        var command = readString(value, LIMITS.cmdMax - 1, path, findings);
        if (command !== null) clip.command = command;
      } else if (key === 'startMs') {
        var startMs = readU32(value, path, findings);
        if (startMs !== null) clip.startMs = startMs;
      } else if (key === 'durationMs') {
        var durationMs = readU32(value, path, findings);
        if (durationMs !== null) clip.durationMs = durationMs;
      } else if (key === 'enabled') {
        var enabled = readBool(value, path, findings, 'V10');
        if (enabled !== null) clip.enabled = enabled;
      } else if (key === 'sceneId') {
        // Firmware ignores sceneId entirely (skipValue); read it leniently
        // for the V17/V23 scene-membership checks, without any findings.
        if (value && value.t === 'str') clip.sceneId = value.v;
      } else if (key === 'action') {
        parseAction(value, clip, path, findings);
      } else if (key === 'params') {
        parseParams(value, clip, path, findings);
      } else {
        checkSkipped(value, path, findings);
      }
    }
    return clip;
  }

  function buildModel(tree, findings) {
    var model = {
      schema: '', packageVersion: null, seenPackageVersion: false, packageFormat: null,
      project: { id: '', name: '', description: '', author: '', revision: 0, duration: null,
        // Set when the id/name string was present but unreadable (V10 already
        // reported it); the V03 "missing" error must not fire as well.
        idBad: false, nameBad: false },
      architecture: { runtimeAuthority: '', transport: '' },
      safety: {
        seen: false, duplicate: false, policy: '', autoResume: true,
        requiresManualClear: false, productionCannotDisable: true,
        stopTimeline: false, pixelOverride: '', seenProductionCannotDisable: false,
        runtimeAuthority: null
      },
      devices: [], deviceCount: 0, clips: [], clipCount: 0,
      scenes: null, tracks: null, markers: null, assets: null,
      compatibility: null, metadata: null, emptyDoc: false
    };
    if (!tree || tree.t !== 'obj') {
      findings.add('V01', 'error', 'The .shdo file must contain a single JSON object.',
        'shdoCompile(): ShdoJson::take(\'{\')');
      return model;
    }
    if (tree.m.length === 0) model.emptyDoc = true;
    checkParsedKeys(tree, 'document', findings);
    for (var i = 0; i < tree.m.length; i += 1) {
      var member = tree.m[i];
      var key = member.k;
      var value = member.v;
      if (key === 'schema') {
        var schema = readString(value, 39, 'schema', findings);
        if (schema !== null) model.schema = schema;
      } else if (key === 'package') {
        if (!value || value.t !== 'obj') {
          findings.add('V01', 'error', 'package must be an object.', 'shdoCompile()');
          continue;
        }
        checkParsedKeys(value, 'package', findings);
        for (var p = 0; p < value.m.length; p += 1) {
          if (value.m[p].k === 'version') {
            var version = readU32(value.m[p].v, 'package.version', findings);
            if (version !== null) { model.packageVersion = version; model.seenPackageVersion = true; }
          } else if (value.m[p].k === 'format') {
            if (value.m[p].v && value.m[p].v.t === 'str') {
              var format = strictStringValue(value.m[p].v);
              if (format !== null) model.packageFormat = format;
            }
          } else {
            checkSkipped(value.m[p].v, 'package.' + value.m[p].k, findings);
          }
        }
      } else if (key === 'project') {
        if (!value || value.t !== 'obj') {
          findings.add('V03', 'error', 'project must be an object.', 'shdoCompile(): MISSING_FIELD');
          continue;
        }
        checkParsedKeys(value, 'project', findings);
        for (var q = 0; q < value.m.length; q += 1) {
          var pk = value.m[q].k;
          var pv = value.m[q].v;
          var ppath = 'project.' + pk;
          if (pk === 'id') {
            var rawId = readString(pv, LIMITS.idMax - 1, ppath, findings);
            if (rawId !== null) model.project.id = lowerCopy(rawId, LIMITS.idMax - 1);
            else model.project.idBad = true;
          } else if (pk === 'name') {
            var name = readString(pv, LIMITS.nameMax - 1, ppath, findings);
            if (name !== null) model.project.name = name;
            else model.project.nameBad = true;
          } else if (pk === 'description') {
            var description = readString(pv, LIMITS.textMax - 1, ppath, findings);
            if (description !== null) model.project.description = description;
          } else if (pk === 'author') {
            var author = readString(pv, LIMITS.authorMax - 1, ppath, findings);
            if (author !== null) model.project.author = author;
          } else if (pk === 'revision' || pk === 'version') {
            if (pv && pv.t === 'str') {
              var ver = strictStringValue(pv);
              if (ver === null) {
                findings.add('V10', 'error', ppath + ' contains an escape the P4 JSON reader cannot read.',
                  'ShdoJson::string()');
              } else if (utf8Bytes(ver) > LIMITS.projectVersionMax - 1) {
                findings.add('V10', 'error', ppath + ' is ' + utf8Bytes(ver) + ' bytes; the P4 accepts up to ' +
                  (LIMITS.projectVersionMax - 1) + '.', 'ShdoJson::string() buffer');
              } else {
                var parsed = parseInt(ver, 10);
                if (!isNaN(parsed) && parsed > 0) model.project.revision = parsed;
              }
            } else {
              var revision = readU32(pv, ppath, findings);
              if (revision !== null && revision) model.project.revision = revision;
            }
          } else if (pk === 'duration') {
            if (pv && pv.t === 'num') model.project.duration = pv.v;
          } else {
            checkSkipped(pv, ppath, findings);
          }
        }
      } else if (key === 'architecture') {
        if (!value || value.t !== 'obj') {
          findings.add('V05', 'error', 'architecture must be an object.', 'shdoCompile(): UNSUPPORTED_ARCHITECTURE');
          continue;
        }
        checkParsedKeys(value, 'architecture', findings);
        for (var a = 0; a < value.m.length; a += 1) {
          if (value.m[a].k === 'runtimeAuthority') {
            var authority = readString(value.m[a].v, 39, 'architecture.runtimeAuthority', findings);
            if (authority !== null) model.architecture.runtimeAuthority = authority;
          } else if (value.m[a].k === 'transport') {
            var transport = readString(value.m[a].v, 39, 'architecture.transport', findings);
            if (transport !== null) model.architecture.transport = transport;
          } else {
            checkSkipped(value.m[a].v, 'architecture.' + value.m[a].k, findings);
          }
        }
      } else if (key === 'safety') {
        if (model.safety.seen) {
          model.safety.duplicate = true;
          findings.add('V04', 'error', 'The safety block appears twice; the P4 refuses duplicate safety objects.',
            'shdoCompile(): SAFETY_WEAKENED "duplicate safety object"');
          continue;
        }
        model.safety.seen = true;
        if (!value || value.t !== 'obj') {
          findings.add('V04', 'error', 'safety must be an object.', 'shdoCompile(): SAFETY_WEAKENED');
          continue;
        }
        checkParsedKeys(value, 'safety', findings);
        for (var s = 0; s < value.m.length; s += 1) {
          var sk = value.m[s].k;
          var sv = value.m[s].v;
          var spath = 'safety.' + sk;
          if (sk === 'policy') {
            var policy = readString(sv, 39, spath, findings);
            if (policy !== null) model.safety.policy = policy;
          } else if (sk === 'runtimeAuthority') {
            var safetyAuthority = readString(sv, 39, spath, findings);
            if (safetyAuthority !== null) model.safety.runtimeAuthority = safetyAuthority;
          } else if (sk === 'productionCannotDisable') {
            var declared = readBool(sv, spath, findings, 'V04');
            if (declared !== null) {
              model.safety.seenProductionCannotDisable = true;
              if (!declared) model.safety.productionCannotDisable = false;
            }
          } else if (sk === 'emergency') {
            if (!sv || sv.t !== 'obj') {
              findings.add('V04', 'error', 'safety.emergency must be an object.', 'shdoCompile(): SAFETY_WEAKENED');
              continue;
            }
            checkParsedKeys(sv, spath, findings);
            for (var e = 0; e < sv.m.length; e += 1) {
              var ek = sv.m[e].k;
              var ev = sv.m[e].v;
              var epath = spath + '.' + ek;
              if (ek === 'autoResume') {
                var autoResume = readBool(ev, epath, findings, 'V04');
                if (autoResume !== null) model.safety.autoResume = autoResume;
              } else if (ek === 'requiresManualClear') {
                var manual = readBool(ev, epath, findings, 'V04');
                if (manual !== null) model.safety.requiresManualClear = manual;
              } else if (ek === 'stopTimeline') {
                var stop = readBool(ev, epath, findings, 'V04');
                if (stop !== null) model.safety.stopTimeline = stop;
              } else if (ek === 'pixelOverride') {
                var override = readString(ev, 23, epath, findings);
                if (override !== null) model.safety.pixelOverride = override;
              } else if (ek === 'productionCannotDisable') {
                var declaredIn = readBool(ev, epath, findings, 'V04');
                if (declaredIn !== null) {
                  model.safety.seenProductionCannotDisable = true;
                  if (!declaredIn) model.safety.productionCannotDisable = false;
                }
              } else {
                checkSkipped(ev, epath, findings);
              }
            }
          } else {
            checkSkipped(sv, spath, findings);
          }
        }
      } else if (key === 'devices') {
        if (!value || value.t !== 'arr') {
          findings.add('V01', 'error', 'devices must be an array.', 'shdoCompile(): INVALID_JSON');
          continue;
        }
        model.deviceCount = value.items.length;
        for (var d = 0; d < value.items.length; d += 1) {
          if (model.devices.length >= LIMITS.maxDevices) break;
          model.devices.push(parseDevice(value.items[d], d, findings));
        }
        if (value.items.length > LIMITS.maxDevices) {
          findings.add('V08', 'error', value.items.length + ' devices; the P4 accepts up to ' +
            LIMITS.maxDevices + ' (further devices are ignored here).', 'shdoCompile(): TOO_MANY_CUES "too many devices"');
        }
      } else if (key === 'clips') {
        if (!value || value.t !== 'arr') {
          findings.add('V01', 'error', 'clips must be an array.', 'shdoCompile(): INVALID_JSON');
          continue;
        }
        model.clipCount = value.items.length;
        for (var c = 0; c < value.items.length; c += 1) {
          if (model.clips.length >= LIMITS.maxClips) break;
          model.clips.push(parseClip(value.items[c], c, findings));
        }
        if (value.items.length > LIMITS.maxClips) {
          findings.add('V08', 'error', value.items.length + ' clips; the P4 accepts up to ' +
            LIMITS.maxClips + ' (further clips are ignored here).', 'shdoCompile(): TOO_MANY_CUES "too many clips"');
        }
      } else if (key === 'scenes') {
        model.scenes = value;
        checkSkipped(value, 'scenes', findings);
      } else if (key === 'tracks') {
        model.tracks = value;
        checkSkipped(value, 'tracks', findings);
      } else if (key === 'markers') {
        model.markers = value;
        checkSkipped(value, 'markers', findings);
      } else if (key === 'assets') {
        model.assets = value;
        checkSkipped(value, 'assets', findings);
      } else if (key === 'compatibility') {
        model.compatibility = value;
        checkSkipped(value, 'compatibility', findings);
      } else if (key === 'metadata') {
        model.metadata = value;
        checkSkipped(value, 'metadata', findings);
      } else {
        checkSkipped(value, key, findings);
      }
    }
    return model;
  }

  /* ------------------------------------------------------------------ */
  /* Document-level rules V02–V05                                        */
  /* ------------------------------------------------------------------ */

  function checkDocument(model, findings) {
    if (model.emptyDoc) {
      findings.add('V02', 'error', 'The document is empty; schema "showduino-production-v2" is required.',
        'shdoCompile(): MISSING_FIELD "empty SHDO document"');
    } else if (model.schema !== LIMITS.schema) {
      findings.add('V02', 'error', 'schema is ' + JSON.stringify(model.schema || '(missing)') +
        '; the P4 requires "showduino-production-v2".', 'shdoCompile(): UNSUPPORTED_SCHEMA');
    }
    if (model.seenPackageVersion && model.packageVersion !== LIMITS.packageVersion) {
      findings.add('V02', 'error', 'package.version is ' + model.packageVersion +
        '; the P4 requires version 2.', 'showduino_shdo_package_supported()');
    }
    if (model.packageFormat !== null && model.packageFormat !== LIMITS.packageFormat) {
      findings.add('V02', 'warning', 'package.format is ' + JSON.stringify(model.packageFormat) +
        '; Studio requires "showduino-production", but the P4 never reads this field, so the file still compiles.',
        'Studio validateShdo(); not read by shdoCompile()');
    }
    if ((!model.project.id && !model.project.idBad) || (!model.project.name && !model.project.nameBad)) {
      findings.add('V03', 'error', 'project.id and project.name are both required.',
        'shdoCompile(): MISSING_FIELD');
    } else if (model.project.id && !productionIdOk(model.project.id)) {
      findings.add('V03', 'error', 'project.id ' + JSON.stringify(model.project.id) +
        ' is not a valid production ID: first character a lowercase letter or digit, then [a-z0-9_-], under 48 characters.',
        'shdoIdOk()');
    }
    var safety = model.safety;
    if (!safety.seen || !safety.seenProductionCannotDisable) {
      findings.add('V04', 'error', 'An explicit safety policy is required: a safety block with ' +
        'productionCannotDisable present. Without it the P4 refuses the production.',
        'shdoCompile(): SAFETY_WEAKENED "explicit safety policy is required"');
    } else {
      if (safety.autoResume) {
        findings.add('V04', 'error', 'safety.emergency.autoResume must be false.',
          'shdoCompile(): SAFETY_WEAKENED');
      }
      if (!safety.requiresManualClear) {
        findings.add('V04', 'error', 'safety.emergency.requiresManualClear must be true.',
          'shdoCompile(): SAFETY_WEAKENED');
      }
      if (!safety.productionCannotDisable) {
        findings.add('V04', 'error', 'safety.productionCannotDisable must be true.',
          'shdoCompile(): SAFETY_WEAKENED');
      }
      if (!safety.stopTimeline) {
        findings.add('V04', 'error', 'safety.emergency.stopTimeline must be true.',
          'shdoCompile(): SAFETY_WEAKENED');
      }
      if (safety.pixelOverride !== 'all-white') {
        findings.add('V04', 'error', 'safety.emergency.pixelOverride must be "all-white".',
          'shdoCompile(): SAFETY_WEAKENED');
      }
      if (safety.policy !== 'firmware-authoritative') {
        findings.add('V04', 'error', 'safety.policy must be "firmware-authoritative".',
          'shdoCompile(): SAFETY_WEAKENED');
      }
    }
    if (safety.runtimeAuthority !== null && safety.runtimeAuthority !== LIMITS.runtimeAuthority) {
      findings.add('V05', 'warning', 'safety.runtimeAuthority is ' + JSON.stringify(safety.runtimeAuthority) +
        '; Studio requires the P4 Show Engine, but the P4 never reads this field.',
        'Studio validateShdo(); not read by shdoCompile()');
    }
    if (model.architecture.runtimeAuthority &&
        model.architecture.runtimeAuthority !== LIMITS.runtimeAuthority) {
      findings.add('V05', 'error', 'architecture.runtimeAuthority must be "esp32-p4-show-engine".',
        'shdoCompile(): UNSUPPORTED_ARCHITECTURE');
    }
    if (model.architecture.transport) {
      var transport = model.architecture.transport;
      if (/sue|c3-comms|onboard-c6|esp32-c3/.test(transport)) {
        findings.add('V05', 'error', 'architecture.transport ' + JSON.stringify(transport) +
          ' names an obsolete C3/SUE/C6 communications architecture.',
          'shdoCompile(): UNSUPPORTED_ARCHITECTURE');
      } else if (transport !== LIMITS.transport) {
        findings.add('V05', 'error', 'architecture.transport must be "esp32-s3-comms-controller".',
          'shdoCompile(): UNSUPPORTED_ARCHITECTURE');
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Cue simulation — mirrors shdoCompile()'s dispatch loop, including  */
  /* the pixel slot allocator (shdoAllocatePixelSlot) and the audio      */
  /* end-STOP suppression (AUD-H06/H09). Emits the exact commands the   */
  /* firmware would, so V08 (cue count) and V09 (command length) are    */
  /* exact, not estimated.                                               */
  /* ------------------------------------------------------------------ */

  function findDevice(model, targetDeviceId) {
    if (!targetDeviceId) return null;
    for (var i = 0; i < model.devices.length; i += 1) {
      if (model.devices[i].id === targetDeviceId) return model.devices[i];
    }
    return null;
  }

  function deviceIndex(model, targetDeviceId) {
    for (var i = 0; i < model.devices.length; i += 1) {
      if (model.devices[i].id === targetDeviceId) return i;
    }
    return -1;
  }

  function newPixelOutputState() {
    var state = { busyUntil: [], forever: [], timed: [], next: 0 };
    for (var i = 0; i < LIMITS.maxPixelSlots; i += 1) {
      state.busyUntil.push(0);
      state.forever.push(false);
      state.timed.push(false);
    }
    return state;
  }

  // Returns the slot (0..15) or 16 when none is free. Mirrors shdoAllocatePixelSlot.
  function allocatePixelSlot(state, clip, findings) {
    var wanted;
    if (clip.params.haveSegment) {
      if (clip.params.segment >= LIMITS.maxPixelSlots) {
        findings.add('V13', 'warning',
          'Clip ' + clipLabel(clip) + ' names pixel segment ' + clip.params.segment +
          '; the firmware uses segment 15 (segments are 0–15).',
          'shdoAllocatePixelSlot(): segment clamped to 15', clip.id);
        wanted = LIMITS.maxPixelSlots - 1;
      } else {
        wanted = clip.params.segment;
      }
    } else {
      wanted = state.next;
      if (state.next < 255) state.next = wanted + 1;
    }
    function busy(slot) {
      return state.forever[slot] || state.busyUntil[slot] > clip.startMs;
    }
    var slot = wanted;
    var resetDuration = false;
    if (slot < LIMITS.maxPixelSlots && busy(slot)) {
      slot = 0;
      while (slot < LIMITS.maxPixelSlots && busy(slot)) slot += 1;
    }
    if (slot >= LIMITS.maxPixelSlots) return { slot: LIMITS.maxPixelSlots, resetDuration: false };
    if (clip.durationMs === 0) {
      state.forever[slot] = true;
      resetDuration = state.timed[slot];
      state.timed[slot] = false;
    } else {
      var end = clip.startMs + clip.durationMs;
      state.busyUntil[slot] = end >= clip.startMs ? end : 0xffffffff;
      state.timed[slot] = true;
    }
    return { slot: slot, resetDuration: resetDuration };
  }

  function clipLabel(clip) {
    if (clip.name) return '"' + clip.name + '"';
    if (clip.id) return 'clip ' + clip.id;
    return 'clip ' + (clip.index + 1);
  }

  function simulate(model, findings) {
    var cues = [];
    var windows = [];
    var pixelOutputs = [];
    for (var d = 0; d < LIMITS.maxDevices; d += 1) pixelOutputs.push(newPixelOutputState());

    function addCue(timeMs, type, command, clip) {
      if (utf8Bytes(command) >= LIMITS.cmdMax) {
        findings.add('V09', 'error', 'Clip ' + clipLabel(clip) + ' would emit a ' +
          utf8Bytes(command) + '-byte command, over the 63-byte P4 cap: ' + JSON.stringify(command) + '.',
          'shdoAddCue(): SHDO_COMMAND_TOO_LONG', clip.id);
        return false;
      }
      cues.push({ timeMs: timeMs, type: type, command: command, clipId: clip.id || '', clipIndex: clip.index });
      return true;
    }

    function audioEndStopSuppressed(clip, sorted, position) {
      // Firmware: no end STOP when a later audio clip on the same route
      // starts before this clip ends (AUD-H06/H09, commit 7c2f854).
      if (!clip.durationMs) return false;
      var end = clip.startMs + clip.durationMs;
      var device = findDevice(model, clip.targetDeviceId);
      if (!device) return false;
      for (var j = position + 1; j < sorted.length && sorted[j].startMs < end; j += 1) {
        var later = sorted[j];
        if (!later.enabled || later.command || later.type !== 'audio') continue;
        var other = findDevice(model, later.targetDeviceId);
        if (other && other.route === device.route) return true;
      }
      return false;
    }

    var sorted = model.clips.slice().sort(function (a, b) {
      return a.startMs - b.startMs; // stable sort: authored order breaks ties, as in firmware
    });

    sorted.forEach(function (clip, position) {
      if (!clip.enabled) return;
      var device = findDevice(model, clip.targetDeviceId);
      var label = clipLabel(clip);

      if (clip.command) {
        var raw = clip.command;
        var rawType = null;
        if (raw.slice(0, 6) === 'PIXEL:') rawType = 'PIXEL';
        else if (raw.slice(0, 11) === 'AUDIO:NODE:') rawType = 'AUDIO';
        else if (raw.slice(0, 9) === 'AMBIENCE:' && ambienceTimelineCommandAllowed(raw)) rawType = 'AMBIENCE';
        else if (raw.slice(0, 5) === 'LAMP:') rawType = 'LAMP';
        else if (raw.slice(0, 12) === 'MOSFET:NODE:') rawType = 'MOSFET';
        else if (raw.slice(0, 9) === 'INTERNAL:') rawType = 'TEST';
        if (!rawType) {
          clip.rawAllowed = false;
          findings.add('V06', 'error', 'Clip ' + label + ' has raw command ' + JSON.stringify(raw) +
            ', which is not one of the commands the P4 accepts from a .shdo file ' +
            '(PIXEL:, AUDIO:NODE:, AMBIENCE: play/loop/stop/volume, LAMP:, MOSFET:NODE:, INTERNAL:). ' +
            'Note: a raw ESTOP: command is refused even though compiled pixel clips may produce ESTOP:NODE:PIXEL: cues.',
            'shdoCompile(): SHDO_UNSUPPORTED_ACTION "unsupported raw clip command"', clip.id);
          return;
        }
        clip.rawAllowed = true;
        addCue(clip.startMs, rawType, raw, clip);
        windows.push({ clip: clip, kind: 'raw', startMs: clip.startMs, endMs: clip.startMs });
        return;
      }

      var type = clip.type;
      if (type === 'dmx') {
        findings.add('V06', 'error', 'Clip ' + label + ' is a DMX clip; DMX remains outside Showduino V1 scope.',
          'shdoCompile(): SHDO_DMX_OUT_OF_SCOPE', clip.id);
        return;
      }
      if (type === 'relay' || type === 'trigger') {
        findings.add('V06', 'error', 'Clip ' + label + ' is a ' + type + ' clip, which is not implemented in Showduino V1.',
          'shdoCompile(): SHDO_UNSUPPORTED_ACTION', clip.id);
        return;
      }

      if (type === 'pixel') {
        var di = deviceIndex(model, clip.targetDeviceId);
        var outputState = pixelOutputs[di >= 0 ? di : 0];
        var alloc = allocatePixelSlot(outputState, clip, findings);
        if (!device) {
          findings.add('V07', 'error', 'Pixel clip ' + label + ' names device ' +
            JSON.stringify(clip.targetDeviceId || '(none)') + ', which is not declared.',
            'shdoCompilePixel(): SHDO_MISSING_DEVICE', clip.id);
          return;
        }
        var route = device.route;
        var prefix = '';
        var cueType = 'PIXEL';
        if (route === 'p4-show-pixels') prefix = 'PIXEL:';
        else if (route === 'pixel-node') {
          var nid = device.nodeId || device.id;
          if (!nid || utf8Bytes(nid) > LIMITS.pixelIdMax) {
            findings.add('V11', 'error', 'Pixel clip ' + label + ' targets a pixel node whose ID ' +
              JSON.stringify(nid || '') + ' is empty or longer than ' + LIMITS.pixelIdMax + ' characters.',
              'shdoCompilePixel(): SHDO_UNSUPPORTED_DEVICE', clip.id);
            return;
          }
          prefix = 'PIXEL:NODE:' + nid + ':';
        } else if (route === 'audio-node-pixels') { prefix = 'AUDIO:NODE:PIXEL:'; cueType = 'AUDIO'; }
        else if (route === 'estop-node-pixels') { prefix = 'ESTOP:NODE:PIXEL:'; cueType = 'ESTOP'; }
        else {
          findings.add('V07', 'error', 'Pixel clip ' + label + ' targets device "' + device.id +
            '" with route ' + JSON.stringify(route || '(none)') + '; a pixel clip needs ' +
            'p4-show-pixels, pixel-node, audio-node-pixels or estop-node-pixels.',
            'shdoCompilePixel(): SHDO_UNSUPPORTED_DEVICE', clip.id);
          return;
        }
        if (alloc.slot >= LIMITS.maxPixelSlots) {
          findings.add('V13', 'error', 'Pixel clip ' + label + ' at ' + clip.startMs + 'ms needs a segment slot on device "' +
            device.id + '", but all ' + LIMITS.maxPixelSlots + ' are in use at that time.',
            'shdoAllocatePixelSlot(): SHDO_TOO_MANY_CUES', clip.id);
          return;
        }
        var params = clip.params;
        var localStart = params.startPixel;
        var pixCount = 1;
        if (params.haveCount) pixCount = params.count;
        else if (params.haveLength) pixCount = params.length;
        if (pixCount < 1) {
          findings.add('V19', 'warning', 'Pixel clip ' + label + ' asks for ' + pixCount +
            ' pixels; the firmware uses 1.', 'shdoCompilePixel(): pixCount < 1 → 1', clip.id);
          pixCount = 1;
        }
        if (device.pixelCount > 0 && localStart + pixCount > device.pixelCount) {
          findings.add('V11', 'error', 'Pixel clip ' + label + ' covers pixels ' + localStart + '..' +
            (localStart + pixCount - 1) + ', but device "' + device.id + '" declares only ' +
            device.pixelCount + ' pixels.', 'shdoCompilePixel(): SHDO_UNSUPPORTED_ACTION', clip.id);
          return;
        }
        var fx = effectToken(params.effect);
        var fxKnown = PIXEL_FX.indexOf(fx) !== -1 || Object.prototype.hasOwnProperty.call(PIXEL_FX_ALIASES, fx);
        if (!fxKnown) {
          findings.add('V20', 'error', 'Pixel clip ' + label + ' uses effect ' + JSON.stringify(params.effect || '') +
            ' (token ' + fx + '), which is not in the P4 pixel-effect vocabulary.',
            'shdoCompilePixel(): SHDO_UNSUPPORTED_ACTION (showduinoPixelFxFromName)', clip.id);
          return;
        }
        // V19 silent clamps, with the firmware's fallback values (not caps).
        if (params.haveR && params.r > 255) {
          findings.add('V19', 'warning', 'Pixel clip ' + label + ': red ' + params.r + ' is out of range; the firmware uses 0.',
            'shdoClampU32(r, 0, 255, 0)', clip.id);
        }
        if (params.haveG && params.g > 255) {
          findings.add('V19', 'warning', 'Pixel clip ' + label + ': green ' + params.g + ' is out of range; the firmware uses 255.',
            'shdoClampU32(g, 0, 255, 255)', clip.id);
        }
        if (params.haveB && params.b > 255) {
          findings.add('V19', 'warning', 'Pixel clip ' + label + ': blue ' + params.b + ' is out of range; the firmware uses 200.',
            'shdoClampU32(b, 0, 255, 200)', clip.id);
        }
        if (params.brightness > 255) {
          findings.add('V19', 'warning', 'Pixel clip ' + label + ': brightness ' + params.brightness + ' is out of range; the firmware uses 255.',
            'shdoClampU32(brightness, 0, 255, 255)', clip.id);
        }
        if (params.speed < 1 || params.speed > 100) {
          findings.add('V19', 'warning', 'Pixel clip ' + label + ': speed ' + params.speed + ' is out of range; the firmware uses 50 (not 1).',
            'shdoClampU32(speed, 1, 100, 50)', clip.id);
        }
        if (params.intensity > 100) {
          findings.add('V19', 'warning', 'Pixel clip ' + label + ': intensity ' + params.intensity + ' is out of range; the firmware uses 100.',
            'shdoClampU32(intensity, 0, 100, 100)', clip.id);
        }
        if (params.randomness > 100) {
          findings.add('V19', 'warning', 'Pixel clip ' + label + ': randomness ' + params.randomness + ' is out of range; the firmware uses 0.',
            'shdoClampU32(randomness, 0, 100, 0)', clip.id);
        }
        var r = params.haveR ? clampU32(params.r, 0, 255, 0) : 0;
        var g = params.haveG ? clampU32(params.g, 0, 255, 255) : 255;
        var b = params.haveB ? clampU32(params.b, 0, 255, 200) : 200;
        var r2 = 16, g2 = 24, b2 = 32;
        if (params.secondary) {
          var hex = params.secondary.replace(/^#/, '');
          var nib = function (ch) {
            if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 48;
            if (ch >= 'a' && ch <= 'f') return ch.charCodeAt(0) - 87;
            if (ch >= 'A' && ch <= 'F') return ch.charCodeAt(0) - 55;
            return -1;
          };
          if (hex.length === 3) {
            var a = nib(hex[0]), bb = nib(hex[1]), cc = nib(hex[2]);
            if (a >= 0 && bb >= 0 && cc >= 0) { r2 = a * 17; g2 = bb * 17; b2 = cc * 17; }
          } else if (hex.length === 6) {
            var v = [0, 1, 2, 3, 4, 5].map(function (k) { return nib(hex[k]); });
            if (v.every(function (x) { return x >= 0; })) {
              r2 = (v[0] << 4) | v[1]; g2 = (v[2] << 4) | v[3]; b2 = (v[4] << 4) | v[5];
            }
          }
        }
        var brightness = clampU32(params.brightness, 0, 255, 255);
        var speed = clampU32(params.speed, 1, 100, 50);
        var intensity = clampU32(params.intensity, 0, 100, 100);
        var randomness = clampU32(params.randomness, 0, 100, 0);
        var start = device.pixelStart + localStart;
        var seg = prefix + 'SEGMENT:' + alloc.slot;
        addCue(clip.startMs, cueType, seg + ':RANGE:' + start + ':' + pixCount, clip);
        addCue(clip.startMs, cueType, seg + ':FX:' + fx, clip);
        addCue(clip.startMs, cueType, seg + ':COLOR:' + r + ':' + g + ':' + b, clip);
        addCue(clip.startMs, cueType, seg + ':COLOR2:' + r2 + ':' + g2 + ':' + b2, clip);
        addCue(clip.startMs, cueType, seg + ':BRIGHTNESS:' + brightness, clip);
        addCue(clip.startMs, cueType, seg + ':SPEED:' + speed, clip);
        addCue(clip.startMs, cueType, seg + ':INTENSITY:' + intensity, clip);
        addCue(clip.startMs, cueType, seg + ':RANDOMNESS:' + randomness, clip);
        addCue(clip.startMs, cueType, seg + ':REVERSE:' + (params.reverse ? 1 : 0), clip);
        if (clip.durationMs > 0) {
          addCue(clip.startMs, cueType, seg + ':DURATION:' + clip.durationMs, clip);
        } else if (alloc.resetDuration) {
          addCue(clip.startMs, cueType, seg + ':DURATION:0', clip);
        }
        addCue(clip.startMs, cueType, seg + ':START', clip);
        if (clip.durationMs > 0 && params.blackoutAtEnd) {
          addCue(clip.startMs + clip.durationMs, cueType, seg + ':STOP', clip);
        }
        if (clip.durationMs === 0 && params.blackoutAtEnd) {
          findings.add('V16', 'warning', 'Pixel clip ' + label + ' sets blackoutAtEnd but has no duration, ' +
            'so no STOP is ever emitted; the segment holds for the rest of the show.',
            'shdoCompilePixel(): STOP only when durationMs > 0 && blackoutAtEnd', clip.id);
        }
        windows.push({
          clip: clip, kind: 'pixel', deviceId: device.id, slot: alloc.slot,
          startMs: clip.startMs, endMs: clip.durationMs > 0 ? clip.startMs + clip.durationMs : Infinity
        });
        return;
      }

      if (type === 'audio') {
        var ap = clip.params;
        if (ap.fadeIn !== 0 || ap.fadeOut !== 0 || ap.pan !== 0 || ap.rate !== 1) {
          var rateNote = '';
          if (!ap.sawParams) {
            rateNote = ' This clip has no params object at all, so the firmware leaves rate at 0 ' +
              '(only a parsed params object sets it to 1) — add a params object.';
          }
          findings.add('V10', 'error', 'Audio clip ' + label + ' uses fade/pan/rate, which production playback does not support.' + rateNote,
            'shdoCompileAudio(): SHDO_UNSUPPORTED_ACTION (AUD-H12)', clip.id);
          return;
        }
        if (ap.volume > 100) {
          findings.add('V19', 'error', 'Audio clip ' + label + ' has volume ' + ap.volume +
            '; the firmware refuses volumes above 100 (it no longer clamps them).',
            'shdoCompileAudio(): SHDO_UNSUPPORTED_ACTION (AUD-F24)', clip.id);
          return;
        }
        if (!device) {
          findings.add('V07', 'error', 'Audio clip ' + label + ' names device ' +
            JSON.stringify(clip.targetDeviceId || '(none)') + ', which is not declared.',
            'shdoCompileAudio(): SHDO_MISSING_DEVICE', clip.id);
          return;
        }
        var emitEndStop = !audioEndStopSuppressed(clip, sorted, position);
        var volume = clampU32(ap.volume, 0, 100, 100);
        if (device.route === 'p4-ambience') {
          var file = ap.file;
          var ambCommand = 'AMBIENCE:' + (ap.loop ? 'LOOP' : 'PLAY') + ':' +
            (file[0] === '/' ? '' : '/showduino/audio/ambience/') + file;
          if (utf8Bytes(ambCommand) >= LIMITS.cmdMax) {
            findings.add('V09', 'error', 'Ambience clip ' + label + ' would emit a ' + utf8Bytes(ambCommand) +
              '-byte command, over the 63-byte P4 cap.', 'shdoCompileAudio(): SHDO_COMMAND_TOO_LONG', clip.id);
            return;
          }
          if (!ambienceTimelineCommandAllowed(ambCommand)) {
            findings.add('V09', 'error', 'Ambience clip ' + label + ' names file ' + JSON.stringify(file) +
              '; ambience files must be .wav (lowercase) under /showduino/audio/ambience/, ' +
              'no subdirectories, no "..", characters [A-Za-z0-9_-. ].',
              'showduinoAmbienceTimelineCommandAllowed()', clip.id);
            return;
          }
          addCue(clip.startMs, 'AMBIENCE', 'AMBIENCE:VOLUME:' + volume, clip);
          addCue(clip.startMs, 'AMBIENCE', ambCommand, clip);
          if (emitEndStop && clip.durationMs > 0) {
            var ambStop = 'AMBIENCE:STOP:' + (file[0] === '/' ? '' : '/showduino/audio/ambience/') + file;
            addCue(clip.startMs + clip.durationMs, 'AMBIENCE', ambStop, clip);
          }
          windows.push({
            clip: clip, kind: 'audio', deviceId: device.id, route: device.route,
            startMs: clip.startMs, endMs: clip.durationMs > 0 ? clip.startMs + clip.durationMs : Infinity,
            loop: ap.loop
          });
          return;
        }
        if (device.route !== 'audio-node') {
          findings.add('V07', 'error', 'Audio clip ' + label + ' targets device "' + device.id +
            '" with route ' + JSON.stringify(device.route || '(none)') + '; an audio clip needs audio-node or p4-ambience.',
            'shdoCompileAudio(): SHDO_UNSUPPORTED_DEVICE', clip.id);
          return;
        }
        if (utf8Bytes(ap.file) + 16 >= LIMITS.cmdMax) {
          findings.add('V09', 'error', 'Audio clip ' + label + ' names file ' + JSON.stringify(ap.file) +
            ' (' + utf8Bytes(ap.file) + ' characters); with "AUDIO:NODE:PLAY:" it must fit 63 characters, so the file name fits ' +
            LIMITS.audioFileMax + ' characters.', 'shdoCompileAudio(): SHDO_COMMAND_TOO_LONG', clip.id);
          return;
        }
        var resolved = audioResolveAssetPath(ap.file);
        if (resolved !== 'OK') {
          findings.add('V09', 'error', 'Audio clip ' + label + ' names file ' + JSON.stringify(ap.file) +
            ', which the Audio Node path rule refuses: ' + resolved + '.',
            'showduino_audio_resolve_asset_path()', clip.id);
          return;
        }
        var verb = ap.loop ? 'LOOP' : 'PLAY';
        var atomic = 'AUDIO:NODE:' + verb + ':' + ap.file + ':VOL=' + volume;
        if (utf8Bytes(atomic) < LIMITS.cmdMax) {
          addCue(clip.startMs, 'AUDIO', atomic, clip);
        } else {
          addCue(clip.startMs, 'AUDIO', 'AUDIO:NODE:VOLUME:' + volume, clip);
          addCue(clip.startMs, 'AUDIO', 'AUDIO:NODE:' + verb + ':' + ap.file, clip);
        }
        if (emitEndStop && clip.durationMs > 0) {
          addCue(clip.startMs + clip.durationMs, 'AUDIO', 'AUDIO:NODE:STOP:' + ap.file, clip);
        }
        windows.push({
          clip: clip, kind: 'audio', deviceId: device.id, route: device.route,
          startMs: clip.startMs, endMs: clip.durationMs > 0 ? clip.startMs + clip.durationMs : Infinity,
          loop: ap.loop, emitEndStop: emitEndStop
        });
        return;
      }

      if (type === 'mosfet') {
        var mp = clip.params;
        if (!device) {
          findings.add('V07', 'error', 'MOSFET clip ' + label + ' names device ' +
            JSON.stringify(clip.targetDeviceId || '(none)') + ', which is not declared.',
            'shdoCompileMosfet(): SHDO_MISSING_DEVICE', clip.id);
          return;
        }
        if (device.route !== 'mosfet-node' && device.type !== 'mosfet-node' && device.type !== 'mosfet') {
          findings.add('V07', 'error', 'MOSFET clip ' + label + ' targets device "' + device.id +
            '" with route ' + JSON.stringify(device.route || '(none)') + ' and type ' + JSON.stringify(device.type || '(none)') +
            '; a MOSFET clip needs route mosfet-node (or device type mosfet/mosfet-node).',
            'shdoCompileMosfet(): SHDO_UNSUPPORTED_DEVICE', clip.id);
          return;
        }
        if (mp.haveSafeOff && !mp.safeOff) {
          findings.add('V04', 'error', 'MOSFET clip ' + label + ' sets safeOff to false, which the P4 refuses.',
            'shdoCompileMosfet(): SHDO_SAFETY_WEAKENED', clip.id);
          return;
        }
        var mosfetNid = device.nodeId || device.id;
        if (!mosfetIdOk(mosfetNid)) {
          findings.add('V11', 'error', 'MOSFET clip ' + label + ' targets node ID ' + JSON.stringify(mosfetNid || '') +
            '; MOSFET node IDs must be MOSFET-<1..8>.', 'showduino_mosfet_id_ok()', clip.id);
          return;
        }
        var channel = mosfetChannel(mp.out || 'out1');
        if (!channel) {
          findings.add('V12', 'error', 'MOSFET clip ' + label + ' names output ' + JSON.stringify(mp.out || '') +
            '; MOSFET outputs are out1–out4 (or 1–4).', 'shdoMosfetChannel() / showduino_mosfet_channel_ok()', clip.id);
          return;
        }
        var mode = lowerCopy(mp.mode || 'hold', 11);
        if (mode === 'pwm') {
          findings.add('V12', 'warning', 'MOSFET clip ' + label + ' uses mode "pwm"; the firmware rewrites it to "hold".',
            'shdoCompileMosfet(): pwm → hold', clip.id);
          mode = 'hold';
        } else if (mode !== 'hold' && mode !== 'pulse' && mode !== 'fade') {
          findings.add('V12', 'warning', 'MOSFET clip ' + label + ' uses mode ' + JSON.stringify(mp.mode || '') +
            '; the firmware treats any unknown mode as "hold".', 'shdoCompileMosfet(): unknown mode → hold', clip.id);
          mode = 'hold';
        }
        var duty = mp.haveDuty ? clampU32(mp.duty, 0, 100, 100) : 100;
        if (mp.haveDuty && mp.duty > 100) {
          findings.add('V19', 'warning', 'MOSFET clip ' + label + ': duty ' + mp.duty + ' is out of range; the firmware uses 100.',
            'shdoClampU32(duty, 0, 100, 100)', clip.id);
        }
        var mosfetPrefix = 'MOSFET:NODE:' + mosfetNid + ':OUT:' + channel;
        var endCueAt = null;
        var offAt = null;
        if (mp.haveState && !mp.state) {
          addCue(clip.startMs, 'MOSFET', mosfetPrefix + ':OFF', clip);
          windows.push({ clip: clip, kind: 'mosfet', deviceId: device.id, channel: channel, startMs: clip.startMs, endMs: clip.startMs, off: true });
          return;
        }
        if (mode === 'pulse') {
          var pulseMs = mp.pulseMs || clip.durationMs || 500;
          if (pulseMs < 1 || pulseMs > LIMITS.mosfetDurationMaxMs) {
            findings.add('V19', 'warning', 'MOSFET clip ' + label + ': pulseMs ' + pulseMs +
              ' is out of range; the firmware uses 500.', 'shdoClampU32(pulseMs, 1, 600000, 500)', clip.id);
          }
          pulseMs = clampU32(pulseMs, 1, LIMITS.mosfetDurationMaxMs, 500);
          if (duty === 0) addCue(clip.startMs, 'MOSFET', mosfetPrefix + ':OFF', clip);
          else addCue(clip.startMs, 'MOSFET', mosfetPrefix + ':PULSE:' + duty + ':' + pulseMs, clip);
          // The pulse branch does NOT return: it falls through to the shared
          // end-OFF below when durationMs > 0. (Audit §3.4 said "pulse adds
          // no end cue" — the code disagrees at 94080bb and at this base;
          // the differential test caught it: a pulse with durationMs 500
          // emits PULSE at start and OFF at start+500.)
          if (clip.durationMs > 0) {
            addCue(clip.startMs + clip.durationMs, 'MOSFET', mosfetPrefix + ':OFF', clip);
            windows.push({ clip: clip, kind: 'mosfet', deviceId: device.id, channel: channel, startMs: clip.startMs, endMs: clip.startMs + clip.durationMs, endCueAt: clip.startMs + clip.durationMs, offAt: clip.startMs + clip.durationMs, duty: duty, mode: mode, pulse: true });
          } else {
            windows.push({ clip: clip, kind: 'mosfet', deviceId: device.id, channel: channel, startMs: clip.startMs, endMs: clip.startMs + pulseMs, pulse: true });
          }
          return;
        }
        if (mode === 'fade') {
          var fadeIn = mp.fadeInMs;
          var fadeOut = mp.fadeOutMs;
          if (fadeIn > LIMITS.mosfetDurationMaxMs) {
            findings.add('V19', 'warning', 'MOSFET clip ' + label + ': fadeInMs ' + fadeIn + ' is out of range; the firmware uses 0.',
              'shdoClampU32(fadeInMs, 0, 600000, 0)', clip.id);
          }
          if (fadeOut > LIMITS.mosfetDurationMaxMs) {
            findings.add('V19', 'warning', 'MOSFET clip ' + label + ': fadeOutMs ' + fadeOut + ' is out of range; the firmware uses 0.',
              'shdoClampU32(fadeOutMs, 0, 600000, 0)', clip.id);
          }
          fadeIn = clampU32(fadeIn, 0, LIMITS.mosfetDurationMaxMs, 0);
          fadeOut = clampU32(fadeOut, 0, LIMITS.mosfetDurationMaxMs, 0);
          if (fadeOut > clip.durationMs) fadeOut = clip.durationMs;
          if (fadeIn > 0 && duty > 0) addCue(clip.startMs, 'MOSFET', mosfetPrefix + ':FADE:' + duty + ':' + fadeIn, clip);
          else if (duty > 0) addCue(clip.startMs, 'MOSFET', mosfetPrefix + ':LEVEL:' + duty, clip);
          else addCue(clip.startMs, 'MOSFET', mosfetPrefix + ':OFF', clip);
          if (fadeOut > 0) {
            var fadeOutAt = clip.startMs + clip.durationMs - fadeOut;
            addCue(fadeOutAt, 'MOSFET', mosfetPrefix + ':FADE:0:' + fadeOut, clip);
            windows.push({ clip: clip, kind: 'mosfet', deviceId: device.id, channel: channel, startMs: clip.startMs, endMs: clip.startMs + clip.durationMs, endCueAt: fadeOutAt, offAt: clip.startMs + clip.durationMs });
            return;
          }
        } else {
          if (duty === 0) addCue(clip.startMs, 'MOSFET', mosfetPrefix + ':OFF', clip);
          else addCue(clip.startMs, 'MOSFET', mosfetPrefix + ':LEVEL:' + duty, clip);
        }
        if (clip.durationMs > 0) {
          addCue(clip.startMs + clip.durationMs, 'MOSFET', mosfetPrefix + ':OFF', clip);
          endCueAt = clip.startMs + clip.durationMs;
          offAt = clip.startMs + clip.durationMs;
        }
        windows.push({
          clip: clip, kind: 'mosfet', deviceId: device.id, channel: channel,
          startMs: clip.startMs, endMs: clip.durationMs > 0 ? clip.startMs + clip.durationMs : Infinity,
          endCueAt: endCueAt, offAt: offAt, duty: duty, mode: mode, off: duty === 0
        });
        return;
      }

      if (type === 'lamp' || type === 'lighting' || type === 'fx') {
        var lp = clip.params;
        if (!device) {
          findings.add('V07', 'error', 'Lamp clip ' + label + ' names device ' +
            JSON.stringify(clip.targetDeviceId || '(none)') + ', which is not declared.',
            'shdoCompileLamp(): SHDO_MISSING_DEVICE', clip.id);
          return;
        }
        if (device.route !== 'lamp-node') {
          findings.add('V07', 'error', 'Lamp clip ' + label + ' targets device "' + device.id +
            '" with route ' + JSON.stringify(device.route || '(none)') + '; a lamp clip needs lamp-node.',
            'shdoCompileLamp(): SHDO_UNSUPPORTED_DEVICE', clip.id);
          return;
        }
        var lampPrefix = 'LAMP:NODE:';
        if (device.nodeId) {
          if (lampIdOk(device.nodeId)) lampPrefix = 'LAMP:NODE:' + device.nodeId + ':';
          else {
            findings.add('V11', 'warning', 'Lamp clip ' + label + ' names node ID ' + JSON.stringify(device.nodeId) +
              ', which is not a valid lamp ID (LAMP-<1..4 digits>); the firmware silently falls back to the broadcast LAMP:NODE: prefix.',
              'shdoCompileLamp(): invalid nodeId → broadcast fallback', clip.id);
          }
        }
        var lampFx = effectToken(lp.effect);
        var lampKind = null;
        if (Object.prototype.hasOwnProperty.call(LAMP_CUE_TOKENS, lampFx)) lampKind = LAMP_CUE_TOKENS[lampFx];
        if (lampKind === 'IGNITE') {
          addCue(clip.startMs, 'LAMP', lampPrefix + 'IGNITE', clip);
          if (clip.durationMs > 0) addCue(clip.startMs + clip.durationMs, 'LAMP', lampPrefix + 'EXTINGUISH', clip);
          windows.push({ clip: clip, kind: 'lamp', deviceId: device.id, lampKind: 'IGNITE', startMs: clip.startMs, endMs: clip.durationMs > 0 ? clip.startMs + clip.durationMs : Infinity });
          return;
        }
        if (lampKind === 'EXTINGUISH') {
          addCue(clip.startMs, 'LAMP', lampPrefix + 'EXTINGUISH', clip);
          windows.push({ clip: clip, kind: 'lamp', deviceId: device.id, lampKind: 'EXTINGUISH', startMs: clip.startMs, endMs: clip.startMs });
          return;
        }
        var lampFxKnown = LAMP_FX.indexOf(lampFx) !== -1 || Object.prototype.hasOwnProperty.call(LAMP_FX_ALIASES, lampFx);
        if (!lampFxKnown) {
          findings.add('V20', 'error', 'Lamp clip ' + label + ' uses effect ' + JSON.stringify(lp.effect || '') +
            ' (token ' + lampFx + '), which is not in the lamp-effect table.',
            'shdoCompileLamp(): SHDO_UNSUPPORTED_ACTION (showduino_lamp_fx_from_token)', clip.id);
          return;
        }
        var bri = lp.brightness;
        var briOut = bri;
        if (bri > 100) {
          var rescaled = Math.floor((((bri * 100 + 127) % 4294967296) / 255));
          briOut = clampU32(rescaled, 0, 100, 80);
          findings.add('V19', 'warning', 'Lamp clip ' + label + ': brightness ' + bri +
            ' is out of range; the firmware rescales it to ' + briOut + ' (values over 100 are rescaled from the 0–255 range, then fall back to 80 when still over 100).',
            'shdoCompileLamp(): bri > 100 → (bri*100+127)/255, clamp(0, 100, 80)', clip.id);
        }
        addCue(clip.startMs, 'LAMP', lampPrefix + 'FX:' + lampFx + ':BRI=' + briOut, clip);
        if (clip.durationMs > 0) addCue(clip.startMs + clip.durationMs, 'LAMP', lampPrefix + 'EXTINGUISH', clip);
        windows.push({ clip: clip, kind: 'lamp', deviceId: device.id, lampKind: 'FX', startMs: clip.startMs, endMs: clip.durationMs > 0 ? clip.startMs + clip.durationMs : Infinity });
        return;
      }

      if (type === 'test' || type === 'log') {
        var cueType = type === 'log' ? 'LOG' : 'TEST';
        var cmd = 'INTERNAL:' + cueType + ':' + (clip.id || 'clip') + ':' + (clip.params.file || clip.name);
        if (utf8Bytes(cmd) >= LIMITS.cmdMax) {
          findings.add('V09', 'error', 'Clip ' + label + ' would emit a ' + utf8Bytes(cmd) +
            '-byte INTERNAL command, over the 63-byte P4 cap.', 'shdoCompile(): SHDO_COMMAND_TOO_LONG', clip.id);
          return;
        }
        addCue(clip.startMs, cueType, cmd, clip);
        windows.push({ clip: clip, kind: 'test', startMs: clip.startMs, endMs: clip.startMs });
        return;
      }

      if (type) {
        findings.add('V06', 'error', 'Clip ' + label + ' has type ' + JSON.stringify(type) +
          ', which has no P4 compiler.', 'shdoCompile(): SHDO_UNSUPPORTED_ACTION "clip type has no P4 compiler"', clip.id);
        return;
      }
      // Empty type and no command: the firmware silently skips the clip.
    });

    return { cues: cues, windows: windows };
  }

  /* ------------------------------------------------------------------ */
  /* Analysis rules V08, V14–V18, V21–V23                                */
  /* ------------------------------------------------------------------ */

  function checkAnalysis(model, sim, findings) {
    var hasError = findings.list.some(function (f) { return f.level === 'error'; });

    // V08 — compiled cue count and empty timeline.
    if (sim.cues.length > LIMITS.maxCues) {
      findings.add('V08', 'error', 'The production compiles to ' + sim.cues.length +
        ' cues; the P4 holds up to ' + LIMITS.maxCues + '.', 'shdoAddCue(): SHDO_TOO_MANY_CUES');
    }
    if (sim.cues.length === 0 && !hasError) {
      findings.add('V08', 'error', 'The production has no deployable P4 timeline commands ' +
        '(every clip is disabled, empty, or skipped).', 'shdoCompile(): SHDO_EMPTY_TIMELINE');
    }

    // V14 — duplicate IDs (the firmware never checks these; the runtime parser
    // checks compiled cue IDs, which are generated, so duplicates are warnings).
    var seenClipIds = {};
    var seenDeviceIds = {};
    model.devices.forEach(function (device) {
      if (!device.id) return;
      if (seenDeviceIds[device.id]) {
        findings.add('V14', 'warning', 'Device ID ' + JSON.stringify(device.id) +
          ' is declared more than once; the firmware binds a clip to the first match, so the second device is unreachable.',
          'shdoFindDevice() returns the first match; ProductionFormat.cpp DuplicateCueId (compiled cues only)', null, device.id);
      }
      seenDeviceIds[device.id] = true;
    });
    model.clips.forEach(function (clip) {
      if (!clip.id) return;
      if (seenClipIds[clip.id]) {
        findings.add('V14', 'warning', 'Clip ID ' + JSON.stringify(clip.id) +
          ' is used more than once; log/test cues and scene references cannot tell them apart.',
          'shdoCompile() does not de-duplicate clip IDs', clip.id);
      }
      seenClipIds[clip.id] = true;
    });

    // V17 — dead cues.
    model.clips.forEach(function (clip) {
      if (!clip.enabled) {
        findings.add('V17', 'info', 'Clip ' + clipLabel(clip) + ' is disabled and is silently skipped by the firmware.',
          'shdoCompile(): disabled clips are skipped', clip.id);
      } else if (!clip.type && !clip.command) {
        findings.add('V17', 'info', 'Clip ' + clipLabel(clip) + ' has no type and no raw command; the firmware silently skips it.',
          'shdoCompile(): empty type falls through silently', clip.id);
      }
    });
    var enabledClips = model.clips.filter(function (c) { return c.enabled; });
    if (enabledClips.length > 0) {
      if (!model.scenes || model.scenes.t !== 'arr' || model.scenes.items.length === 0) {
        findings.add('V17', 'warning', 'The production has no scenes, so scene membership cannot be checked; ' +
          'round-tripping through Studio will lose the scene organisation.',
          'AUD-M23; firmware ignores scenes entirely', null, null);
      } else {
        var referenced = {};
        model.scenes.items.forEach(function (scene) {
          if (!scene || scene.t !== 'obj') return;
          var cuesNode = lastMember(scene, 'cues');
          if (!cuesNode || cuesNode.t !== 'arr') return;
          cuesNode.items.forEach(function (cue) {
            if (!cue || cue.t !== 'obj') return;
            var clipIds = lastMember(cue, 'clipIds');
            if (!clipIds || clipIds.t !== 'arr') return;
            clipIds.items.forEach(function (idNode) {
              if (idNode && idNode.t === 'str') referenced[idNode.v] = true;
            });
          });
        });
        var sceneIds = {};
        model.scenes.items.forEach(function (scene) {
          if (!scene || scene.t !== 'obj') return;
          var idNode = lastMember(scene, 'id');
          if (idNode && idNode.t === 'str') sceneIds[idNode.v] = true;
        });
        enabledClips.forEach(function (clip) {
          if (clip.id && !referenced[clip.id]) {
            findings.add('V17', 'warning', 'Clip ' + clipLabel(clip) + ' is not referenced by any scene cue.',
              'Studio-only: firmware ignores scenes', clip.id);
          }
          if (clip.sceneId && !sceneIds[clip.sceneId]) {
            findings.add('V17', 'warning', 'Clip ' + clipLabel(clip) + ' names scene ' +
              JSON.stringify(clip.sceneId) + ', which does not exist in this file.',
              'Studio-only: firmware ignores scenes', clip.id);
          }
        });
      }
    }

    // V18 — production duration vs the latest cue end.
    if (model.project.duration !== null && typeof model.project.duration === 'number' &&
        isFinite(model.project.duration)) {
      var maxEnd = 0;
      enabledClips.forEach(function (clip) {
        var end = clip.durationMs > 0 ? clip.startMs + clip.durationMs : clip.startMs;
        if (end > maxEnd) maxEnd = end;
      });
      if (maxEnd > model.project.duration) {
        findings.add('V18', 'warning', 'Cues run to ' + maxEnd + 'ms but project.duration is ' +
          model.project.duration + 'ms. The P4 never reads project.duration, so this is a Studio-level warning only.',
          'Verified by absence: shdoCompile() never reads project.duration');
      } else if (model.project.duration === 300000 && maxEnd > 0 && maxEnd < 150000) {
        findings.add('V18', 'warning', 'project.duration is 300000ms (the Studio default) but the cues end at ' +
          maxEnd + 'ms; set the duration to the real show length or leave it unset.',
          'Studio-level: shdoCompile() never reads project.duration');
      }
    }

    // V15 / V16 / V21 — window analysis over the simulated clips.
    var windows = sim.windows;
    function laterTerminator(kind, deviceId, channel, fromIndex) {
      for (var i = fromIndex + 1; i < windows.length; i += 1) {
        var w = windows[i];
        if (w.deviceId !== deviceId) continue;
        if (kind === 'mosfet') {
          if (w.kind !== 'mosfet' || w.channel !== channel) continue;
          if (w.off || w.pulse || (w.endMs !== Infinity)) return true;
        } else if (kind === 'lamp') {
          if (w.kind !== 'lamp') continue;
          if (w.lampKind === 'EXTINGUISH' || w.endMs !== Infinity) return true;
        }
      }
      return false;
    }

    windows.forEach(function (w, index) {
      var clip = w.clip;
      if (w.kind === 'audio') {
        // V21 — same-millisecond polyphony on one voice.
        for (var j = index + 1; j < windows.length; j += 1) {
          var other = windows[j];
          if (other.kind !== 'audio' || other.route !== w.route) continue;
          if (other.startMs !== w.startMs) break;
          findings.add('V21', 'warning', 'Audio clip ' + clipLabel(other.clip) + ' starts at the same millisecond (' +
            w.startMs + 'ms) as ' + clipLabel(clip) + ' on the same voice (' + w.route +
            '); the later PLAY pre-empts the earlier one.', 'shdoCompile(): final stable sort by timeMs', other.clip.id);
        }
        // V15 — overlap: a later clip on the same voice cuts this one short.
        if (w.endMs !== Infinity || w.loop) {
          for (var k = index + 1; k < windows.length; k += 1) {
            var later = windows[k];
            if (later.kind !== 'audio' || later.route !== w.route) continue;
            if (later.startMs === w.startMs) continue; // V21 owns same-ms pairs
            if (later.startMs >= w.endMs) break;
            if (later.startMs > w.startMs) {
              findings.add('V15', 'warning', 'Audio clip ' + clipLabel(later.clip) + ' starts at ' + later.startMs +
                'ms while ' + clipLabel(clip) + ' is still playing on the same voice (' + w.route + '); ' +
                (w.loop && w.endMs === Infinity
                  ? 'the loop never ends on its own, so the new PLAY pre-empts it.'
                  : 'the earlier clip is cut short there (its end STOP is suppressed for the shared voice).'),
                'shdoCompileAudio(): end-STOP suppression; Audio Node pre-empts timeline playback', later.clip.id);
              break;
            }
          }
        }
        // V16 — a looping clip with no duration never stops.
        if (w.loop && clip.durationMs === 0) {
          findings.add('V16', 'warning', 'Audio clip ' + clipLabel(clip) + ' loops with no duration, so no STOP is ever emitted; ' +
            'it plays until emergency or a manual stop.', 'shdoCompileAudio(): STOP only when durationMs > 0', clip.id);
        }
      } else if (w.kind === 'mosfet') {
        // V15 — this clip's automatic end-OFF lands inside a later clip's window.
        if (w.endCueAt !== null && w.endCueAt !== undefined) {
          for (var m = index + 1; m < windows.length; m += 1) {
            var mLater = windows[m];
            if (mLater.kind !== 'mosfet' || mLater.deviceId !== w.deviceId || mLater.channel !== w.channel) continue;
            if (mLater.off) continue; // an explicit OFF clip is an intentional terminator
            if (mLater.startMs >= w.endCueAt) break;
            if (mLater.endMs === Infinity || mLater.endMs > w.endCueAt) {
              findings.add('V15', 'warning', 'MOSFET clip ' + clipLabel(mLater.clip) + ' starts at ' + mLater.startMs +
                'ms on the same channel, but ' + clipLabel(clip) + ' emits its end-OFF at ' + w.endCueAt +
                'ms, switching this clip\'s output off early.', 'shdoCompileMosfet(): OFF emitted at start+duration unconditionally', mLater.clip.id);
              break;
            }
          }
        }
        // V16 — held on with no later OFF.
        if (!w.off && !w.pulse && w.duty > 0 && w.endMs === Infinity) {
          if (!laterTerminator('mosfet', w.deviceId, w.channel, index)) {
            findings.add('V16', 'warning', 'MOSFET clip ' + clipLabel(clip) + ' holds channel ' + w.channel +
              ' on with no duration and no later clip ever switches it off; it stays on until emergency or STOP.',
              'shdoCompileMosfet(): no end cue when durationMs == 0', clip.id);
          }
        }
      } else if (w.kind === 'lamp') {
        // V15 — a second IGNITE while the lamp is already lit.
        if (w.lampKind === 'IGNITE') {
          for (var n = index + 1; n < windows.length; n += 1) {
            var lLater = windows[n];
            if (lLater.kind !== 'lamp' || lLater.deviceId !== w.deviceId) continue;
            if (lLater.lampKind !== 'IGNITE') continue;
            if (lLater.startMs >= w.endMs) break;
            findings.add('V15', 'warning', 'Lamp clip ' + clipLabel(lLater.clip) + ' ignites at ' + lLater.startMs +
              'ms while ' + clipLabel(clip) + ' is still lit (until ' +
              (w.endMs === Infinity ? 'it is extinguished' : w.endMs + 'ms') + '); ' +
              'a second IGNITE on a burning lamp is at best redundant.',
              'shdoCompileLamp(): IGNITE while burning', lLater.clip.id);
            break;
          }
        }
        // V16 — lit with no later EXTINGUISH.
        if ((w.lampKind === 'IGNITE' || w.lampKind === 'FX') && w.endMs === Infinity) {
          if (!laterTerminator('lamp', w.deviceId, null, index)) {
            findings.add('V16', 'warning', 'Lamp clip ' + clipLabel(clip) + ' leaves the lamp lit with no duration ' +
              'and no later clip extinguishes it; it burns until emergency or STOP.',
              'shdoCompileLamp(): EXTINGUISH only when durationMs > 0 or a later clip sends one', clip.id);
          }
        }
      } else if (w.kind === 'pixel') {
        // V16 — a held segment with nothing ever taking it over.
        if (clip.durationMs === 0) {
          var superseded = false;
          for (var p = index + 1; p < windows.length; p += 1) {
            var pLater = windows[p];
            if (pLater.kind === 'pixel' && pLater.deviceId === w.deviceId && pLater.slot === w.slot) {
              superseded = true;
              break;
            }
          }
          if (!superseded) {
            findings.add('V16', 'warning', 'Pixel clip ' + clipLabel(clip) + ' has no duration, so it holds segment ' +
              w.slot + ' on device "' + w.deviceId + '" for the rest of the show; confirm that is intentional.',
              'shdoCompilePixel(): durationMs == 0 holds the segment; DURATION:0 reset on reuse', clip.id);
          }
        }
      }
    });

    // V22 — raw command clips (the error half lives in V06; this is the info half).
    // Only allowed commands get the info: a rejected command already has its
    // V06 error and needs no further note.
    model.clips.forEach(function (clip) {
      if (!clip.enabled || !clip.command || !clip.rawAllowed) return;
      var prefix = clip.command.split(':')[0] + ':';
      findings.add('V22', 'info', 'Clip ' + clipLabel(clip) + ' uses a raw command (' + prefix +
        '…); it bypasses typed compilation, so the validator can only check its prefix and length.',
        'shdoCompile(): raw-command branch', clip.id);
    });

    // V23 — firmware-ignored sections and scene-membership mismatches.
    var ignored = [];
    function nonEmpty(node) {
      if (!node) return false;
      if (node.t === 'arr') return node.items.length > 0;
      if (node.t === 'obj') return node.m.length > 0;
      return true;
    }
    if (nonEmpty(model.tracks)) ignored.push('tracks');
    if (nonEmpty(model.markers)) ignored.push('markers');
    if (nonEmpty(model.assets)) ignored.push('assets');
    if (nonEmpty(model.compatibility)) ignored.push('compatibility');
    if (nonEmpty(model.metadata)) ignored.push('metadata');
    if (ignored.length) {
      findings.add('V23', 'info', 'These sections are never read by the P4 compiler and cannot change the show: ' +
        ignored.join(', ') + '. They are authoring-only data.', 'Verified by absence in shdoCompile()');
    }
    if (model.scenes && model.scenes.t === 'arr' && model.scenes.items.length > 0) {
      var clipIds = {};
      model.clips.forEach(function (clip) { if (clip.id) clipIds[clip.id] = true; });
      var sceneClipIds = {};
      model.scenes.items.forEach(function (scene) {
        if (!scene || scene.t !== 'obj') return;
        var cuesNode = lastMember(scene, 'cues');
        if (!cuesNode || cuesNode.t !== 'arr') return;
        cuesNode.items.forEach(function (cue) {
          if (!cue || cue.t !== 'obj') return;
          var ids = lastMember(cue, 'clipIds');
          if (!ids || ids.t !== 'arr') return;
          ids.items.forEach(function (idNode) {
            if (idNode && idNode.t === 'str') {
              sceneClipIds[idNode.v] = true;
              if (!clipIds[idNode.v]) {
                findings.add('V23', 'info', 'A scene cue references clip ID ' + JSON.stringify(idNode.v) +
                  ', which has no clip in this file.', 'Studio-only: firmware ignores scenes');
              }
            }
          });
        });
      });
      model.clips.forEach(function (clip) {
        if (!clip.sceneId || !clip.id) return;
        var named = null;
        model.scenes.items.forEach(function (scene) {
          if (!scene || scene.t !== 'obj') return;
          var idNode = lastMember(scene, 'id');
          if (idNode && idNode.t === 'str' && idNode.v === clip.sceneId) named = scene;
        });
        if (named) {
          var listed = false;
          var cuesNode = lastMember(named, 'cues');
          if (cuesNode && cuesNode.t === 'arr') {
            cuesNode.items.forEach(function (cue) {
              if (!cue || cue.t !== 'obj') return;
              var ids = lastMember(cue, 'clipIds');
              if (!ids || ids.t !== 'arr') return;
              ids.items.forEach(function (idNode) {
                if (idNode && idNode.t === 'str' && idNode.v === clip.id) listed = true;
              });
            });
          }
          if (!listed) {
            findings.add('V23', 'info', 'Clip ' + clipLabel(clip) + ' names scene ' + JSON.stringify(clip.sceneId) +
              ', but that scene does not list the clip in any cue.', 'Studio-only: firmware ignores scenes', clip.id);
          }
        }
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */

  function compactSizeOf(node) {
    if (!node) return 4;
    if (node.t === 'str') return utf8Bytes(node.raw);
    if (node.t === 'num' || node.t === 'bool') return node.raw.length;
    if (node.t === 'null') return 4;
    if (node.t === 'arr') {
      var size = 2;
      for (var i = 0; i < node.items.length; i += 1) {
        size += compactSizeOf(node.items[i]) + (i ? 1 : 0);
      }
      return size;
    }
    var total = 2;
    for (var j = 0; j < node.m.length; j += 1) {
      total += utf8Bytes(node.m[j].kr) + 1 + compactSizeOf(node.m[j].v) + (j ? 1 : 0);
    }
    return total;
  }

  function sortFindings(model, findings) {
    var startByClip = {};
    model.clips.forEach(function (clip) {
      if (clip.id) startByClip[clip.id] = clip.startMs;
    });
    findings.list.sort(function (a, b) {
      var ta = a.clipId !== undefined ? (startByClip[a.clipId] || 0) : 0;
      var tb = b.clipId !== undefined ? (startByClip[b.clipId] || 0) : 0;
      if (ta !== tb) return ta - tb;
      if (a.rule !== b.rule) return a.rule < b.rule ? -1 : 1;
      if (a.message !== b.message) return a.message < b.message ? -1 : 1;
      return 0;
    });
  }

  function summarise(findings, model, sim) {
    var errors = 0, warnings = 0, infos = 0;
    findings.list.forEach(function (f) {
      if (f.level === 'error') errors += 1;
      else if (f.level === 'warning') warnings += 1;
      else infos += 1;
    });
    return {
      valid: errors === 0,
      errors: errors,
      warnings: warnings,
      infos: infos,
      cues: sim ? sim.cues.length : 0,
      clips: model ? model.clipCount : 0,
      devices: model ? model.deviceCount : 0
    };
  }

  function validateShdoText(text, options) {
    options = options || {};
    var findings = new Findings();
    var fileBytes = options.byteLength !== undefined ? options.byteLength : utf8Bytes(text);
    var fileName = options.fileName || '(input)';
    var tree = null;
    var parseFailed = false;
    try {
      tree = new JsonParser(text).parse();
    } catch (e) {
      parseFailed = true;
      findings.add('V01', 'error', 'The file is not a single valid JSON object: ' + e.message + '.',
        'shdoCompile(): SHDO_INVALID_JSON');
    }
    var model = null;
    var sim = null;
    if (!parseFailed) {
      if (fileBytes > LIMITS.fileBytes) {
        var compact = compactSizeOf(tree);
        var note = compact <= LIMITS.fileBytes
          ? ' Re-exporting the same document without spacing would be ' + compact + ' bytes, which fits — Studio does this automatically when the spaced export does not fit.'
          : ' Even without spacing the document is ' + compact + ' bytes; split the show into shorter productions.';
        findings.add('V01', 'error', 'The file is ' + fileBytes + ' bytes; the P4 persist path accepts up to ' +
          LIMITS.fileBytes + ' bytes (48 KiB).' + note, 'SHOWDUINO_SHDO_MAX_BYTES (showduino_deploy.h:26)');
      }
      model = buildModel(tree, findings);
      checkDocument(model, findings);
      sim = simulate(model, findings);
      checkAnalysis(model, sim, findings);
      sortFindings(model, findings);
    }
    var summary = summarise(findings, model, sim);
    summary.file = fileName;
    summary.fileBytes = fileBytes;
    // The P4 compiles all-or-nothing: a refused file emits no cues at all.
    // The simulated cues are still the basis for the V08/V13 findings, but
    // the returned cue list is empty whenever the file has errors.
    var hasErrors = summary.errors > 0;
    if (hasErrors) summary.cues = 0;
    return {
      file: fileName,
      fileBytes: fileBytes,
      valid: summary.valid,
      summary: summary,
      // The exact cue list the P4 would compile (empty when the file has errors).
      cues: hasErrors ? [] : (sim ? sim.cues : []),
      findings: findings.list,
      errors: findings.list.filter(function (f) { return f.level === 'error'; }),
      warnings: findings.list.filter(function (f) { return f.level === 'warning'; }),
      infos: findings.list.filter(function (f) { return f.level === 'info'; })
    };
  }

  // Validate an already-parsed document (e.g. from Studio). Serialises it
  // compactly first: raw-text checks (escapes, trailing data, file size as
  // authored) cannot apply to a JS object, so the text form is authoritative.
  function validateShdoDocument(doc, options) {
    options = options || {};
    var text;
    try {
      text = JSON.stringify(doc);
    } catch (e) {
      return {
        file: options.fileName || '(document)',
        fileBytes: 0,
        valid: false,
        summary: { valid: false, errors: 1, warnings: 0, infos: 0, cues: 0, clips: 0, devices: 0 },
        findings: [{
          rule: 'V01', severity: 'CRITICAL', level: 'error',
          message: 'The document cannot be serialised to JSON: ' + e.message + '.',
          firmwareRef: 'shdoCompile(): SHDO_INVALID_JSON'
        }],
        errors: [], warnings: [], infos: []
      };
    }
    var result = validateShdoText(text, options);
    return result;
  }

  return Object.freeze({
    VERSION: VERSION,
    LIMITS: LIMITS,
    RULES: RULES,
    PIXEL_FX: PIXEL_FX,
    PIXEL_FX_ALIASES: PIXEL_FX_ALIASES,
    LAMP_FX: LAMP_FX,
    LAMP_FX_ALIASES: LAMP_FX_ALIASES,
    LAMP_CUE_TOKENS: LAMP_CUE_TOKENS,
    validateShdoText: validateShdoText,
    validateShdoDocument: validateShdoDocument
  });
});

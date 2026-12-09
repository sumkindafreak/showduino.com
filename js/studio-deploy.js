/* Showduino Studio V4 — compile and deploy supported SHDO v2 timeline data.
 *
 * Local deployment is deliberately narrow:
 *   Studio -> Communications S3 /api/studio-timeline -> P4 RAM timeline
 *
 * It never starts the show automatically. The public HTTPS website exports the
 * same canonical .shdo because browsers should not be relied on for unauthenticated
 * cleartext control of a private-network Stage. Direct upload is for the isolated
 * Showduino commissioning SoftAP/local origin only.
 */
(function () {
  'use strict';

  const STAGE_ENDPOINT = '/api/studio-timeline';
  const STAGE_CAPABILITY = 'studio-ram-timeline-upload';
  const REQUEST_TIMEOUT_MS = 7000;
  const TIMELINE_COMMAND_MAX = 63;
  const TIMELINE_MAX_CUES = 512;
  const PIXEL_SEGMENT_SLOTS = 16;
  const TARGET_STORAGE_KEY = 'showduino_target_url';

  function normaliseTarget(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
    try {
      const url = new URL(withScheme);
      if (!url.hostname) return '';
      // Keep the stricter embedded Studio host check in the shared implementation.
      const plainHost = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(url.hostname);
      const ipv6 = /^\[[0-9a-f:.]+\]$/i.test(url.hostname);
      if (!plainHost && !ipv6) return '';
      url.pathname = '';
      url.search = '';
      url.hash = '';
      return url.origin;
    } catch (_) {
      return '';
    }
  }

  function configuredTarget() {
    try { return normaliseTarget(window.localStorage?.getItem(TARGET_STORAGE_KEY)); }
    catch (_) { return ''; }
  }

  function setConfiguredTarget(value) {
    const target = normaliseTarget(value);
    if (String(value || '').trim() && !target) throw new Error('Enter a valid Showduino hostname or IP address.');
    try {
      if (target) window.localStorage?.setItem(TARGET_STORAGE_KEY, target);
      else window.localStorage?.removeItem(TARGET_STORAGE_KEY);
    } catch (_) {}
    return target;
  }

  function notify(message, level) {
    if (typeof window.studioLog === 'function') window.studioLog(message, level || 'INFO');
    else console.log(`[Studio Deploy] ${message}`);
  }

  function clamp(value, min, max, fallback = min) {
    const number = Number(value);
    return Math.min(max, Math.max(min, Number.isFinite(number) ? number : fallback));
  }

  function cleanToken(value) {
    return String(value ?? '').trim().replace(/[\r\n]/g, ' ');
  }

  function effectName(value) {
    return cleanToken(value || 'SOLID').toUpperCase().replace(/[\s-]+/g, '_');
  }

  function hexRgb(value, fallback = [16, 24, 32]) {
    const raw = String(value || '').trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(raw)) return raw.split('').map((ch) => parseInt(ch + ch, 16));
    if (/^[0-9a-f]{6}$/i.test(raw)) return [parseInt(raw.slice(0, 2), 16), parseInt(raw.slice(2, 4), 16), parseInt(raw.slice(4, 6), 16)];
    return fallback;
  }

  function browserAllowsDirectLocalSend() {
    return window.location.protocol === 'http:';
  }

  function localHosts() {
    const values = [];
    const saved = configuredTarget();
    if (saved) values.push(saved);
    if (browserAllowsDirectLocalSend() && window.location.origin) values.push(window.location.origin);
    values.push('http://showduino.local', 'http://showduino-studio.local', 'http://192.168.4.1');
    return Array.from(new Set(values));
  }

  async function fetchWithTimeout(url, options, timeoutMs = REQUEST_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...(options || {}), signal: controller.signal, cache: 'no-store' });
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error(`No response from Showduino after ${timeoutMs} ms.`);
      throw error;
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function probe(baseUrl) {
    try {
      const response = await fetchWithTimeout(`${baseUrl}${STAGE_ENDPOINT}`, { headers: { Accept: 'application/json' } }, 2200);
      if (!response.ok) return null;
      const payload = await response.json();
      return {
        baseUrl,
        payload,
        importCapable: payload?.capability === STAGE_CAPABILITY && payload?.state === 'ready'
      };
    } catch (_) {
      return null;
    }
  }

  async function findLocalShowduino() {
    // A configured target is also useful while the public Studio is open:
    // Test can report reachability/capability. Actual deployment remains
    // protected below and still requires a local HTTP Studio origin.
    if (!browserAllowsDirectLocalSend() && !configuredTarget()) return null;
    for (const host of localHosts()) {
      const found = await probe(host);
      if (found) return found;
    }
    return null;
  }

  function addCommand(commands, errors, timeMs, command, source) {
    const clean = cleanToken(command);
    if (!clean) {
      errors.push(`${source}: compiler produced an empty command.`);
      return;
    }
    if (clean.length > TIMELINE_COMMAND_MAX) {
      errors.push(`${source}: command is ${clean.length} characters; P4 timeline limit is ${TIMELINE_COMMAND_MAX}.`);
      return;
    }
    commands.push({
      timeMs: Math.max(0, Math.round(Number(timeMs) || 0)),
      command: clean,
      source,
      sequence: commands.length
    });
  }

  // AUD-H09: lamp effect table, mirroring firmware protocol/showduino_lamp_node.h
  // (SHOWDUINO_LAMP_FX_TABLE, 29 tokens). IGNITE/STRIKE and EXTINGUISH/OFF are
  // handled before the table by shdoCompileLamp and are not in it. Aliases
  // BURNING/STEADY -> STEADY_FLAME and UNSTABLE_FLAME -> UNSTABLE are resolved
  // by showduino_lamp_fx_from_token().
  const LAMP_FX_TOKENS = new Set([
    'CARBIDE_FLAME', 'CARBIDE_FLUTTER', 'MINER_FLAME', 'GAS_LEAK', 'HEADLAMP_BEAM',
    'OLD_FLAME', 'CAVE_EXPLORER', 'LOW_FUEL', 'CANARY_WARNING', 'FLICKER', 'GLOW',
    'COLOR_SHIFT', 'STROBE', 'POLICE_STROBE', 'SOLID', 'FADE_IN', 'FADE_OUT',
    'PULSE', 'BREATHE', 'CANDLE', 'FIRE', 'RANDOM_FLICKER', 'FAULT_FLICKER',
    'STEADY_FLAME', 'LOW_FLAME', 'UNSTABLE', 'FLARE', 'DYING_FLAME'
  ]);
  const LAMP_FX_ALIASES = { BURNING: 'STEADY_FLAME', STEADY: 'STEADY_FLAME', UNSTABLE_FLAME: 'UNSTABLE' };

  // Mirror of firmware shdoEffectToken(): uppercase, space/dash -> '_', other
  // characters stripped, empty -> 'SOLID'.
  function lampEffectToken(value) {
    const token = String(value || 'SOLID').toUpperCase().replace(/[\s-]+/g, '_').replace(/[^A-Z0-9_]/g, '');
    return token || 'SOLID';
  }

  function lampNodeIdOk(nodeId) {
    return /^LAMP-[0-9]{1,4}$/i.test(String(nodeId || ''));
  }

  // AUD-H09: mirror of firmware shdoCompileLamp(). Emits LAMP:NODE:[<id>:]IGNITE,
  // :EXTINGUISH or :FX:<TOKEN>:BRI=<0-100>, plus :EXTINGUISH at start+duration
  // when a duration is set. Brightness mirrors the firmware rescale (values
  // above 100 are rescaled from the 0-255 range) with fallback 80.
  // SPD=/INT=/RAND= are NOT emitted: the node parses them but the .shdo
  // compiler never emits them either (AUD-M34, firmware-side), so Studio
  // deploy keeps parity with the .shdo path instead of inventing a third
  // lamp dialect.
  // AUD-L13: an invalid secondary colour no longer falls back to #101820
  // silently. The default is still used (it matches the firmware's
  // shdoHexRgb fallback), but the author is told which value was dropped.
  function secondaryRgb(value, clip, warnings) {
    if (value == null || String(value).trim() === '') return [16, 24, 32];
    const parsed = hexRgb(value, null);
    if (parsed) return parsed;
    if (Array.isArray(warnings)) {
      warnings.push(`${clip.name}: secondary colour "${value}" is not a #RGB or #RRGGBB colour; using the default #101820.`);
    }
    return [16, 24, 32];
  }

  function compileLamp(clip, action, device, commands, errors, warnings) {
    if (device?.binding?.route !== 'lamp-node') {
      errors.push(`${clip.name}: target is not bound to the Lamp Node (route lamp-node).`);
      return;
    }
    const nodeId = String(device.binding?.nodeId || '');
    // AUD-L04 (fixed): mirror the firmware compiler — a present-but-invalid
    // nodeId is refused, not silently broadcast to every lamp. An empty
    // nodeId still means broadcast, as before.
    if (nodeId && !lampNodeIdOk(nodeId)) {
      errors.push(`${clip.name}: Lamp Node ID "${nodeId}" is not LAMP-<1-4 digits>; refusing the cue instead of broadcasting to all lamps.`);
      return;
    }
    const prefix = lampNodeIdOk(nodeId) ? `LAMP:NODE:${nodeId}:` : 'LAMP:NODE:';

    const effect = lampEffectToken(action.params?.effect);
    const start = Math.max(0, Math.round(Number(clip.startMs) || 0));
    const durationMs = Math.max(0, Math.round(Number(clip.durationMs) || 0));
    if (effect === 'IGNITE' || effect === 'STRIKE') {
      addCommand(commands, errors, start, `${prefix}IGNITE`, clip.name);
      if (durationMs > 0) addCommand(commands, errors, start + durationMs, `${prefix}EXTINGUISH`, `${clip.name} stop`);
      return;
    }
    if (effect === 'EXTINGUISH' || effect === 'OFF') {
      addCommand(commands, errors, start, `${prefix}EXTINGUISH`, clip.name);
      return;
    }
    const fx = LAMP_FX_ALIASES[effect] || effect;
    if (!LAMP_FX_TOKENS.has(fx)) {
      errors.push(`${clip.name}: unsupported lamp effect "${action.params?.effect || ''}" (no such effect in the Lamp Node table).`);
      return;
    }
    // Firmware shdoClampU32 semantics: out of range returns the fallback (80),
    // it does not cap — so a brightness that still exceeds 100 after the
    // 0-255 rescale becomes 80, not 100.
    let brightness = Number(action.params?.brightness);
    if (!Number.isFinite(brightness)) brightness = 80;
    if (brightness > 100) brightness = Math.floor((brightness * 100 + 127) / 255);
    brightness = (brightness >= 0 && brightness <= 100) ? Math.round(brightness) : 80;
    addCommand(commands, errors, start, `${prefix}FX:${fx}:BRI=${brightness}`, clip.name);
    if (durationMs > 0) addCommand(commands, errors, start + durationMs, `${prefix}EXTINGUISH`, `${clip.name} stop`);
  }

  // AUD-H21: mirror of the firmware test/log branch of shdoCompile().
  // A log/test clip is a single INTERNAL cue carrying the clip id and the
  // authored file (or clip name); it marks a rehearsal checkpoint and
  // carries no scene state.
  function compileLog(clip, action, commands, errors) {
    const kind = String(clip.type || action.type || '').toLowerCase() === 'test' ? 'TEST' : 'LOG';
    const file = cleanToken(action.params?.file || clip.name || '');
    const clipId = cleanToken(clip.id || 'clip');
    addCommand(commands, errors, clip.startMs, `INTERNAL:${kind}:${clipId}:${file}`, clip.name);
  }

  function compileAudio(clip, action, device, commands, errors, warnings, emitEndStop) {
    if (device?.binding?.route !== 'audio-node') {
      errors.push(`${clip.name}: target is not bound to the Specialist Audio Node.`);
      return;
    }
    const file = cleanToken(action.params?.file || action.params?.asset || action.value || '');
    if (!file) {
      errors.push(`${clip.name}: no audio file is selected.`);
      return;
    }
    if (file.includes('..')) {
      errors.push(`${clip.name}: audio path may not contain '..'.`);
      return;
    }
    // W004: the Audio Node firmware refuses names outside its path rules, so a show that
    // uploads such a cue would run silently. Refuse it here instead.
    const audioCheck = window.ShowduinoAudioCheck;
    if (audioCheck) {
      const rule = audioCheck.fileRule(file);
      if (!rule.ok) {
        errors.push(`${clip.name}: ${rule.reason}`);
        return;
      }
      if (Array.isArray(warnings)) {
        const st = audioCheck.status(file);
        if (st.state !== 'on-node') warnings.push(`${clip.name}: ${file} is not confirmed on the Audio Node SD card. ${st.text}`);
      }
    }

    const start = clip.startMs;
    const volume = Math.round(clamp(action.params?.volume, 0, 100, 100));
    const verb = action.params?.loop ? 'LOOP' : 'PLAY';
    // AUD-H19: mirror the firmware compiler (showduino_shdo.h shdoCompileAudio):
    // one atomic PLAY/LOOP:<file>:VOL=<n> cue instead of a separate VOLUME cue
    // followed by a bare PLAY, so a lost VOLUME can no longer leave the clip
    // playing at the previous clip's volume. If the atomic form would exceed
    // the 63-char P4 command cap, fall back to the VOLUME+PLAY pair, exactly
    // as the firmware does (both cues are receipt-tracked on the P4, and a
    // missing receipt aborts the show rather than playing at the wrong volume).
    const atomic = `AUDIO:NODE:${verb}:${file}:VOL=${volume}`;
    if (atomic.length <= TIMELINE_COMMAND_MAX) {
      addCommand(commands, errors, start, atomic, clip.name);
    } else {
      addCommand(commands, errors, start, `AUDIO:NODE:VOLUME:${volume}`, clip.name);
      addCommand(commands, errors, start, `AUDIO:NODE:${verb}:${file}`, clip.name);
    }
    // AUD-L08: a looped clip with no duration has no end cue, so it plays
    // until the show ends or another clip on the same route stops it.
    // That is legitimate hold behaviour (§3.2), but it must not surprise
    // the author — warn at deploy time.
    if (action.params?.loop && !(clip.durationMs > 0)) {
      warnings.push(`${clip.name}: looped audio "${file}" has no duration, so it plays until the show ends or another clip stops it.`);
    }
    // AUD-H06: per-clip STOP, tagged with the clip's file, matching the firmware.
    if (emitEndStop && clip.durationMs > 0) addCommand(commands, errors, start + clip.durationMs, `AUDIO:NODE:STOP:${file}`, `${clip.name} stop`);
  }

  function compilePixel(clip, action, device, segmentSlot, commands, errors, warnings, resetDuration) {
    const pixels = window.ShowduinoPixelAuthoring;
    const route = device?.binding?.route || '';
    const prefixBase = pixels?.commandPrefix?.(device) ||
      (route === 'p4-show-pixels' ? 'PIXEL:' :
        (route === 'audio-node-pixels' ? 'AUDIO:NODE:PIXEL:' :
          (route === 'estop-node-pixels' ? 'ESTOP:NODE:PIXEL:' :
            (route === 'pixel-node' && device?.binding?.nodeId ? `PIXEL:NODE:${device.binding.nodeId}:` : null))));
    if (!prefixBase) {
      errors.push(`${clip.name}: pixel target is not bound to a Showduino pixel output.`);
      return;
    }
    if (segmentSlot >= PIXEL_SEGMENT_SLOTS) {
      errors.push(`${clip.name}: scene needs more than ${PIXEL_SEGMENT_SLOTS} pixel segment slots.`);
      return;
    }

    const params = action.params || {};
    const localStart = Math.max(0, Math.round(Number(params.startPixel) || 0));
    const count = Math.max(1, Math.round(Number(params.length ?? params.count) || 1));
    const bindingStart = Math.max(0, Math.round(Number(device.binding?.pixelStart) || 0));
    const declaredCount = Math.max(0, Math.round(Number(device.binding?.pixelCount) || 0));
    if (declaredCount > 0 && localStart + count > declaredCount) {
      errors.push(`${clip.name}: segment ${localStart}..${localStart + count - 1} exceeds the device's ${declaredCount}-pixel region.`);
      return;
    }

    const effect = pixels ? (pixels.canonicalizeEffect(params.effect) || '') : effectName(params.effect);
    if (!effect) {
      errors.push(`${clip.name}: unsupported pixel effect.`);
      return;
    }

    const start = bindingStart + localStart;
    const r = Math.round(clamp(params.r, 0, 255, 0));
    const g = Math.round(clamp(params.g, 0, 255, 255));
    const b = Math.round(clamp(params.b, 0, 255, 200));
    const [r2, g2, b2] = secondaryRgb(params.secondary, clip, warnings);
    const brightness = Math.round(clamp(params.brightness, 0, 255, 255));
    const speed = Math.round(clamp(params.speed, 1, 100, 50));
    const intensity = Math.round(clamp(params.intensity, 0, 100, 100));
    const randomness = Math.round(clamp(params.randomness, 0, 100, 0));
    const reverse = params.reverse ? 1 : 0;
    const prefix = `${prefixBase}SEGMENT:${segmentSlot}`;

    addCommand(commands, errors, clip.startMs, `${prefix}:RANGE:${start}:${count}`, clip.name);
    addCommand(commands, errors, clip.startMs, `${prefix}:FX:${effect}`, clip.name);
    addCommand(commands, errors, clip.startMs, `${prefix}:COLOR:${r}:${g}:${b}`, clip.name);
    addCommand(commands, errors, clip.startMs, `${prefix}:COLOR2:${r2}:${g2}:${b2}`, clip.name);
    addCommand(commands, errors, clip.startMs, `${prefix}:BRIGHTNESS:${brightness}`, clip.name);
    addCommand(commands, errors, clip.startMs, `${prefix}:SPEED:${speed}`, clip.name);
    addCommand(commands, errors, clip.startMs, `${prefix}:INTENSITY:${intensity}`, clip.name);
    addCommand(commands, errors, clip.startMs, `${prefix}:RANDOMNESS:${randomness}`, clip.name);
    addCommand(commands, errors, clip.startMs, `${prefix}:REVERSE:${reverse}`, clip.name);
    if (clip.durationMs > 0) addCommand(commands, errors, clip.startMs, `${prefix}:DURATION:${clip.durationMs}`, clip.name);
    else if (resetDuration) addCommand(commands, errors, clip.startMs, `${prefix}:DURATION:0`, clip.name);
    addCommand(commands, errors, clip.startMs, `${prefix}:START`, clip.name);
    if (clip.durationMs > 0 && params.blackoutAtEnd === true) {
      addCommand(commands, errors, clip.startMs + clip.durationMs, `${prefix}:STOP`, `${clip.name} stop`);
    }

    if (Array.isArray(warnings) && pixels?.validatePixelTarget) {
      const check = pixels.validatePixelTarget(device?.binding?.nodeId || '', pixels.getLiveSnapshot?.());
      (check?.warnings || []).forEach((warning) => {
        warnings.push(`${clip.name}: ${warning.message}`);
      });
    }
  }

  function compileShdoForStage(shdo) {
    const errors = [];
    const warnings = [];
    const commands = [];
    const devices = new Map((shdo?.devices || []).map((device) => [String(device.id), device]));

    if (shdo?.schema !== window.ShowduinoPackage?.SCHEMA_NAME) {
      return { ok: false, errors: ['Deployment requires canonical SHDO v2.'], warnings, commands, uploadCommands: [] };
    }

    const clips = (shdo.clips || []).filter((clip) => clip.enabled !== false)
      .slice().sort((a, b) => Number(a.startMs) - Number(b.startMs));

    const pixelAllocation = window.ShowduinoPixelAuthoring?.allocatePixelSegments?.(clips);
    if (pixelAllocation) {
      errors.push(...pixelAllocation.errors);
      warnings.push(...pixelAllocation.warnings);
    }

    clips.forEach((clip, index) => {
      // Use clip fields for hand-authored SHDO and action fields for Studio exports.
      const action = { ...(clip.action || {}), params: clip.params || clip.action?.params || {} };
      const type = String(clip.type || action.type || '').toLowerCase();
      const targetDeviceId = clip.targetDeviceId || action.targetDeviceId || '';
      if (type === 'audio') {
        const p = action.params;
        if (['fadeIn','fadeOut','pan'].some(key => Number(p[key] ?? 0) !== 0) || Number(p.rate ?? 1) !== 1) {
          errors.push(`${clip.name}: unsupported legacy fade/pan/rate; clear those settings.`); return;
        }
        if (p.volume !== undefined && (!Number.isInteger(p.volume) || p.volume < 0 || p.volume > 100)) {
          errors.push(`${clip.name}: volume must be an integer from 0 to 100.`); return;
        }
      }
      if (type === 'pixel' && Number(action.params.line ?? 1) !== 1)
        warnings.push(`${clip.name}: legacy pixel line ${action.params.line} is not a separate output; routing uses the selected device and pixel range.`);

      const device = targetDeviceId ? devices.get(String(targetDeviceId)) : null;

      if (type === 'audio') {
        if (!device) errors.push(`${clip.name}: no logical Audio Node target.`);
        else {
          const end = Number(clip.startMs) + Number(clip.durationMs);
          const superseded = Number(clip.durationMs) > 0 && clips.slice(index + 1).some(later => {
            if (Number(later.startMs) >= end || later.command ||
                String(later.type || later.action?.type || '').toLowerCase() !== 'audio') return false;
            const next = devices.get(String(later.targetDeviceId || later.action?.targetDeviceId || ''));
            return next?.binding?.route === device.binding?.route;
          });
          if (superseded) warnings.push(`${clip.name}: a later clip takes ownership of the same audio output; obsolete end STOP omitted.`);
          compileAudio(clip, action, device, commands, errors, warnings, !superseded);
        }
      } else if (type === 'pixel') {
        if (!device) errors.push(`${clip.name}: no logical pixel target.`);
        else {
          if (!pixelAllocation) errors.push('Pixel allocation helper is unavailable.');
          else if (pixelAllocation.slots.has(clip)) {
            compilePixel(clip, action, device, pixelAllocation.slots.get(clip), commands, errors, warnings,
              pixelAllocation.resetDuration.has(clip));
          }
        }
      } else if (type === 'mosfet') {
        const mosfet = window.ShowduinoMosfetAuthoring;
        if (!mosfet?.compileClip) {
          errors.push(`${clip.name}: MOSFET authoring helper is unavailable.`);
        } else {
          const params = action.params;
          const compiledClip = Object.assign({}, clip, { params, startMs: clip.startMs, durationMs: clip.durationMs, routing: clip.routing });
          mosfet.compileClip(compiledClip, device, (timeMs, command) => {
            addCommand(commands, errors, timeMs, command, clip.name);
          }, errors);
        }
      } else if (type === 'lamp' || type === 'lighting' || type === 'fx') {
        // AUD-H09: firmware compiles all three types through shdoCompileLamp.
        if (!device) errors.push(`${clip.name}: no logical Lamp Node target.`);
        else compileLamp(clip, action, device, commands, errors, warnings);
      } else if (type === 'test' || type === 'log') {
        // AUD-H21: log/test clips are single INTERNAL cues; they need no device.
        compileLog(clip, action, commands, errors);
      } else if (type === 'trigger') {
        errors.push(`${clip.name}: trigger/sensor runtime is not implemented yet.`);
      } else if (type === 'relay') {
        errors.push(`${clip.name}: legacy Relay actions must be migrated to MOSFET.`);
      } else if (type === 'dmx') {
        errors.push(`${clip.name}: DMX remains parked/out of scope.`);
      } else {
        errors.push(`${clip.name}: ${type || 'unknown'} has no P4 Stage compiler yet.`);
      }
    });

    commands.sort((a, b) => a.timeMs - b.timeMs || a.sequence - b.sequence);
    if (commands.length > TIMELINE_MAX_CUES) errors.push(`Compiled show has ${commands.length} commands; P4 RAM timeline limit is ${TIMELINE_MAX_CUES}.`);
    if (!commands.length && !errors.length) errors.push('This production has no deployable P4 timeline commands.');

    const uploadCommands = ['SHOW:TL:BEGIN'];
    commands.forEach((item) => uploadCommands.push(`SHOW:TL:C:${item.timeMs}:${item.command}`));
    uploadCommands.push('SHOW:TL:END');

    return {
      ok: errors.length === 0 && commands.length > 0,
      errors,
      warnings,
      commands,
      uploadCommands,
      target: 'esp32-p4-show-engine',
      transport: 'show-timeline-ram-v1'
    };
  }

  // W001/AUD-H13: mirror of new_showduino protocol/showduino_web_timeline_upload_policy.h.
  // The Communications S3 and the P4 accept only PIXEL:* and AUDIO:NODE:* cues in a
  // browser timeline upload. Check every command before SHOW:TL:BEGIN is sent so a
  // refused cue can never leave the P4 with a half-uploaded RAM timeline.
  //
  // AUD-H13 (website half): Studio now also accepts MOSFET:NODE:, ESTOP:NODE:PIXEL:,
  // LAMP:NODE: and INTERNAL:LOG:/INTERNAL:TEST: cues, under exactly the same
  // integrity checks as the pixel path (SHOW:TL:C shape, uint32 time, payload
  // <= 63 chars, no CR/LF). LAMP and INTERNAL are included because AUD-H21
  // needs them: every supplied production carries a log clip, and all-nodes
  // carries lamp clips, so a MOSFET/ESTOP-only widening would still leave no
  // supplied production RAM-deployable.
  //
  // FIRMWARE HALF STILL OPEN: the firmware policy
  // (protocol/showduino_web_timeline_upload_policy.h payloadFamilyAllowed,
  // plus WebApiHandler allowedPayloadFamilies) still refuses everything but
  // PIXEL/AUDIO:NODE, so a real RAM deploy of a MOSFET/ESTOP/lamp/log show
  // will still be refused by the S3/P4 until that policy is widened to match.
  // This change makes Studio stop refusing first; it does not by itself make
  // the hardware accept the upload. See the AUD-H13/H21 report notes.
  const UPLOAD_PAYLOAD_FAMILIES = [
    'PIXEL:', 'AUDIO:NODE:', 'MOSFET:NODE:', 'ESTOP:NODE:PIXEL:',
    'LAMP:NODE:', 'INTERNAL:LOG:', 'INTERNAL:TEST:'
  ];

  function uploadEnvelopeAllowed(command) {
    const cmd = String(command || '');
    if (cmd === 'SHOW:TL:BEGIN' || cmd === 'SHOW:TL:END') return true;
    const match = /^SHOW:TL:C:(\d{1,10}):(.+)$/.exec(cmd);
    if (!match || Number(match[1]) > 0xFFFFFFFF) return false;
    const payload = match[2];
    if (payload.length > TIMELINE_COMMAND_MAX || /[\r\n]/.test(payload)) return false;
    return UPLOAD_PAYLOAD_FAMILIES.some((family) => payload.startsWith(family));
  }

  function uploadPolicyErrors(plan) {
    const refused = (plan.uploadCommands || []).filter((command) => !uploadEnvelopeAllowed(command));
    if (!refused.length) return [];
    const families = Array.from(new Set(refused.map((command) => {
      const payload = command.replace(/^SHOW:TL:C:\d+:/, '');
      return payload.split(':').slice(0, 2).join(':');
    })));
    return [`The current Showduino firmware does not accept ${families.join(', ')} cues in a Studio upload (only PIXEL, AUDIO:NODE, MOSFET:NODE, ESTOP:NODE:PIXEL, LAMP:NODE and INTERNAL:LOG/TEST). Export the .shdo instead; nothing was sent.`];
  }

  // AUD-L01: the P4's legacy TL:END acknowledgement now certifies content,
  // not just count: ACK:SHOW:TL:END:<n>:<8-hex fingerprint>. The
  // fingerprint is the same FNV-1a hash the P4 uses for scene starts
  // (protocol/showduino_scene_recovery.h showduinoSceneFingerprint, also
  // ShowRuntimeOwner.sceneFingerprint): over (timeMs, command) of every
  // cue in upload order, starting from 2166136261, with the trailing
  // multiply per cue. Math.imul keeps the 32-bit wrapping exact.
  function timelineFingerprint(commands) {
    let hash = 2166136261 >>> 0;
    for (const item of commands || []) {
      const time = Number(item.timeMs || 0) >>> 0;
      for (let i = 0; i < 4; i++) {
        hash ^= (time >> (i * 8)) & 255;
        hash = Math.imul(hash, 16777619) >>> 0;
      }
      const command = String(item.command || '');
      for (let i = 0; i < command.length; i++) {
        hash ^= command.charCodeAt(i) & 255;
        hash = Math.imul(hash, 16777619) >>> 0;
      }
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    return hash >>> 0;
  }

  // Checks a P4 TL:END reply against the cues Studio sent. Returns
  // {ok, verified: 'content'|'count-only'} or {ok: false, reason}.
  // A reply from older firmware has no fingerprint: the count is still
  // checked, but the caller is told the content was not certified.
  function verifyTimelineEndReply(replyText, commands) {
    const text = String(replyText || '');
    const match = /^ACK:SHOW:TL:END:(\d+)(?::([0-9a-fA-F]{8}))?$/.exec(text);
    if (!match) return { ok: false, reason: `no timeline acknowledgement in P4 reply (${text || 'empty'})` };
    const count = Number(match[1]);
    if (count !== (commands || []).length) {
      return { ok: false, reason: `P4 loaded ${count} cues, Studio sent ${commands.length}` };
    }
    if (!match[2]) return { ok: true, verified: 'count-only' };
    const expected = timelineFingerprint(commands);
    if (parseInt(match[2], 16) !== expected) {
      return { ok: false, reason: `P4 loaded ${count} cues but their content fingerprint ${match[2].toLowerCase()} does not match what Studio sent (${expected.toString(16).padStart(8, '0')})` };
    }
    return { ok: true, verified: 'content' };
  }

  async function postTimelineCommand(baseUrl, cmd) {
    const response = await fetchWithTimeout(`${baseUrl}${STAGE_ENDPOINT}`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd })
    });
    let payload = {};
    try { payload = await response.json(); } catch (_) {}
    if (!response.ok || payload?.ok === false) {
      throw new Error(`${cmd} → ${payload?.error || payload?.replies || `HTTP ${response.status}`}`);
    }
    return payload;
  }

  function exportForShowEngine(reason) {
    window.ShowduinoProjects.exportCurrentProject();
    notify(reason || 'Canonical SHDO v2 package prepared for the P4 Show Engine.', 'INFO');
    return { deployed: false, exported: true, reason: reason || 'export' };
  }

  async function deployCurrentProject() {
    if (!window.ShowduinoProjects?.saveCurrentProject) throw new Error('Showduino Studio is still starting.');
    const project = await window.ShowduinoProjects.saveCurrentProject({ cloud: false });
    const shdo = window.ShowduinoPackage?.toShdo ? window.ShowduinoPackage.toShdo(project) : null;
    if (!shdo) throw new Error('Canonical SHDO v2 serializer is not available.');

    // W004: say which audio cues are not confirmed on the Audio Node SD card. Studio never copies
    // sounds to the Showduino, so this is the user's reminder to put the files on the card.
    const audioReport = window.ShowduinoAudioCheck?.cueReport?.(project) || [];
    audioReport.filter((r) => r.status.state !== 'on-node').forEach((r) => {
      notify(`Audio cue "${r.label}" (${r.file || 'no file'}): ${r.status.label}. ${r.status.text}`, 'WARN');
    });

    if (!browserAllowsDirectLocalSend()) {
      return exportForShowEngine('Public HTTPS Studio prepared the canonical .shdo file. Connect to the isolated Showduino local Studio to deploy directly.');
    }

    const plan = compileShdoForStage(shdo);
    if (!plan.ok) throw new Error(plan.errors.join('\n'));
    plan.warnings.filter((w) => !/not confirmed on the Audio Node SD card/.test(w)).forEach((w) => notify(w, 'WARN'));
    const policyErrors = uploadPolicyErrors(plan);
    if (policyErrors.length) throw new Error(policyErrors.join('\n'));

    notify('Looking for the Showduino Communications S3…', 'NET');
    const target = await findLocalShowduino();
    if (!target) throw new Error('No local Showduino timeline endpoint answered. Check the Communications S3/P4 firmware and local Wi-Fi connection.');
    if (!target.importCapable) throw new Error(`Showduino answered but did not advertise ${STAGE_CAPABILITY}=ready.`);

    const replies = [];
    for (const command of plan.uploadCommands) {
      replies.push(await postTimelineCommand(target.baseUrl, command));
    }

    // AUD-L01: the P4's END reply certifies the loaded content, not just
    // the count. Refuse to call the deploy good when the fingerprint
    // disagrees; an older P4 that only certifies the count is reported
    // honestly instead of failing the deploy.
    const endCheck = verifyTimelineEndReply(replies[replies.length - 1]?.replies, plan.commands);
    if (!endCheck.ok) {
      throw new Error(`Deploy verification failed: ${endCheck.reason}. The P4's loaded timeline is not the show Studio sent — export the .shdo and load it from SD instead.`);
    }
    if (endCheck.verified === 'count-only') {
      notify('The P4 confirmed the cue count but this firmware does not certify cue content; the loaded timeline was checked by count only.', 'WARN');
    }

    notify(`Loaded on P4 RAM timeline: ${project.project?.name || 'Untitled Show'} (${plan.commands.length} commands)`, 'NET');
    window.dispatchEvent(new CustomEvent('showduino:project-deployed', { detail: { target, replies, project, shdo, plan } }));
    return { deployed: true, target, replies, plan };
  }

  function initialise() {
    const actions = document.querySelector('.studio-project-actions');
    if (!actions || document.getElementById('studio-deploy-button')) return;

    const button = document.createElement('button');
    button.id = 'studio-deploy-button';
    button.className = 'studio-action-btn studio-deploy-btn';
    button.type = 'button';
    button.textContent = browserAllowsDirectLocalSend() ? 'Deploy to P4' : 'Prepare for P4';
    button.title = browserAllowsDirectLocalSend()
      ? 'Compile supported V4 clips and load them into the P4 RAM timeline (does not start the show)'
      : 'Export the canonical SHDO v2 package for the local Showduino Studio';

    button.addEventListener('click', async () => {
      button.disabled = true;
      const old = button.textContent;
      button.textContent = browserAllowsDirectLocalSend() ? 'Loading P4…' : 'Preparing…';
      try {
        const result = await deployCurrentProject();
        button.textContent = result.deployed ? 'Loaded ✓' : 'Show file ready ✓';
        setTimeout(() => { button.textContent = old; }, 2200);
      } catch (error) {
        notify(`Deploy failed: ${error.message}`, 'ERR');
        window.alert(`Could not load this production onto the P4.\n\n${error.message}\n\nThe P4 was not started and existing safety authority was not changed.`);
        button.textContent = old;
      } finally {
        button.disabled = false;
      }
    });

    const more = document.getElementById('studio-header-more');
    if (more) actions.insertBefore(button, more.parentElement || more);
    else actions.appendChild(button);
  }

  window.ShowduinoDeploy = Object.freeze({
    findLocalShowduino,
    deployCurrentProject,
    browserAllowsDirectLocalSend,
    compileShdoForStage,
    uploadEnvelopeAllowed,
    uploadPolicyErrors,
    timelineFingerprint,
    verifyTimelineEndReply,
    getConfiguredTarget: configuredTarget,
    setConfiguredTarget,
    normaliseTarget
  });

  document.addEventListener('DOMContentLoaded', initialise);
})();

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
  // AUD-M34: :SPD=/:INT=/:RAND= are emitted when they differ from the
  // defaults (50/100/0), on both compilers, so Studio deploy keeps parity
  // with the .shdo path instead of inventing a third lamp dialect.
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
    // AUD-M34: the node parses SPD=/INT=/RAND= but neither compiler
    // emitted them, so authored lamp speed/intensity/randomness were
    // dropped. Emit each one when it differs from the default
    // (50/100/0), mirroring shdoCompileLamp. All three at once do not
    // fit the 63-char timeline cap for the longest tokens — addCommand
    // refuses the over-long command instead of truncating it.
    const lampSpeed = (Number(action.params?.speed) >= 1 && Number(action.params?.speed) <= 100) ? Math.round(Number(action.params.speed)) : 50;
    const lampIntensity = (Number(action.params?.intensity) >= 0 && Number(action.params?.intensity) <= 100) ? Math.round(Number(action.params.intensity)) : 100;
    const lampRandomness = (Number(action.params?.randomness) >= 0 && Number(action.params?.randomness) <= 100) ? Math.round(Number(action.params.randomness)) : 0;
    let fxCommand = `${prefix}FX:${fx}:BRI=${brightness}`;
    if (lampSpeed !== 50) fxCommand += `:SPD=${lampSpeed}`;
    if (lampIntensity !== 100) fxCommand += `:INT=${lampIntensity}`;
    if (lampRandomness !== 0) fxCommand += `:RAND=${lampRandomness}`;
    addCommand(commands, errors, start, fxCommand, clip.name);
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

  // AUD-H10 deploy half / AUD-H21: P4-ambience audio clips. Mirror the
  // firmware compiler (showduino_shdo.h shdoCompileAudio, p4-ambience
  // branch) exactly: a VOLUME cue + a PLAY/LOOP cue against the P4-local
  // SD path /showduino/audio/ambience/<file>, plus a per-clip STOP tagged
  // with the same path. There is no atomic PLAY:VOL= form for ambience —
  // the ambience command validator requires the path to end in .wav — and
  // no separate VOLUME is needed to survive a loss window, because the
  // P4-local path has no ESP-NOW hop (AUD-H19). The Audio Node
  // fileRule/status check below does NOT apply here: ambience files live
  // on the P4 SD, not the Audio Node SD, and Studio has no P4 ambience
  // inventory to check against — the same gap as AUD-H02, which also does
  // not validate ambience files. A RAM deploy therefore succeeds at
  // compile/envelope even if the file is missing from the P4 SD; the P4
  // reports ERR:AMBIENCE at show time. Bench must confirm machine.wav /
  // whales.wav are on the P4 SD (B-AUD-1, B-REP-5).
  function compileAmbience(clip, action, commands, errors, emitEndStop) {
    const AMBIENCE_BASE = '/showduino/audio/ambience/';
    const rawFile = cleanToken(action.params?.file || action.params?.asset || action.value || '');
    if (!rawFile) {
      errors.push(`${clip.name}: no audio file is selected.`);
      return;
    }
    if (rawFile.includes('..')) {
      errors.push(`${clip.name}: audio path may not contain '..'.`);
      return;
    }
    const path = rawFile.startsWith('/') ? rawFile : AMBIENCE_BASE + rawFile;
    // Mirror showduinoAmbienceTimelineCommandAllowed(): path under the
    // ambience directory, lowercase .wav, allowed chars only, full path
    // under 96 chars. (The 63-char P4 command cap is enforced by
    // addCommand below, exactly as shdoAddCue enforces it in firmware.)
    const name = path.slice(AMBIENCE_BASE.length);
    const pathOk = path.startsWith(AMBIENCE_BASE) && path.length < 96 &&
      name.length >= 5 && name.endsWith('.wav') &&
      /^[A-Za-z0-9_\-. ]+$/.test(name);
    if (!pathOk) {
      errors.push(`${clip.name}: ambience file must be a .wav under /showduino/audio/ambience/.`);
      return;
    }
    const start = clip.startMs;
    const volume = Math.round(clamp(action.params?.volume, 0, 100, 100));
    const verb = action.params?.loop ? 'LOOP' : 'PLAY';
    addCommand(commands, errors, start, `AMBIENCE:VOLUME:${volume}`, clip.name);
    addCommand(commands, errors, start, `AMBIENCE:${verb}:${path}`, clip.name);
    // AUD-H06: per-clip STOP, tagged with the same asset path the PLAY
    // used, matching the firmware.
    if (emitEndStop && clip.durationMs > 0) addCommand(commands, errors, start + clip.durationMs, `AMBIENCE:STOP:${path}`, `${clip.name} stop`);
  }

  function compileAudio(clip, action, device, commands, errors, warnings, emitEndStop) {
    if (device?.binding?.route === 'p4-ambience') {
      compileAmbience(clip, action, commands, errors, emitEndStop);
      return;
    }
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
    // AUD-M28: the range check used to run only when the binding declared
    // a pixelCount. With an undeclared region an out-of-range clip
    // compiled and the node rejected it at runtime with
    // PIXEL:ERROR:RANGE, silently. Fall back to the output's absolute
    // maximum (1024 P4, 512 every node line) instead of skipping the
    // check; a clip inside the maximum but beyond an undeclared region
    // still warns, because the node's configured count is unknown here.
    const rangeLimit = declaredCount > 0 ? declaredCount :
      (pixels?.maxPixelsForRoute ? pixels.maxPixelsForRoute(route) : (route === 'p4-show-pixels' ? 1024 : 512));
    if (localStart + count > rangeLimit) {
      errors.push(`${clip.name}: segment ${localStart}..${localStart + count - 1} exceeds the ${declaredCount > 0 ? `device's ${declaredCount}-pixel region` : `${rangeLimit}-pixel maximum for this output`}.`);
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
    // AUD-M31: a fade clip always states its fade time (0 = fade over
    // the cue duration, else over the speed-derived period), so a
    // reused segment never inherits a stale fadeMs. A 2 s fade-in that
    // then holds for 60 s is DURATION:60000 + FADE:2000.
    if (effect === 'FADE_IN' || effect === 'FADE_OUT') {
      addCommand(commands, errors, clip.startMs, `${prefix}:FADE:${Math.max(0, Math.round(Number(params.fadeMs) || 0))}`, clip.name);
    } else if (Number(params.fadeMs) > 0 && Array.isArray(warnings)) {
      warnings.push(`${clip.name}: fadeMs is only used by FADE_IN / FADE_OUT; it has no effect on ${effect}.`);
    }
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
      // AUD-M13: a raw-command clip compiles on the P4 (shdoCompile
      // passes PIXEL:/AUDIO:NODE:/AMBIENCE:/LAMP:/MOSFET:NODE:/INTERNAL:
      // through) but Studio deploy used to ignore it, so a hand-authored
      // file using raw commands compiled on P4 and failed Studio deploy.
      // Pass the command through with the same family check the firmware
      // applies; addCommand enforces the 63-char P4 cap. Raw AMBIENCE
      // commands deploy through the widened envelope too (AUD-H10 deploy
      // half: AMBIENCE: is an admitted upload family, so Time Machine's
      // ambience clips RAM-deploy).
      if (clip.command) {
        const raw = String(clip.command);
        const rawAmbience = raw.startsWith('AMBIENCE:PLAY:/showduino/audio/ambience/') ||
          raw.startsWith('AMBIENCE:LOOP:/showduino/audio/ambience/') ||
          raw.startsWith('AMBIENCE:STOP:/showduino/audio/ambience/') ||
          raw === 'AMBIENCE:STOP' || raw.startsWith('AMBIENCE:VOLUME:');
        const rawOk = raw.startsWith('PIXEL:') || raw.startsWith('AUDIO:NODE:') ||
          raw.startsWith('LAMP:') || raw.startsWith('MOSFET:NODE:') ||
          raw.startsWith('INTERNAL:') || rawAmbience;
        if (!rawOk) {
          errors.push(`${clip.name || clip.id || 'Unnamed clip'}: unsupported raw clip command "${raw}" (the P4 firmware refuses it).`);
          return;
        }
        addCommand(commands, errors, Number(clip.startMs), raw, clip.name || clip.id || 'Raw command');
        return;
      }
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
      // AUD-M15: groupSize / markerOffset / segmentMode are preview-only.
      // The preview lights one pixel per group and the inspector offers a
      // "repeat-marker" mode, but neither compiler reads them: deploy
      // always compiles the full range. Warn when an author has set
      // something non-default, so the preview is not mistaken for the show.
      // segmentName is a label only (like a clip name) and needs no warning.
      if (type === 'pixel') {
        const pp = action.params || {};
        if (String(pp.segmentMode || 'range') === 'repeat-marker') {
          warnings.push(`${clip.name}: segment mode "repeat-marker" is preview-only; deploy compiles the full range (groupSize ${pp.groupSize ?? 10} / markerOffset ${pp.markerOffset ?? 0} do not change the show).`);
        } else if (Number(pp.groupSize ?? 10) !== 10 || Number(pp.markerOffset ?? 0) !== 0) {
          warnings.push(`${clip.name}: groupSize/markerOffset only change the Studio preview; deploy compiles the full range.`);
        }
      }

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

    // AUD-M32: concurrent effects on the same target resolve silently,
    // last-wins, with no conflict detection. The node protocol defines
    // last-wins for pixels ("Overlap is allowed. Later slot IDs win")
    // and a new MOSFET/lamp command replaces the channel mode, so this
    // is a warning, not an error — layering is a legitimate technique —
    // but the author must see which clips fight over the same pixels,
    // channel or lamp at the same time. Raw-command clips carry no
    // structured target, so they are not checked. A held clip
    // (duration 0) keeps its pixels lit, so its window is open-ended;
    // a held MOSFET/lamp clip only takes over at its start instant, so
    // it never overlaps as the earlier clip.
    for (let i = 0; i < clips.length; i++) {
      for (let j = i + 1; j < clips.length; j++) {
        const a = clips[i];
        const b = clips[j];
        if (a.command || b.command) continue;
        const typeA = String(a.type || '');
        const typeB = String(b.type || '');
        if (typeA !== typeB) continue;
        if (a.targetDeviceId !== b.targetDeviceId) continue;
        const startA = Math.max(0, Number(a.startMs) || 0);
        const startB = Math.max(0, Number(b.startMs) || 0);
        const durA = Math.max(0, Number(a.durationMs) || 0);
        const durB = Math.max(0, Number(b.durationMs) || 0);
        const endA = durA > 0 ? startA + durA : (typeA === 'pixel' ? Infinity : startA);
        const endB = durB > 0 ? startB + durB : (typeB === 'pixel' ? Infinity : startB);
        if (startB >= endA) continue;
        let shared = '';
        if (typeA === 'pixel') {
          const paramsA = a.action?.params || a.params || {};
          const paramsB = b.action?.params || b.params || {};
          const sA = Math.max(0, Math.round(Number(paramsA.startPixel) || 0));
          const sB = Math.max(0, Math.round(Number(paramsB.startPixel) || 0));
          const lenA = Math.max(1, Math.round(Number(paramsA.length ?? paramsA.count) || 1));
          const lenB = Math.max(1, Math.round(Number(paramsB.length ?? paramsB.count) || 1));
          if (sB >= sA + lenA || sA >= sB + lenB) continue;
          shared = `pixels ${Math.max(sA, sB)}..${Math.min(sA + lenA, sB + lenB) - 1}`;
        } else if (typeA === 'mosfet') {
          const outA = String((a.action?.params || a.params || {}).out || 'out1').toLowerCase();
          const outB = String((b.action?.params || b.params || {}).out || 'out1').toLowerCase();
          if (outA !== outB) continue;
          shared = `channel ${outA}`;
        } else if (typeA === 'lamp' || typeA === 'lighting' || typeA === 'fx') {
          shared = 'the lamp';
        } else {
          continue;
        }
        const span = (start, end) => end === Infinity ? `${start}ms (held)` : `${start}–${end}ms`;
        warnings.push(`"${a.name || a.id}" (${span(startA, endA)}) and "${b.name || b.id}" (${span(startB, endB)}) overlap on ${shared}; the later clip wins there.`);
      }
    }

    // AUD-M33: warn once per pixel output whose live global brightness
    // is below full — every segment of the deployed show is dimmed by
    // it, and the value persists from the previous show. Offline
    // deploys stay quiet: with no live data the value is unknown.
    const dimmedSeen = {};
    clips.forEach((clip) => {
      if (String(clip.type || '') !== 'pixel' || clip.command) return;
      const deviceId = String(clip.targetDeviceId || '');
      if (!deviceId || dimmedSeen[deviceId]) return;
      dimmedSeen[deviceId] = true;
      // Resolve the live output via the device binding (nodeId, else
      // route — 'p4-show-pixels' canonicalises to the P4 output), not
      // the package device id, which is an authoring label.
      const device = devices.get(deviceId);
      const lookupId = device?.binding?.nodeId || device?.binding?.route || deviceId;
      const output = window.ShowduinoPixelAuthoring?.findOutput?.(lookupId);
      if (output && typeof output.globalBrightness === 'number' && output.globalBrightness < 255) {
        const pct = Math.round(output.globalBrightness * 100 / 255);
        warnings.push(`Pixel output "${output.friendlyName || output.logicalId}" has a global brightness of ${output.globalBrightness}/255 — every segment in this show renders at about ${pct}% of its authored brightness. Reset it to 255 before the show if that is not intended (PIXEL:BRIGHTNESS:255 for the P4 line, PIXEL:NODE:<id>:BRIGHTNESS:255 for a node line).`);
      }
    });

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
  // The Communications S3 and the P4 accept only the cue families below in a
  // browser timeline upload. Check every command before SHOW:TL:BEGIN is sent so a
  // refused cue can never leave the P4 with a half-uploaded RAM timeline.
  //
  // AUD-H13 (both halves done): Studio and the firmware policy now both
  // accept MOSFET:NODE:, ESTOP:NODE:PIXEL:, LAMP:NODE: and
  // INTERNAL:LOG:/INTERNAL:TEST: cues, under exactly the same integrity
  // checks as the pixel path (SHOW:TL:C shape, uint32 time, payload
  // <= 63 chars, no CR/LF). LAMP and INTERNAL are included because AUD-H21
  // needs them: every supplied production carries a log clip, and all-nodes
  // carries lamp clips, so a MOSFET/ESTOP-only widening would still leave no
  // supplied production RAM-deployable. (An earlier revision of this comment
  // said the firmware half was still open; it was widened in the HIGHs pass,
  // firmware commit a8f972a, and the Studio comment was not updated.)
  //
  // AUD-H10 deploy half / AUD-H21: AMBIENCE: is admitted on the same
  // terms, so the Time Machine production (whose only remaining blocker
  // was its 5 p4-ambience clips) is RAM-deployable. The envelope is a
  // family gate only: the P4's webCommandAllowed applies the detailed
  // per-family validation to the nested payload (for AMBIENCE: that is
  // showduinoAmbienceCommandAllowed, which refuses paths outside
  // /showduino/audio/ambience/, non-.wav files, and the STATUS/FILE:
  // operator queries in a timeline), exactly as it does for PIXEL:.
  const UPLOAD_PAYLOAD_FAMILIES = [
    'PIXEL:', 'AUDIO:NODE:', 'MOSFET:NODE:', 'ESTOP:NODE:PIXEL:',
    'LAMP:NODE:', 'INTERNAL:LOG:', 'INTERNAL:TEST:', 'AMBIENCE:'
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
    return [`The current Showduino firmware does not accept ${families.join(', ')} cues in a Studio upload (only PIXEL, AUDIO:NODE, MOSFET:NODE, ESTOP:NODE:PIXEL, LAMP:NODE, AMBIENCE and INTERNAL:LOG/TEST). Export the .shdo instead; nothing was sent.`];
  }

  // Round-2 cue failure policy / retry deduplication (Toby's program
  // items 3-4). These are the only retry/policy functions in this file.
  //
  // retryPolicyForCommand(command) answers, for one compiled cue
  // command, how the runtime treats a failure: its class, how many
  // times it may be retried, what happens when the retries run out, and
  // the pacing between attempts. It mirrors firmware
  // protocol/showduino_cue_policy.h via js/showduino-cue-policy.js;
  // the fallback below mirrors the same rules for callers that load
  // this file without the policy script.
  //
  // Retries are deduplicated at every receiver (firmware
  // protocol/showduino_cue_dedup.h), so a retried cue executes exactly
  // once even if the original acknowledgement was lost. Safety cues
  // are never retried: the fail-safe runs instead.
  //
  // Deliberately NOT applied to the Studio upload loop below: the
  // SHOW:TL:* envelope upload is a legacy path with no receiver-side
  // dedup, so retrying a POST could stage a cue twice. Cue retries
  // live at the cue layer (P4 -> node), where receivers dedupe.
  const RETRY_INTERVAL_MS = 500;

  function fallbackClassifyCommand(command) {
    const cmd = String(command || '');
    if (!cmd) return 'production-critical';
    if (cmd.startsWith('ESTOP:') || cmd.startsWith('EMERGENCY:') || cmd.startsWith('MOSFET:')) return 'safety-critical';
    if (cmd.startsWith('AUDIO:NODE:PLAY') || cmd.startsWith('AUDIO:NODE:LOOP') || cmd.startsWith('AUDIO:NODE:STOP')) return 'production-critical';
    if (cmd.startsWith('AUDIO:NODE:VOLUME:') || cmd.startsWith('AUDIO:NODE:PIXEL:')) return 'decorative';
    if (cmd.startsWith('LAMP:')) return 'production-critical';
    if (cmd.startsWith('PIXEL:')) return (cmd.includes(':BLACKOUT') || cmd.includes(':OFF')) ? 'production-critical' : 'decorative';
    if (cmd.startsWith('AMBIENCE:')) return cmd.startsWith('AMBIENCE:STOP') ? 'production-critical' : 'decorative';
    if (cmd.startsWith('INTERNAL:')) return 'decorative';
    return 'production-critical';
  }

  function retryPolicyForCommand(command) {
    const policy = (typeof window !== 'undefined' && window.ShowduinoCuePolicy) || null;
    const cueClass = policy?.classifyCommand
      ? policy.classifyCommand(command)
      : fallbackClassifyCommand(command);
    const maxRetries = policy?.maxRetries ? policy.maxRetries(cueClass) : (cueClass === 'decorative' ? 2 : cueClass === 'production-critical' ? 3 : 0);
    const failureAction = policy?.failureAction
      ? policy.failureAction(cueClass)
      : (cueClass === 'decorative' ? 'continue' : cueClass === 'production-critical' ? 'controlled-stop' : 'fail-safe');
    return {
      cueClass,
      maxRetries,
      attempts: maxRetries + 1,
      failureAction,
      retryIntervalMs: RETRY_INTERVAL_MS
    };
  }

  // Fixed 500 ms pacing between retry attempts (mirrors firmware
  // CueRetry). `attempt` is the retry number (1 = first retry).
  function retryDelayMs(attempt) {
    return Number.isFinite(Number(attempt)) && Number(attempt) > 0 ? RETRY_INTERVAL_MS : 0;
  }

  // `retriesUsed` counts retries already made. True while another
  // retry is still within the class budget.
  function shouldRetryCue(command, retriesUsed) {
    const policy = retryPolicyForCommand(command);
    return Number(retriesUsed || 0) < policy.maxRetries;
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
    retryPolicyForCommand,
    retryDelayMs,
    shouldRetryCue,
    timelineFingerprint,
    verifyTimelineEndReply,
    getConfiguredTarget: configuredTarget,
    setConfiguredTarget,
    normaliseTarget
  });

  document.addEventListener('DOMContentLoaded', initialise);
})();

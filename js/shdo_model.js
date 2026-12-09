// SHDO Model - Showduino Studio v4 project data model
// Static factory and migration helpers for current Director -> Comms -> P4 -> Nodes productions.

class SHDOModel {
  static _uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  static createProject(name = 'Untitled Show') {
    const now = new Date().toISOString();
    return {
      project: {
        id: SHDOModel._uuid(),
        name,
        version: '2.0.0',
        createdAt: now,
        updatedAt: now,
        bpm: 120,
        duration: 300000
      },
      architecture: {
        version: 1,
        creator: 'showduino-studio',
        runtimeAuthority: 'esp32-p4-show-engine',
        operator: 'esp32-s3-director',
        transport: 'esp32-s3-comms-controller',
        nodeAddressing: 'logical-device-id'
      },
      tracks: [],
      clips: [],
      markers: [],
      config: {
        snapEnabled: true,
        snapMs: 1000,
        gridEnabled: true,
        zoom: 0.1
      }
    };
  }

  static createTrack(type = 'audio', name = null, order = 0) {
    const colors = {
      mixed: '#7f8c98',
      audio: '#68d8ff',
      fx: '#bb86ff',
      relay: '#ffad5c',
      mosfet: '#ffc857',
      pixel: '#00ffc8',
      trigger: '#ff6f82',
      // Lamp clips drive the S3 Lamp Node (route lamp-node); same gold family
      // as the legacy lighting type, which the firmware also compiles as lamp.
      lamp: '#d7cc58',
      // Legacy colours retained so old imported projects remain readable.
      lighting: '#d7cc58',
      dmx: '#ff4b86',
      prop: '#5fcf7b'
    };
    return {
      id: SHDOModel._uuid(),
      type,
      name: name || (type === 'mixed' ? 'Mixed Lane' : `${type.charAt(0).toUpperCase() + type.slice(1)} Track`),
      muted: false,
      visible: true,
      locked: false,
      color: colors[type] || '#888888',
      order
    };
  }

  static createClip(trackId, type = 'audio', startMs = 0, durationMs = 5000, label = null) {
    const colors = {
      audio: '#68d8ff',
      fx: '#bb86ff',
      relay: '#ffad5c',
      mosfet: '#ffc857',
      pixel: '#00ffc8',
      trigger: '#ff6f82',
      // Lamp clips drive the S3 Lamp Node (route lamp-node); same gold family
      // as the legacy lighting type, which the firmware also compiles as lamp.
      lamp: '#d7cc58',
      // Legacy compatibility.
      lighting: '#d7cc58',
      dmx: '#ff4b86',
      prop: '#5fcf7b'
    };
    return {
      id: SHDOModel._uuid(),
      trackId,
      type,
      startMs,
      durationMs,
      label: label || (type.charAt(0).toUpperCase() + type.slice(1)),
      color: colors[type] || '#00ffc8',
      // Round-2 cue failure policy: the class decides what happens when
      // this cue fails (decorative = log and continue, production =
      // controlled stop, safety = fail-safe immediately). Defaulted per
      // clip type so existing productions keep working; an author may
      // upgrade a cue, but a safety default may never be downgraded
      // (enforced by the .shdo compiler and Studio validation).
      cueClass: SHDOModel._defaultCueClass(type, ''),
      routing: {
        nodeId: '',
        output: ''
      },
      params: SHDOModel._defaultParams(type)
    };
  }

  // Default cue class for a clip type (and binding route when known).
  // Delegates to ShowduinoCuePolicy when it is loaded; the fallback
  // table mirrors firmware protocol/showduino_cue_policy.h for callers
  // that load the model standalone (e.g. older tests).
  static _defaultCueClass(type, route = '') {
    if (typeof window !== 'undefined' && window.ShowduinoCuePolicy?.classifyClipType) {
      return window.ShowduinoCuePolicy.classifyClipType(type, route);
    }
    const clipType = String(type || '').toLowerCase();
    if (clipType === 'mosfet') return 'safety-critical';
    if (clipType === 'pixel') return route === 'estop-node-pixels' ? 'safety-critical' : 'decorative';
    if (clipType === 'audio') return route === 'p4-ambience' ? 'decorative' : 'production-critical';
    if (clipType === 'lamp' || clipType === 'lighting' || clipType === 'fx') return 'production-critical';
    if (clipType === 'test' || clipType === 'log') return 'decorative';
    return 'production-critical';
  }

  static createMarker(timeMs = 0, label = 'Marker') {
    return {
      id: SHDOModel._uuid(),
      timeMs,
      label,
      color: '#ffc857'
    };
  }

  static _defaultParams(type) {
    switch (type) {
      case 'audio':
        return { file: '', volume: 100, loop: false };
      case 'fx':
        return { effect: 'custom', intensity: 100, rampIn: 0, rampOut: 0, safeStop: true };
      // AUD-H09: lamp is a first-class authoring type. Firmware compiles it via
      // shdoCompileLamp: effect is a lamp-table token (IGNITE/EXTINGUISH or an
      // FX token such as STEADY_FLAME/FLARE) and brightness is 0-100 (the P4
      // compiler rescales values above 100 from the 0-255 range). Speed /
      // intensity / randomness are NOT in the defaults: the node parses SPD= /
      // INT= / RAND= but the .shdo compiler never emits them (AUD-M34), so
      // authoring them here would promise behaviour the show cannot deliver.
      case 'lamp':
        return { effect: 'IGNITE', brightness: 80 };
      case 'relay':
        return { out: 'out1', mode: 'hold', state: true, pulseMs: 0, safeOff: true };
      case 'mosfet':
        return { out: 'out1', mode: 'hold', state: true, duty: 100, pulseMs: 0, fadeInMs: 0, fadeOutMs: 0, safeOff: true };
      case 'pixel':
        if (typeof window !== 'undefined' && window.ShowduinoPixelAuthoring?.defaultPixelParams) {
          return window.ShowduinoPixelAuthoring.defaultPixelParams();
        }
        return {
          line: 1,
          segmentMode: 'range',
          segmentName: 'Segment A',
          startPixel: 0,
          length: 10,
          groupSize: 10,
          markerOffset: 0,
          r: 0,
          g: 255,
          b: 200,
          secondary: '#101820',
          brightness: 255,
          effect: 'SOLID',
          speed: 50,
          // AUD-M12: intensity/randomness defaults match the firmware
          // compiler (shdoParseParams: intensity 100, randomness 0), so a
          // Studio clip and a hand-authored clip omitting these fields
          // render the same. Length stays 10 as the Studio authoring
          // default — it is always exported explicitly, so the firmware's
          // own default of 1 never applies to a Studio file.
          intensity: 100,
          randomness: 0,
          reverse: false,
          fadeMs: 0,
          blackoutAtEnd: false
        };
      case 'trigger':
        return { event: '', payload: '', scope: 'project', once: false };
      // Legacy types are retained for import compatibility only. Studio v4 does not offer new authoring controls for them.
      case 'lighting':
        return { r: 255, g: 255, b: 255, brightness: 255, effect: 'solid', legacy: true };
      case 'dmx':
        return { channels: {}, legacy: true };
      case 'prop':
        return { action: 'trigger', value: 1, legacy: true };
      default:
        return {};
    }
  }

  static validate(project) {
    if (!project || !project.project || !project.project.id) return false;
    if (!Array.isArray(project.tracks)) return false;
    if (!Array.isArray(project.clips)) return false;
    if (!Array.isArray(project.markers)) return false;
    return true;
  }

  static migrate(project) {
    if (!project || typeof project !== 'object') return project;
    const now = new Date().toISOString();
    project.project = project.project || {};
    project.project.id = project.project.id || SHDOModel._uuid();
    project.project.name = project.project.name || 'Untitled Show';
    project.project.version = '2.0.0';
    project.project.createdAt = project.project.createdAt || now;
    // Migration should never make a project look freshly edited just because a
    // dashboard/stat view inspected it. Normal save paths own updatedAt changes.
    project.project.updatedAt = project.project.updatedAt || now;

    project.architecture = {
      version: 1,
      creator: 'showduino-studio',
      runtimeAuthority: 'esp32-p4-show-engine',
      operator: 'esp32-s3-director',
      transport: 'esp32-s3-comms-controller',
      nodeAddressing: 'logical-device-id',
      ...(project.architecture || {})
    };

    if (!Array.isArray(project.tracks)) project.tracks = [];
    if (!Array.isArray(project.clips)) project.clips = [];
    if (!Array.isArray(project.markers)) project.markers = [];
    if (!project.config) project.config = {};
    if (typeof project.config.snapEnabled === 'undefined') project.config.snapEnabled = true;
    if (typeof project.config.snapMs === 'undefined') project.config.snapMs = 1000;
    if (typeof project.config.gridEnabled === 'undefined') project.config.gridEnabled = true;
    if (typeof project.config.zoom === 'undefined') project.config.zoom = 0.1;

    project.tracks.forEach((track, index) => {
      if (!track.id) track.id = SHDOModel._uuid();
      if (!track.name) track.name = `${track.type || 'Mixed'} Track`;
      if (!Number.isFinite(Number(track.order))) track.order = index;
      if (['dmx', 'lighting', 'prop'].includes(track.type)) track.legacy = true;
    });

    project.clips.forEach((clip) => {
      if (!clip.id) clip.id = SHDOModel._uuid();
      clip.routing = clip.routing && typeof clip.routing === 'object' ? clip.routing : { nodeId: '', output: '' };
      clip.routing.nodeId = clip.routing.nodeId || '';
      clip.routing.output = clip.routing.output || '';
      clip.params = clip.params && typeof clip.params === 'object' ? clip.params : SHDOModel._defaultParams(clip.type);
      // Round-2 cue failure policy: older projects have no cueClass.
      // Default it per clip type and binding route so they keep the
      // behaviour they always had (pixel = decorative, audio = story,
      // MOSFET / ESTOP pixels = safety). A declared class is kept as
      // authored; the compiler and validator enforce the no-downgrade
      // rule for safety defaults.
      if (!clip.cueClass) clip.cueClass = SHDOModel._defaultCueClass(clip.type, clip.routing.route || '');

      if (clip.type === 'pixel') {
        if (typeof window !== 'undefined' && window.ShowduinoPixelAuthoring?.migratePixelParams) {
          clip.params = window.ShowduinoPixelAuthoring.migratePixelParams(clip.params);
        } else {
          const defaults = SHDOModel._defaultParams('pixel');
          if (typeof clip.params.length === 'undefined' && typeof clip.params.count !== 'undefined') {
            clip.params.length = clip.params.count || 10;
          }
          clip.params = { ...defaults, ...clip.params };
        }
        if (clip.routing.nodeId && typeof window !== 'undefined' && window.ShowduinoPixelAuthoring?.canonicalNodeId) {
          clip.routing.nodeId = window.ShowduinoPixelAuthoring.canonicalNodeId(clip.routing.nodeId) || clip.routing.nodeId;
        }
      }

      if (clip.type === 'relay') clip.params = { ...SHDOModel._defaultParams('relay'), ...clip.params };
      if (clip.type === 'mosfet') {
        const base = { ...SHDOModel._defaultParams('mosfet'), ...clip.params };
        if (typeof window !== 'undefined' && window.ShowduinoMosfetAuthoring?.migrateParams) {
          clip.params = window.ShowduinoMosfetAuthoring.migrateParams(base);
        } else {
          base.safeOff = true;
          if (String(base.mode || '').toLowerCase() === 'pwm') base.mode = 'hold';
          clip.params = base;
        }
        if (clip.routing) {
          const id = window.ShowduinoMosfetAuthoring?.canonicalNodeId?.(clip.routing.nodeId);
          if (id) clip.routing.nodeId = id;
        }
      }
      if (clip.type === 'audio') clip.params = { ...SHDOModel._defaultParams('audio'), ...clip.params };
      // AUD-H09: lamp clips get lamp defaults (IGNITE, brightness 80). Legacy
      // lighting/fx clips keep their own params: the deploy compiler validates
      // the effect token against the firmware lamp table and refuses unknown
      // tokens (e.g. the old fx default 'custom') instead of silently
      // rewriting them.
      if (clip.type === 'lamp') clip.params = { ...SHDOModel._defaultParams('lamp'), ...clip.params };
      if (['dmx', 'lighting', 'prop'].includes(clip.type)) {
        clip.legacy = true;
        clip.params.legacy = true;
      }
    });

    return project;
  }
}

window.SHDOModel = SHDOModel;

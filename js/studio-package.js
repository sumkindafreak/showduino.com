/* Showduino Studio V4 — canonical SHDO v2 interchange package. */
(function () {
  'use strict';

  const FORMAT_NAME = 'showduino-production';
  const FORMAT_VERSION = 2;
  const SCHEMA_NAME = 'showduino-production-v2';

  const ARCHITECTURE = Object.freeze({
    version: 1,
    creator: 'showduino-studio',
    runtimeAuthority: 'esp32-p4-show-engine',
    operator: 'esp32-s3-director',
    transport: 'esp32-s3-comms-controller',
    nodeAddressing: 'logical-device-id'
  });

  const SAFETY = Object.freeze({
    runtimeAuthority: 'esp32-p4-show-engine',
    policy: 'firmware-authoritative',
    emergency: Object.freeze({
      stopTimeline: true,
      pixelOverride: 'all-white',
      requiresManualClear: true,
      autoResume: false,
      productionCannotDisable: true
    })
  });

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  // Round-2 cue failure policy (js/showduino-cue-policy.js mirrors
  // firmware protocol/showduino_cue_policy.h). The fallback table is
  // used only when the policy script is not loaded; it mirrors the
  // firmware defaults exactly.
  function cuePolicy() {
    return (typeof window !== 'undefined' && window.ShowduinoCuePolicy) || null;
  }

  function defaultCueClass(type, route) {
    const policy = cuePolicy();
    if (policy?.classifyClipType) return policy.classifyClipType(type, route);
    const clipType = String(type || '').toLowerCase();
    if (clipType === 'mosfet') return 'safety-critical';
    if (clipType === 'pixel') return route === 'estop-node-pixels' ? 'safety-critical' : 'decorative';
    if (clipType === 'audio') return route === 'p4-ambience' ? 'decorative' : 'production-critical';
    if (clipType === 'lamp' || clipType === 'lighting' || clipType === 'fx') return 'production-critical';
    if (clipType === 'test' || clipType === 'log') return 'decorative';
    return 'production-critical';
  }

  function parseCueClass(text) {
    const policy = cuePolicy();
    if (policy?.parseClass) return policy.parseClass(text);
    const value = String(text || '').trim().toLowerCase();
    if (value === 'decorative' || value === 'deco') return 'decorative';
    if (value === 'production-critical' || value === 'production' || value === 'critical') return 'production-critical';
    if (value === 'safety-critical' || value === 'safety') return 'safety-critical';
    return null;
  }

  function cueClassDeclarationAllowed(declared, def) {
    const policy = cuePolicy();
    if (policy?.declarationAllowed) return policy.declarationAllowed(declared, def);
    return !(def === 'safety-critical' && declared !== 'safety-critical');
  }

  function slug(value, fallback = 'item') {
    const text = String(value || '').trim().toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return text || fallback;
  }

  function int(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.round(number)) : fallback;
  }

  function typeColor(type) {
    return ({
      audio: '#68d8ff', fx: '#bb86ff', relay: '#ffad5c', mosfet: '#ffc857',
      pixel: '#00ffc8', trigger: '#ff6f82', lamp: '#d7cc58', lighting: '#d7cc58',
      dmx: '#ff4b86', prop: '#5fcf7b'
    })[type] || '#888888';
  }

  function deviceTypeForClip(clip) {
    const node = String(clip?.routing?.nodeId || '').trim();
    const nodeLower = node.toLowerCase();
    const pixels = window.ShowduinoPixelAuthoring;
    switch (clip?.type) {
      case 'audio': return (clip?.routing?.route === 'p4-ambience' || nodeLower === 'p4' || nodeLower === 'p4-ambience') ? 'p4-ambience' : 'audio-node';
      case 'mosfet': return 'mosfet-node';
      case 'trigger': return 'input-node';
      case 'pixel':
        if (pixels?.typeForNodeId) return pixels.typeForNodeId(node);
        if (nodeLower === 'p4' || nodeLower === 'p4-local' || nodeLower.includes('show-pixel')) return 'p4-pixel-line';
        if (nodeLower === 'audio-node' || (nodeLower.includes('audio') && nodeLower.includes('pixel')) || nodeLower === 'gpio22') {
          return 'audio-node-pixels';
        }
        if (/^estop-[0-9]{1,4}$/i.test(node) || (nodeLower.startsWith('estop-') && nodeLower.endsWith('-pixels'))) {
          return 'estop-node-pixels';
        }
        return 'pixel-node';
      case 'lighting': return 'lamp';
      // AUD-H09: lamp, lighting and fx are all compiled by the firmware lamp
      // compiler (shdoCompileLamp), so they share the lamp device type. The
      // old 'lantern-node' / 'custom' mappings could never produce a device
      // whose binding route is lamp-node.
      case 'lamp': return 'lamp';
      case 'fx': return 'lamp';
      case 'video': return 'projection';
      default: return 'custom';
    }
  }

  function bindingRouteForClip(clip) {
    const node = String(clip?.routing?.nodeId || '').trim();
    const nodeLower = node.toLowerCase();
    const pixels = window.ShowduinoPixelAuthoring;
    switch (clip?.type) {
      case 'audio': return (clip?.routing?.route === 'p4-ambience' || nodeLower === 'p4' || nodeLower === 'p4-ambience') ? 'p4-ambience' : 'audio-node';
      case 'mosfet': return 'mosfet-node';
      case 'trigger': return 'input-node';
      case 'pixel':
        if (pixels?.routeForNodeId) return pixels.routeForNodeId(node);
        if (nodeLower === 'p4' || nodeLower === 'p4-local' || nodeLower.includes('show-pixel')) return 'p4-show-pixels';
        if (nodeLower === 'audio-node' || (nodeLower.includes('audio') && nodeLower.includes('pixel')) || nodeLower === 'gpio22') {
          return 'audio-node-pixels';
        }
        if (/^estop-[0-9]{1,4}$/i.test(node) || (nodeLower.startsWith('estop-') && nodeLower.endsWith('-pixels'))) {
          return 'estop-node-pixels';
        }
        return 'pixel-node';
      case 'lighting': return 'lamp-node';
      // AUD-H09: see deviceTypeForClip — lamp, lighting and fx all compile
      // through the firmware lamp compiler, so they all bind to lamp-node.
      case 'lamp': return 'lamp-node';
      case 'fx': return 'lamp-node';
      case 'video': return 'projection';
      default: return 'unbound';
    }
  }

  function normaliseAssets(assets) {
    if (Array.isArray(assets)) return clone(assets);
    if (!assets || typeof assets !== 'object') return [];
    return Object.entries(assets).map(([id, value], index) => {
      if (typeof value === 'string') {
        return { id: id || `asset-${index + 1}`, name: value.split('/').pop() || value, type: 'data', path: value };
      }
      const item = value && typeof value === 'object' ? value : {};
      return {
        ...clone(item),
        id: String(item.id || id || `asset-${index + 1}`),
        name: String(item.name || item.label || item.path || id || `Asset ${index + 1}`),
        type: String(item.type || 'data'),
        path: String(item.path || item.file || item.url || '')
      };
    });
  }

  function ensurePackageMetadata(project) {
    if (!project || typeof project !== 'object') return project;
    if (window.SHDOModel?.migrate) window.SHDOModel.migrate(project);

    project.package = {
      format: FORMAT_NAME,
      version: FORMAT_VERSION,
      architecture: 'director-comms-p4-nodes',
      runtimeAuthority: 'esp32-p4-show-engine',
      ...(project.package && typeof project.package === 'object' ? project.package : {})
    };
    project.package.format = FORMAT_NAME;
    project.package.version = FORMAT_VERSION;
    project.package.architecture = 'director-comms-p4-nodes';
    project.package.runtimeAuthority = 'esp32-p4-show-engine';
    return project;
  }

  function deriveDevices(project, clips) {
    const devices = Array.isArray(project.devices) ? clone(project.devices) : [];
    const ids = new Set(devices.map((device) => String(device?.id || '')).filter(Boolean));
    const routeMap = new Map();

    devices.forEach((device) => {
      const binding = device?.binding || {};
      const node = String(binding.nodeId || '').trim().toLowerCase();
      const output = String(binding.outputLabel ?? binding.output ?? '').trim().toLowerCase();
      if (node) routeMap.set(`${device.type || ''}|${node}|${output}`, device.id);
    });

    const clipTargets = new Map();
    clips.forEach((clip) => {
      if (clip.targetDeviceId && ids.has(String(clip.targetDeviceId))) {
        clipTargets.set(clip.id, String(clip.targetDeviceId));
        return;
      }

      const nodeId = String(clip?.routing?.nodeId || '').trim();
      const outputRaw = String(clip?.routing?.output || '').trim();
      if (!nodeId) return;

      const type = deviceTypeForClip(clip);
      const key = `${type}|${nodeId.toLowerCase()}|${outputRaw.toLowerCase()}`;
      let deviceId = routeMap.get(key);
      if (!deviceId) {
        const pixels = window.ShowduinoPixelAuthoring;
        if (clip?.type === 'pixel' && pixels?.packageDeviceId) {
          deviceId = pixels.packageDeviceId(nodeId);
        }
        if (!deviceId) {
          const base = `device-${slug(nodeId)}-${slug(outputRaw || clip.type, clip.type || 'output')}`;
          deviceId = base;
          let suffix = 2;
          while (ids.has(deviceId)) deviceId = `${base}-${suffix++}`;
        } else if (ids.has(deviceId)) {
          let suffix = 2;
          const base = deviceId;
          while (ids.has(deviceId)) deviceId = `${base}-${suffix++}`;
        }

        const binding = { route: bindingRouteForClip(clip), nodeId };
        if (outputRaw) {
          if (/^\d+$/.test(outputRaw)) binding.output = Number(outputRaw);
          else binding.outputLabel = outputRaw;
        }
        if (binding.route === 'audio-node-pixels') {
          binding.nodeId = 'audio-node';
          binding.outputLabel = binding.outputLabel || 'gpio22';
          binding.parentNodeId = 'audio-node';
        }
        if (binding.route === 'estop-node-pixels') {
          const estopId = window.ShowduinoPixelAuthoring?.parseEstopLogicalId?.(nodeId) ||
            (String(nodeId).match(/^ESTOP-[0-9]{1,4}$/i) ? String(nodeId).toUpperCase() : nodeId);
          binding.nodeId = estopId;
          binding.outputLabel = binding.outputLabel || 'gpio2';
          binding.parentNodeId = estopId;
        }

        const metadata = { derivedFromLegacyRouting: true };
        if (binding.route === 'estop-node-pixels') {
          metadata.parentRole = 'EMERGENCY';
          metadata.pin = 2;
        }

        devices.push({
          id: deviceId,
          name: outputRaw ? `${binding.nodeId} · ${outputRaw}` : binding.nodeId,
          type,
          enabled: true,
          binding,
          capabilities: binding.route === 'estop-node-pixels' ? {
            segmentedPixels: true,
            maxPixels: 512,
            segments: 16
          } : {},
          metadata
        });
        ids.add(deviceId);
        routeMap.set(key, deviceId);
      }
      clipTargets.set(clip.id, deviceId);
    });

    return { devices, clipTargets };
  }

  function canonicalScenes(project, clipIds) {
    const scenes = Array.isArray(project.scenes) ? clone(project.scenes) : [];
    const valid = scenes.every((scene) => scene && typeof scene === 'object' && Array.isArray(scene.cues) &&
      scene.cues.every((cue) => cue && Array.isArray(cue.clipIds)));
    if (valid && scenes.length) {
      return scenes.map((scene, sceneIndex) => ({
        id: String(scene.id || `scene-${sceneIndex + 1}`),
        name: String(scene.name || `Scene ${sceneIndex + 1}`),
        description: String(scene.description || ''),
        order: Number.isFinite(Number(scene.order)) ? Math.max(0, Math.round(Number(scene.order))) : sceneIndex,
        cues: scene.cues.map((cue, cueIndex) => ({
          id: String(cue.id || `cue-${sceneIndex + 1}-${cueIndex + 1}`),
          name: String(cue.name || `Cue ${cueIndex + 1}`),
          trigger: String(cue.trigger || 'Timeline'),
          notes: String(cue.notes || ''),
          clipIds: (cue.clipIds || []).filter((id) => clipIds.has(String(id))).map(String)
        }))
      }));
    }

    if (!clipIds.size) return [];
    return [{
      id: 'scene-main-timeline',
      name: 'Main Timeline',
      description: 'Timeline authored in Showduino Studio V4.',
      order: 0,
      cues: [{
        id: 'cue-main-timeline',
        name: 'Timeline',
        trigger: 'Timeline',
        notes: '',
        clipIds: Array.from(clipIds)
      }]
    }];
  }

  function clipAssignments(scenes) {
    const map = new Map();
    scenes.forEach((scene) => {
      scene.cues.forEach((cue) => {
        cue.clipIds.forEach((clipId) => map.set(String(clipId), { sceneId: scene.id, cueId: cue.id }));
      });
    });
    return map;
  }

  function toShdo(input) {
    const source = ensurePackageMetadata(clone(input || {}));
    const now = new Date().toISOString();
    const sourceClips = Array.isArray(source.clips) ? source.clips : [];
    const { devices, clipTargets } = deriveDevices(source, sourceClips);
    const clipIds = new Set(sourceClips.map((clip) => String(clip.id)).filter(Boolean));
    const scenes = canonicalScenes(source, clipIds);
    const assignment = clipAssignments(scenes);

    // Every timeline clip must live in a canonical scene/cue. If imported scene data
    // omitted a clip, preserve it under an explicit imported-timeline cue.
    const orphanIds = Array.from(clipIds).filter((id) => !assignment.has(id));
    if (orphanIds.length) {
      const fallback = {
        id: 'scene-unassigned-timeline',
        name: 'Unassigned Timeline',
        description: 'Clips preserved by Studio because they were not assigned to an authored scene cue.',
        order: scenes.length,
        cues: [{ id: 'cue-unassigned-timeline', name: 'Unassigned Clips', trigger: 'Timeline', notes: '', clipIds: orphanIds }]
      };
      scenes.push(fallback);
      orphanIds.forEach((id) => assignment.set(id, { sceneId: fallback.id, cueId: fallback.cues[0].id }));
    }

    const tracks = (source.tracks || []).map((track, index) => {
      const targetIds = sourceClips
        .filter((clip) => clip.trackId === track.id)
        .map((clip) => clipTargets.get(clip.id))
        .filter(Boolean);
      const uniqueTargets = Array.from(new Set(targetIds));
      return {
        id: String(track.id),
        name: String(track.name || `${track.type || 'Mixed'} Track`),
        type: String(track.type || 'mixed'),
        enabled: track.muted !== true,
        locked: track.locked === true,
        order: Number.isFinite(Number(track.order)) ? Math.max(0, Math.round(Number(track.order))) : index,
        ...(uniqueTargets.length === 1 ? { targetDeviceId: uniqueTargets[0] } : {})
      };
    });

    const clips = sourceClips.map((clip) => {
      const place = assignment.get(String(clip.id)) || { sceneId: 'scene-main-timeline', cueId: 'cue-main-timeline' };
      const targetDeviceId = clipTargets.get(clip.id);
      const device = targetDeviceId ? devices.find((item) => item.id === targetDeviceId) : null;
      // Round-2 cue failure policy: the exported .shdo carries the
      // cue's class on both the clip and its action (the firmware
      // compiler accepts either). The route-aware default for the clip
      // type and binding route is the baseline. A declared class is
      // kept only when it differs from the route-blind type default:
      // createClip stamps the type default before any route is known,
      // so a pixel clip's 'decorative' is not an authored choice and
      // must not override the safety default of an ESTOP-node pixel
      // (which the firmware compiler would refuse as SAFETY_WEAKENED).
      // A genuinely authored declaration (upgrade, or a downgrade the
      // validator must see and refuse) is preserved as written.
      const routeBlindDefault = defaultCueClass(clip.type, '');
      const declaredCueClass = parseCueClass(clip.cueClass || clip.action?.cueClass);
      const cueClass = (declaredCueClass && declaredCueClass !== routeBlindDefault)
        ? declaredCueClass
        : defaultCueClass(clip.type, device?.binding?.route || '');
      return {
        id: String(clip.id),
        trackId: String(clip.trackId),
        sceneId: String(place.sceneId),
        cueId: String(place.cueId),
        name: String(clip.label || clip.type || 'Clip'),
        type: String(clip.type || 'custom'),
        startMs: int(clip.startMs),
        durationMs: int(clip.durationMs),
        enabled: clip.enabled !== false,
        cueClass,
        ...(targetDeviceId ? { targetDeviceId } : {}),
        ...(device ? { target: String(device.name) } : {}),
        action: {
          type: String(clip.type || 'custom'),
          label: String(clip.label || clip.type || 'Clip'),
          ...(targetDeviceId ? { targetDeviceId } : {}),
          ...(device ? { target: String(device.name) } : {}),
          delayMs: 0,
          durationMs: int(clip.durationMs),
          cueClass,
          value: clip.type === 'audio' ? String(clip.params?.file || '') : String(clip.label || ''),
          notes: String(clip.notes || ''),
          params: clone(clip.params && typeof clip.params === 'object' ? clip.params : {})
        }
      };
    });

    const markers = (source.markers || []).map((marker, index) => ({
      ...clone(marker),
      id: String(marker.id || `marker-${index + 1}`),
      name: String(marker.name || marker.label || `Marker ${index + 1}`),
      timeMs: int(marker.timeMs)
    }));

    return {
      schema: SCHEMA_NAME,
      project: {
        id: String(source.project?.id || ''),
        name: String(source.project?.name || 'Untitled Show'),
        description: String(source.project?.description || ''),
        version: '2.0.0',
        createdAt: String(source.project?.createdAt || now),
        updatedAt: String(source.project?.updatedAt || now),
        bpm: Number(source.project?.bpm) > 0 ? Number(source.project.bpm) : 120,
        duration: Math.max(1, int(source.project?.duration, 300000) || 300000)
      },
      architecture: { ...ARCHITECTURE },
      compatibility: {
        shdoMajor: 2,
        minimumStudioVersion: '2.0.0',
        minimumRuntimeProtocol: 1
      },
      devices,
      tracks,
      clips,
      markers,
      scenes,
      assets: normaliseAssets(source.assets),
      safety: clone(SAFETY),
      globalSettings: clone(source.globalSettings && typeof source.globalSettings === 'object' ? source.globalSettings : {}),
      config: {
        snapEnabled: source.config?.snapEnabled !== false,
        snapMs: Math.max(1, int(source.config?.snapMs, 1000) || 1000),
        gridEnabled: source.config?.gridEnabled !== false,
        zoom: Number(source.config?.zoom) > 0 ? Number(source.config.zoom) : 0.1
      },
      package: {
        format: FORMAT_NAME,
        version: FORMAT_VERSION,
        architecture: 'director-comms-p4-nodes',
        runtimeAuthority: 'esp32-p4-show-engine'
      },
      metadata: {
        ...(clone(source.metadata && typeof source.metadata === 'object' ? source.metadata : {})),
        studioModel: 'timeline-tracks-clips-logical-devices',
        authoringSource: 'showduino-studio-v4'
      }
    };
  }

  function validateShdo(document, { forRuntime = true } = {}) {
    const errors = [];
    if (!document || typeof document !== 'object') errors.push('Document is not an object.');
    if (document?.schema !== SCHEMA_NAME) errors.push(`Unsupported SHDO schema ${document?.schema || '(missing)'}.`);
    if (document?.package?.format !== FORMAT_NAME || Number(document?.package?.version) !== FORMAT_VERSION) errors.push('Unsupported Showduino package metadata.');
    if (document?.architecture?.runtimeAuthority !== ARCHITECTURE.runtimeAuthority) errors.push('Runtime authority must remain the ESP32-P4 Show Engine.');
    if (document?.architecture?.nodeAddressing !== 'logical-device-id') errors.push('SHDO v2 requires logical-device-id addressing.');
    if (document?.safety?.runtimeAuthority !== SAFETY.runtimeAuthority || document?.safety?.policy !== SAFETY.policy) errors.push('Safety authority/policy was changed.');
    if (document?.safety?.emergency?.stopTimeline !== true ||
        document?.safety?.emergency?.pixelOverride !== 'all-white' ||
        document?.safety?.emergency?.requiresManualClear !== true ||
        document?.safety?.emergency?.autoResume !== false ||
        document?.safety?.emergency?.productionCannotDisable !== true) errors.push('Emergency policy does not match the firmware-authoritative Showduino contract.');
    // AUD-M10: the firmware requires project.id + project.name and
    // validates the id charset (shdoIdOk: first char [a-z0-9], rest
    // [a-z0-9_-], under 48 chars — the firmware lowercases first, so
    // Studio mirrors that instead of refusing an uppercase id the P4
    // would accept). Studio used to pass a file the P4 refuses.
    const projectId = String(document?.project?.id || '');
    const projectName = String(document?.project?.name || '');
    if (!projectId || !projectName) errors.push('project.id and project.name are required.');
    else if (!/^[a-z0-9][a-z0-9_-]{0,46}$/.test(projectId.toLowerCase()))
      errors.push(`project.id "${projectId}" is not a valid production id (lowercase letters, digits, _ and -, under 48 characters).`);
    ['devices', 'tracks', 'clips', 'markers', 'scenes', 'assets'].forEach((field) => {
      if (!Array.isArray(document?.[field])) errors.push(`${field} must be an array.`);
    });
    const devices = new Map((Array.isArray(document?.devices) ? document.devices : []).map(d => [String(d?.id), d]));
    const supported = new Set(['audio', 'pixel', 'mosfet', 'lamp', 'lighting', 'fx', 'test', 'log']);
    for (const clip of forRuntime && Array.isArray(document?.clips) ? document.clips : []) {
      if (!clip || clip.enabled === false) continue;
      const type = String(clip.type || clip.action?.type || '').toLowerCase();
      const name = clip.name || clip.id || 'Unnamed clip';
      // AUD-M10: the firmware parser reads times as unsigned integers
      // (ShdoJson::u32) — a float or negative time fails the whole file
      // at the P4. Studio used to pass such a file; toShdo sanitises
      // times on export, but a hand-authored file is validated as-is.
      // Checked for every enabled clip, including raw-command clips.
      for (const key of ['startMs', 'durationMs']) {
        const value = clip[key];
        if (value !== undefined && (!Number.isInteger(value) || value < 0))
          errors.push(`${name}: ${key} must be a whole number of milliseconds (0 or more).`);
      }
      // AUD-M13: raw-command clips are validated by firmware — and, since
      // Studio deploy now compiles them too, by the same family check
      // here, so validation does not pass a clip deploy refuses.
      if (clip.command) {
        const raw = String(clip.command);
        const rawAmbience = raw.startsWith('AMBIENCE:PLAY:/showduino/audio/ambience/') ||
          raw.startsWith('AMBIENCE:LOOP:/showduino/audio/ambience/') ||
          raw.startsWith('AMBIENCE:STOP:/showduino/audio/ambience/') ||
          raw === 'AMBIENCE:STOP' || raw.startsWith('AMBIENCE:VOLUME:');
        const rawOk = raw.startsWith('PIXEL:') || raw.startsWith('AUDIO:NODE:') ||
          raw.startsWith('LAMP:') || raw.startsWith('MOSFET:NODE:') ||
          raw.startsWith('INTERNAL:') || rawAmbience;
        if (!rawOk) errors.push(`${name}: unsupported raw clip command "${raw}" (the P4 firmware refuses it).`);
        continue;
      }
      if (!supported.has(type)) errors.push(`${name}: ${type || 'unknown'} has no P4 compiler.`);
      // AUD-M22: a clip with no target device compiles nowhere — the P4
      // firmware refuses the whole production with SHDO_MISSING_DEVICE —
      // but Studio used to pass such a file. Require every device-bound
      // clip to name a device that exists in this document. (Log/test
      // clips need no device; raw-command clips are firmware-validated.)
      const deviceBound = new Set(['audio', 'pixel', 'mosfet', 'lamp', 'lighting', 'fx']);
      if (supported.has(type) && deviceBound.has(type)) {
        const targetId = String(clip.targetDeviceId || clip.action?.targetDeviceId || '');
        if (!targetId || !devices.has(targetId)) {
          errors.push(`${name}: no ${type} target device in this production (the P4 firmware refuses it with SHDO_MISSING_DEVICE).`);
        }
      }
      const params = clip.params || clip.action?.params || {};
      if (type === 'audio') {
        if (['fadeIn','fadeOut','pan'].some(k => Number(params[k] ?? 0) !== 0) ||
            Number(params.rate ?? 1) !== 1) errors.push(`${name}: fade/pan/rate are not supported by production playback. Clear legacy audio settings.`);
        if (params.volume !== undefined && (!Number.isInteger(params.volume) || params.volume < 0 || params.volume > 100))
          errors.push(`${name}: audio volume must be an integer from 0 to 100.`);
        // AUD-M18: audio is addressed by filename only — there are no track
        // numbers — and the cue must fit the 63-char P4 command, so a
        // filename longer than 47 chars (audio-node) can never play. The
        // file rule used to be checked only at deploy; a hand-authored file
        // with a bad name passed validation and failed at the P4 instead.
        const file = String(params.file || params.asset || clip.action?.value || '');
        const audioDevice = devices.get(String(clip.targetDeviceId || clip.action?.targetDeviceId || ''));
        const audioRoute = audioDevice?.binding?.route || '';
        const audioCheck = (typeof window !== 'undefined') ? window.ShowduinoAudioCheck : undefined;
        if (!file) {
          errors.push(`${name}: no audio file is selected.`);
        } else if (audioRoute !== 'p4-ambience' && audioCheck) {
          const rule = audioCheck.fileRule(file);
          if (!rule.ok) errors.push(`${name}: ${rule.reason}`);
        } else {
          // No audio-check module loaded, or an ambience clip (the
          // Audio Node file rule does not cover the ambience path):
          // enforce the firmware hard limits directly — no traversal,
          // and the wire command must fit 63 chars.
          if (file.includes('..')) errors.push(`${name}: audio path may not contain '..'.`);
          const wire = audioRoute === 'p4-ambience'
            ? `AMBIENCE:PLAY:${file.startsWith('/') ? file : '/showduino/audio/ambience/' + file}`
            : `AUDIO:NODE:PLAY:${file}`;
          if (wire.length > 63) {
            errors.push(`${name}: audio file "${file}" makes the ${audioRoute === 'p4-ambience' ? 'AMBIENCE:PLAY' : 'AUDIO:NODE:PLAY'} command ${wire.length} characters; the P4 limit is 63. Use a shorter name.`);
          }
        }
      }

      if (['lamp', 'lighting', 'fx'].includes(type)) {
        const device = devices.get(String(clip.targetDeviceId || clip.action?.targetDeviceId || ''));
        if (device?.binding?.route !== 'lamp-node') errors.push(`${name}: requires a lamp-node binding.`);
      }

      // Round-2 cue failure policy: an unknown cueClass is refused, and
      // a safety default may never be downgraded (a MOSFET or ESTOP-pixel
      // cue relabelled decorative would dodge the fail-safe). Upgrades
      // are allowed. The firmware compiler enforces the same rule, so a
      // hand-edited .shdo cannot slip past Studio either.
      const rawCueClass = clip.cueClass || clip.action?.cueClass;
      if (rawCueClass !== undefined && rawCueClass !== null && String(rawCueClass).trim() !== '') {
        const declared = parseCueClass(rawCueClass);
        if (!declared) {
          errors.push(`${name}: unknown cueClass "${rawCueClass}". Use decorative, production-critical or safety-critical.`);
        } else {
          const device = devices.get(String(clip.targetDeviceId || clip.action?.targetDeviceId || ''));
          const def = defaultCueClass(type, device?.binding?.route || '');
          if (!cueClassDeclarationAllowed(declared, def)) {
            errors.push(`${name}: cueClass "${declared}" downgrades a safety-critical cue. Safety cues must stay safety-critical.`);
          }
        }
      }
    }
    return { valid: errors.length === 0, errors };
  }

  function fromShdo(document) {
    if (!document || typeof document !== 'object') throw new Error('This is not a valid Showduino project file.');
    if (document.schema !== SCHEMA_NAME) return ensurePackageMetadata(clone(document));

    const validation = validateShdo(document, { forRuntime: false });
    if (!validation.valid) throw new Error(validation.errors[0]);
    const devices = Array.isArray(document.devices) ? clone(document.devices) : [];
    const deviceById = new Map(devices.map((device) => [String(device.id), device]));

    const tracks = (document.tracks || []).map((track, index) => ({
      id: String(track.id),
      type: String(track.type || 'mixed'),
      name: String(track.name || `${track.type || 'Mixed'} Track`),
      muted: track.enabled === false,
      visible: true,
      locked: track.locked === true,
      color: typeColor(track.type),
      order: Number.isFinite(Number(track.order)) ? Number(track.order) : index,
      ...(track.targetDeviceId ? { targetDeviceId: String(track.targetDeviceId) } : {})
    }));

    const clips = (document.clips || []).map((clip) => {
      const targetDeviceId = clip.action?.targetDeviceId || clip.targetDeviceId || '';
      const device = targetDeviceId ? deviceById.get(String(targetDeviceId)) : null;
      const binding = device?.binding || {};
      const output = binding.outputLabel ?? binding.output ?? '';
      return {
        id: String(clip.id),
        trackId: String(clip.trackId),
        type: String(clip.action?.type || clip.type || 'custom'),
        startMs: int(clip.startMs),
        durationMs: int(clip.durationMs),
        label: String(clip.action?.label || clip.name || clip.type || 'Clip'),
        color: typeColor(clip.action?.type || clip.type),
        enabled: clip.enabled !== false,
        // Round-2 cue failure policy: keep a declared class on import
        // (clip or action); migration fills the default when absent.
        ...(clip.cueClass || clip.action?.cueClass
          ? { cueClass: String(clip.cueClass || clip.action.cueClass) }
          : {}),
        targetDeviceId: targetDeviceId ? String(targetDeviceId) : '',
        routing: {
          nodeId: String(binding.nodeId || ''),
          output: String(output),
          route: String(binding.route || '')
        },
        params: clone(clip.action?.params && typeof clip.action.params === 'object' ? clip.action.params : {}),
        notes: String(clip.action?.notes || '')
      };
    });

    const markers = (document.markers || []).map((marker) => ({
      ...clone(marker),
      id: String(marker.id),
      label: String(marker.name || marker.label || 'Marker'),
      timeMs: int(marker.timeMs)
    }));

    const internal = {
      project: clone(document.project),
      architecture: clone(document.architecture),
      devices,
      tracks,
      clips,
      markers,
      scenes: clone(document.scenes || []),
      assets: clone(document.assets || []),
      globalSettings: clone(document.globalSettings || {}),
      config: clone(document.config || {}),
      metadata: {
        ...(clone(document.metadata || {})),
        importedSchema: SCHEMA_NAME
      },
      package: clone(document.package)
    };
    return ensurePackageMetadata(internal);
  }

  function describe(project) {
    const safe = toShdo(project || {});
    return {
      format: safe.package.format,
      version: safe.package.version,
      architecture: safe.package.architecture,
      runtimeAuthority: safe.package.runtimeAuthority,
      name: safe.project?.name || 'Untitled Show',
      devices: safe.devices.length,
      tracks: safe.tracks.length,
      clips: safe.clips.length,
      pixelClips: safe.clips.filter((clip) => clip.type === 'pixel').length,
      routedClips: safe.clips.filter((clip) => Boolean(clip.targetDeviceId)).length,
      scenes: safe.scenes.length
    };
  }

  window.ShowduinoPackage = Object.freeze({
    FORMAT_NAME,
    FORMAT_VERSION,
    SCHEMA_NAME,
    ARCHITECTURE,
    SAFETY,
    ensurePackageMetadata,
    toShdo,
    fromShdo,
    validateShdo,
    describe
  });
})();

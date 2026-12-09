/* global ShowduinoSupabase */
(function () {
  'use strict';

  const PROJECT_INDEX_KEY = 'showduino_local_projects';
  const PROJECT_DATA_PREFIX = 'showduino_project_';
  const ACTIVE_PROJECT_KEY = 'showduino_active_project_id';
  // W10: revision is bumped on every local persist. A stored revision newer
  // than the in-memory one means another tab saved first — autosave must not
  // clobber it. W14: wipe flag + autosave pause.
  const WIPE_PENDING_KEY = 'showduino_wipe_pending';
  let autosavePaused = false;
  let autosaveBackoffUntil = 0;

  let currentUser = null;
  let pendingCloudOpenHandled = false;
  let lastAutosavePayload = '';
  let autosaveTimer = 0;

  // W32: one settings owner. Theme via body class; ONE autosave timer honouring
  // the stored interval (milliseconds, matching the Settings panel options
  // 10000/30000/60000/0). The timer calls autosaveCurrentProject('timer') —
  // the conflict-aware canonical autosave (W10/W13/W14) — never a second
  // save path. The app.js snapshot timer follows the same setting through
  // window._restartAppAutosave; the Timeline 30 s timer was retired (W32).
  // NOTE: no .theme-* rules exist in css/ yet, so the body class is stored
  // and set but currently has no visual effect — a theme-CSS follow-up.
  const ShowduinoSettings = (() => {
    const KEY = 'showduino_settings';
    const DEFAULTS = { theme: 'dark', autosave: '30000', snap: '1000', deployTarget: '' };
    function load() {
      try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; }
      catch { return { ...DEFAULTS }; }
    }
    function autosaveMs() {
      const ms = Number(load().autosave);
      return Number.isFinite(ms) && ms > 0 ? ms : 0;
    }
    function snapMs() { return Number(load().snap) || 1000; }
    function apply(settings) {
      document.body.classList.remove('theme-dark', 'theme-darker', 'theme-light');
      document.body.classList.add('theme-' + (settings.theme || 'dark'));
      // Push the snap to an already-constructed Timeline (timeline.js loads
      // before this file, so the constructor cannot see the setting yet).
      if (window.timelineEditor && typeof window.timelineEditor.setSnapMs === 'function') {
        window.timelineEditor.setSnapMs(Number(settings.snap) || 1000);
      }
      restartAutosave(settings);
    }
    function restartAutosave(settings) {
      if (autosaveTimer) { window.clearInterval(autosaveTimer); autosaveTimer = 0; }
      if (autosavePaused) return; // W10: a paused autosave stays paused until resumed.
      const ms = settings ? (Number(settings.autosave) || 0) : autosaveMs();
      if (!ms || ms <= 0) return; // '0' disables autosave
      autosaveTimer = window.setInterval(() => autosaveCurrentProject('timer'), ms);
      // The app.js snapshot timer follows the same setting (W32).
      if (window._restartAppAutosave) window._restartAppAutosave();
    }
    return { load, apply, snapMs, autosaveMs, restartAutosave };
  })();
  window.ShowduinoSettings = ShowduinoSettings;
  ShowduinoSettings.apply(ShowduinoSettings.load());

  function getState() { return window.state || null; }

  function cloudEnabled() {
    return Boolean(window.ShowduinoSupabase?.enabled());
  }

  function createProjectId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    // randomUUID() needs a secure context (it is missing on plain-HTTP LAN consoles).
    // getRandomValues() is available everywhere and gives a valid RFC 4122 v4 UUID,
    // which the cloud projects table requires.
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      const b = window.crypto.getRandomValues(new Uint8Array(16));
      b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
      const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    }
    return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }

  // True when a saved show on this device, or in the signed-in account's cloud
  // library, already uses this project ID. If the cloud list cannot be read, the
  // answer is "in use", so an import never risks overwriting a cloud show.
  function localProjectIdInUse(id) {
    const value = String(id || '');
    if (!value) return true;
    if (readProjectIndex().some((item) => String(item.id) === value)) return true;
    try { if (localStorage.getItem(`${PROJECT_DATA_PREFIX}${value}`)) return true; } catch (_) {}
    return false;
  }

  async function projectIdInUse(id) {
    const value = String(id || '');
    if (localProjectIdInUse(value)) return true;
    if (cloudEnabled() && currentUser && typeof window.ShowduinoSupabase.listProjects === 'function') {
      try {
        const cloud = await window.ShowduinoSupabase.listProjects();
        if ((cloud || []).some((item) => String(item.id) === value)) return true;
      } catch (_) {
        return true;
      }
    }
    return false;
  }

  function copyName(name) {
    const base = String(name || 'Untitled Show').replace(/\s+\(copy(?: \d+)?\)$/i, '').trim() || 'Untitled Show';
    const used = new Set(readProjectIndex().map((item) => String(item.name || '')));
    let candidate = `${base} (copy)`;
    for (let n = 2; used.has(candidate) && n < 100; n += 1) candidate = `${base} (copy ${n})`;
    return candidate.slice(0, 100);
  }

  const IMPORT_MAX_BYTES = 5 * 1048576;

  // W001: an imported file must look like a Showduino production before it may
  // replace the open project. validatePackage() alone accepts any object without
  // a "package" field as a legacy project. Stored local/cloud projects are not
  // affected: this check runs only for files the user chooses to import.
  function assertImportableShape(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('This is not a valid Showduino project file.');
    if (parsed.schema === window.ShowduinoPackage?.SCHEMA_NAME) return;
    if (parsed.package && typeof parsed.package === 'object') return;
    const legacy = parsed.project && typeof parsed.project === 'object' && Array.isArray(parsed.tracks) && Array.isArray(parsed.clips);
    if (!legacy) throw new Error('This file is not a Showduino production (.shdo). Nothing was changed.');
  }

  // W002: identifiers end up in CSS selectors, data attributes and element IDs.
  // Studio generates UUIDs and node IDs such as LED-01 or p4-local; anything with
  // quotes, spaces or markup is refused so an ID can never break out of an attribute.
  const SAFE_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
  function assertSafeIdentifiers(value, key, depth) {
    if (depth > 64) throw new Error('This file is nested too deeply to be a Showduino production.');
    if (Array.isArray(value)) {
      const idList = /Ids$/.test(key || '');
      value.forEach((item) => {
        if (idList && typeof item === 'string' && !SAFE_ID.test(item)) throw new Error('This file contains an unsafe identifier. Nothing was changed.');
        assertSafeIdentifiers(item, idList ? '' : key, depth + 1);
      });
      return;
    }
    if (!value || typeof value !== 'object') return;
    Object.keys(value).forEach((k) => {
      const v = value[k];
      if ((k === 'id' || /Id$/.test(k)) && typeof v === 'string' && v !== '' && !SAFE_ID.test(v)) {
        throw new Error('This file contains an unsafe identifier. Nothing was changed.');
      }
      assertSafeIdentifiers(v, k, depth + 1);
    });
  }

  function validatePackage(project) {
    if (!project || typeof project !== 'object') throw new Error('This is not a valid Showduino project file.');

    if (project.schema === window.ShowduinoPackage?.SCHEMA_NAME) {
      const result = window.ShowduinoPackage.validateShdo(project, { forRuntime: false });
      if (!result.valid) throw new Error(result.errors[0] || 'Invalid SHDO v2 production.');
      return true;
    }

    if (!project.package) return true;
    const expectedFormat = window.ShowduinoPackage?.FORMAT_NAME || 'showduino-production';
    const supportedVersion = window.ShowduinoPackage?.FORMAT_VERSION || 1;
    if (project.package.format && project.package.format !== expectedFormat) throw new Error(`Unsupported project format: ${project.package.format}`);
    const version = Number(project.package.version || 1);
    if (!Number.isFinite(version) || version < 1) throw new Error('The .shdo file has an invalid format version.');
    if (version > supportedVersion) throw new Error(`This show was created by a newer Showduino Studio (file version ${version}).`);
    return true;
  }

  function normaliseProject(project) {
    validatePackage(project || {});
    const now = new Date().toISOString();
    let safeProject = project && typeof project === 'object' ? project : {};

    if (safeProject.schema === window.ShowduinoPackage?.SCHEMA_NAME && window.ShowduinoPackage?.fromShdo) {
      safeProject = window.ShowduinoPackage.fromShdo(safeProject);
    }

    const metadata = safeProject.project && typeof safeProject.project === 'object' ? safeProject.project : {};
    const normalised = {
      ...safeProject,
      project: {
        id: metadata.id || createProjectId(),
        name: metadata.name || 'Untitled Show',
        description: metadata.description || '',
        version: metadata.version || '2.0.0',
        createdAt: metadata.createdAt || now,
        updatedAt: metadata.updatedAt || now,
        bpm: Number(metadata.bpm) > 0 ? Number(metadata.bpm) : 120,
        duration: Number(metadata.duration) > 0 ? Math.round(Number(metadata.duration)) : 300000,
        ...metadata
      },
      devices: Array.isArray(safeProject.devices) ? safeProject.devices : [],
      scenes: Array.isArray(safeProject.scenes) ? safeProject.scenes : [],
      tracks: Array.isArray(safeProject.tracks) ? safeProject.tracks : [],
      clips: Array.isArray(safeProject.clips) ? safeProject.clips : [],
      markers: Array.isArray(safeProject.markers) ? safeProject.markers : [],
      globalSettings: safeProject.globalSettings && typeof safeProject.globalSettings === 'object' ? safeProject.globalSettings : {},
      assets: Array.isArray(safeProject.assets) ? safeProject.assets : [],
      metadata: safeProject.metadata && typeof safeProject.metadata === 'object' ? safeProject.metadata : {}
    };
    // W10: every project carries a revision (0 for legacy saves that lack one).
    normalised.project.revision = Number.isFinite(Number(normalised.project.revision))
      ? Math.max(0, Math.floor(Number(normalised.project.revision))) : 0;
    normalised.project.updatedAt = normalised.project.updatedAt || now;
    if (window.ShowduinoPackage) window.ShowduinoPackage.ensurePackageMetadata(normalised);
    else normalised.package = { format: 'showduino-production', version: 1 };
    return normalised;
  }

  function readProjectIndex() {
    try {
      const parsed = JSON.parse(localStorage.getItem(PROJECT_INDEX_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      console.warn('[Studio Projects] Invalid local project index', error);
      return [];
    }
  }

  function writeProjectIndex(index) {
    localStorage.setItem(PROJECT_INDEX_KEY, JSON.stringify(index));
  }

  function rememberActiveProject(project) {
    const id = String(project?.project?.id || '').trim();
    if (id) localStorage.setItem(ACTIVE_PROJECT_KEY, id);
  }

  function updateProjectIndex(project) {
    const index = readProjectIndex().filter((item) => item.id !== project.project.id);
    index.unshift({
      id: project.project.id,
      name: project.project.name,
      updatedAt: project.project.updatedAt,
      createdAt: project.project.createdAt,
      storage: currentUser ? 'local+cloud' : 'local',
      packageVersion: project.package?.version || 1
    });
    writeProjectIndex(index.slice(0, 100));
  }

  function updateStudioTitle(project) {
    const title = document.querySelector('.show-name');
    if (title) title.textContent = project.project.name;
    document.title = `${project.project.name} | Showduino Studio`;
  }

  function notify(message, level) {
    if (typeof window.studioLog === 'function') window.studioLog(message, level || 'INFO');
    else console.log(`[Studio Projects] ${message}`);
  }

  function ensureProject() {
    const state = getState();
    if (!state) throw new Error('Studio is still starting.');
    state.project = normaliseProject(state.project);
    updateStudioTitle(state.project);
    return state.project;
  }

  // W13: quota-aware local writes. Prune old autosave/snapshot keys BEFORE
  // writing (the old code pruned only after a write that can throw), and on
  // failure report loudly instead of swallowing the error.
  function pruneAutosaveKeys() {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('autosave_') || key === 'showduino_current_project')) keys.push(key);
      }
      // Keep the newest 19 snapshots; the pending write is the 20th.
      keys.sort().reverse();
      keys.slice(19).forEach((key) => { try { localStorage.removeItem(key); } catch (_) {} });
    } catch (_) {}
  }

  function reportSaveFailure(error) {
    const message = `Could not save this show on this device (${error?.name || 'storage error'}). ` +
      'Free space or export a .shdo backup — edits are NOT being saved.';
    const stateEl = document.getElementById('studio-save-state');
    if (stateEl) { stateEl.textContent = 'Save failed — storage full'; stateEl.setAttribute('data-save-state', 'error'); }
    notify(message, 'ERR');
    window.dispatchEvent(new CustomEvent('showduino:project-save-failed', {
      detail: { error: String(error?.message || error) }
    }));
    autosaveBackoffUntil = Date.now() + 30000;
  }

  function writeLocalWithQuota(key, payload) {
    pruneAutosaveKeys();
    try {
      localStorage.setItem(key, payload);
      return true;
    } catch (error) {
      if (error?.name === 'QuotaExceededError' || error?.code === 22) {
        // One more attempt after an aggressive prune, then report.
        try {
          const keys = [];
          for (let i = 0; i < localStorage.length; i += 1) {
            const k = localStorage.key(i);
            if (k && k.startsWith('autosave_')) keys.push(k);
          }
          keys.forEach((k) => { try { localStorage.removeItem(k); } catch (_) {} });
          localStorage.setItem(key, payload);
          return true;
        } catch (retryError) { reportSaveFailure(retryError); return false; }
      }
      reportSaveFailure(error);
      return false;
    }
  }

  function persistLocal(project, touchUpdatedAt = true) {
    if (!project?.project?.id) return null;
    // W10: the revision is the conflict signal. It is bumped on every persist
    // (local or cloud-bound) so a newer stored copy is always detectable.
    project.project.revision = (Number(project.project.revision) || 0) + 1;
    if (touchUpdatedAt) project.project.updatedAt = new Date().toISOString();
    const payload = JSON.stringify(project);
    // W13: quota-aware write. A failed write no longer throws out of
    // persistLocal() into a Timeline edit handler.
    if (!writeLocalWithQuota(`${PROJECT_DATA_PREFIX}${project.project.id}`, payload)) return null;
    try { rememberActiveProject(project); } catch (error) { reportSaveFailure(error); return null; }
    try { updateProjectIndex(project); } catch (error) { reportSaveFailure(error); return null; }
    lastAutosavePayload = payload;
    return project;
  }

  // W10: read the stored revision of a project without touching the index.
  function readStoredRevision(projectId) {
    try {
      const raw = localStorage.getItem(`${PROJECT_DATA_PREFIX}${projectId}`);
      if (!raw) return null;
      const stored = JSON.parse(raw);
      const revision = Number(stored?.project?.revision);
      return Number.isFinite(revision) ? revision : 0;
    } catch (_) { return null; }
  }

  function setSaveState(text, state) {
    const el = document.getElementById('studio-save-state');
    if (el) { el.textContent = text; el.setAttribute('data-save-state', state); }
  }

  // W10: another tab saved a newer revision. Pause autosave, tell the user,
  // and offer the three-way choice. Nothing is overwritten from here.
  function reportSaveConflict(project, storedRevision) {
    const mine = Number(project?.project?.revision) || 0;
    setSaveState('Save conflict — another tab has a newer copy', 'conflict');
    notify(`Save conflict: another tab saved revision ${storedRevision} (this tab has ${mine}). Autosave is paused.`, 'ERR');
    window.dispatchEvent(new CustomEvent('showduino:project-conflict', {
      detail: { projectId: project.project.id, mine, theirs: storedRevision }
    }));
    const choice = window.confirm(
      'Another tab saved a newer copy of this show.\n\n' +
      'OK = Load their copy (your edits in this tab stay in memory; use "Save as copy" from Projects if you need them).\n' +
      'Cancel = Keep editing here (autosave stays paused until you save).');
    if (choice) {
      loadLocalProject(project.project.id);
      resumeAutosave();
    }
    // Cancel: the user keeps editing; autosave stays paused. They can resume
    // by saving explicitly (saveCurrentProject forces a new revision) or by
    // choosing "Save as copy" (importProject copy path) from the Projects panel.
  }

  function pauseAutosave() {
    autosavePaused = true;
    if (autosaveTimer) { window.clearInterval(autosaveTimer); autosaveTimer = 0; }
  }

  function resumeAutosave() {
    autosavePaused = false;
    ShowduinoSettings.restartAutosave();
  }

  function autosaveCurrentProject(reason = 'timer') {
    const state = getState();
    const project = state?.project;
    if (!project?.project?.id) return false;
    // W10 (minimum fix): never let the 1.5 s autosave write over a newer
    // stored copy. W14: honour the pause and the wipe flag.
    if (autosavePaused || sessionStorage.getItem(WIPE_PENDING_KEY)) return false;
    if (Date.now() < autosaveBackoffUntil) return false;
    const storedRevision = readStoredRevision(project.project.id);
    if (storedRevision !== null && storedRevision > (Number(project.project.revision) || 0)) {
      pauseAutosave();
      reportSaveConflict(project, storedRevision);
      return false;
    }

    try {
      const currentPayload = JSON.stringify(project);
      if (currentPayload === lastAutosavePayload) return false;
      persistLocal(project, true);
      autosaveBackoffUntil = 0;
      setSaveState('Saved', 'saved');
      updateStudioTitle(project);
      window.dispatchEvent(new CustomEvent('showduino:project-autosaved', {
        detail: { project, reason }
      }));
      return true;
    } catch (error) {
      // W13: surface the failure in the header Save button state (via
      // reportSaveFailure), not only the console. Backoff is set there.
      reportSaveFailure(error);
      return false;
    }
  }

  function restoreLastLocalProject() {
    const state = getState();
    if (!state) return null;

    // An already-active authored show takes precedence over stale local data.
    // This includes shows generated by the First Show wizard in this session.
    if (state.project?.project?.id && Array.isArray(state.project.clips) && state.project.clips.length) {
      return state.project;
    }

    const activeId = String(localStorage.getItem(ACTIVE_PROJECT_KEY) || '').trim();
    const candidates = [activeId, ...readProjectIndex().map((item) => String(item.id || '').trim())]
      .filter((id, index, all) => id && all.indexOf(id) === index);

    for (const projectId of candidates) {
      try {
        const raw = localStorage.getItem(`${PROJECT_DATA_PREFIX}${projectId}`);
        if (!raw) continue;
        const project = normaliseProject(JSON.parse(raw));
        state.project = project;
        rememberActiveProject(project);
        updateProjectIndex(project);
        updateStudioTitle(project);
        lastAutosavePayload = JSON.stringify(project);
        notify(`Resumed your last show: ${project.project.name}`, 'INFO');
        window.dispatchEvent(new CustomEvent('showduino:project-restored', { detail: { project } }));
        return project;
      } catch (error) {
        console.warn(`[Studio Projects] Could not resume ${projectId}`, error);
      }
    }

    return null;
  }

  // W14: delete a local show without autosave resurrecting it.
  async function deleteLocalProject(projectId, options) {
    const id = String(projectId || '').trim();
    if (!id) throw new Error('No project selected.');
    const state = getState();
    const isOpen = state?.project?.project?.id === id;
    if (isOpen && !options?.force) {
      throw new Error('This show is open. Close it or open another show before deleting it.');
    }
    if (isOpen) {
      // Pause autosave and replace the open show BEFORE removing any keys,
      // or the 1.5 s autosave re-creates the key, index entry and active id.
      pauseAutosave();
      state.project = normaliseProject({});
      persistLocal(state.project, false);
      updateStudioTitle(state.project);
    }
    try { localStorage.removeItem(`${PROJECT_DATA_PREFIX}${id}`); } catch (_) {}
    writeProjectIndex(readProjectIndex().filter((item) => String(item.id) !== id));
    try {
      if (String(localStorage.getItem(ACTIVE_PROJECT_KEY) || '').trim() === id) {
        localStorage.removeItem(ACTIVE_PROJECT_KEY);
      }
    } catch (_) {}
    // W14: offer the cloud delete (Supabase deleteProject() existed with no
    // Studio caller). The caller confirms with the user first.
    if (options?.cloud && cloudEnabled() && currentUser &&
        typeof window.ShowduinoSupabase.deleteProject === 'function' &&
        window.confirm('Also delete the cloud copy of this show?')) {
      await window.ShowduinoSupabase.deleteProject(id);
    }
    if (isOpen) resumeAutosave();
    notify(`Deleted show: ${id}`, 'INFO');
    window.dispatchEvent(new CustomEvent('showduino:project-deleted', { detail: { projectId: id } }));
    return true;
  }

  async function saveCurrentProject(options) {
    const settings = { cloud: true, ...options };
    const project = ensureProject();
    persistLocal(project, true);
    updateStudioTitle(project);
    notify(`Saved on this device: ${project.project.name}`, 'INFO');

    let cloudSaved = false;
    if (settings.cloud && cloudEnabled() && currentUser) {
      await window.ShowduinoSupabase.saveProject(project);
      cloudSaved = true;
      updateProjectIndex(project);
      notify(`Saved to your Showduino cloud: ${project.project.name}`, 'NET');
    }

    window.dispatchEvent(new CustomEvent('showduino:project-saved', { detail: { project, cloud: cloudSaved } }));
    return project;
  }

  function loadLocalProject(projectId) {
    const state = getState();
    if (!state) throw new Error('Studio is still starting.');
    const raw = localStorage.getItem(`${PROJECT_DATA_PREFIX}${projectId}`);
    if (!raw) throw new Error('The local project could not be found.');
    const project = normaliseProject(JSON.parse(raw));
    state.project = project;
    rememberActiveProject(project);
    updateProjectIndex(project);
    updateStudioTitle(project);
    lastAutosavePayload = JSON.stringify(project);
    notify(`Loaded from this device: ${project.project.name}`, 'INFO');
    if (window.timelineEditor && typeof window.timelineEditor.init === 'function') window.timelineEditor.init();
    window.dispatchEvent(new CustomEvent('showduino:project-restored', { detail: { project } }));
    return project;
  }

  async function loadCloudProject(projectId) {
    if (!cloudEnabled() || !currentUser) throw new Error('Sign in before loading a cloud show.');
    const state = getState();
    const project = await window.ShowduinoSupabase.loadProject(projectId);
    if (!project) throw new Error('The cloud project could not be found.');
    state.project = normaliseProject(project);
    await saveCurrentProject({ cloud: false });
    notify(`Loaded from your Showduino cloud: ${state.project.project.name}`, 'NET');
    if (window.timelineEditor && typeof window.timelineEditor.init === 'function') window.timelineEditor.init();
    return state.project;
  }

  async function openRequestedCloudProject() {
    if (pendingCloudOpenHandled || !currentUser) return;
    const id = sessionStorage.getItem('showduino_open_cloud_project');
    if (!id) return;
    pendingCloudOpenHandled = true;
    sessionStorage.removeItem('showduino_open_cloud_project');
    try { await loadCloudProject(id); }
    catch (error) { notify(`Could not open cloud show: ${error.message}`, 'ERR'); }
  }

  function renameCurrentProject() {
    const project = ensureProject();
    const requestedName = window.prompt('Show name:', project.project.name);
    if (!requestedName || !requestedName.trim()) return;
    project.project.name = requestedName.trim().slice(0, 100);
    project.project.updatedAt = new Date().toISOString();
    updateStudioTitle(project);
    saveCurrentProject().catch((error) => notify(error.message, 'ERR'));
  }

  function exportCurrentProject() {
    const project = ensureProject();
    autosaveCurrentProject('export');
    const shdoDocument = window.ShowduinoPackage?.toShdo ? window.ShowduinoPackage.toShdo(project) : project;
    if (window.ShowduinoPackage?.validateShdo && shdoDocument.schema === window.ShowduinoPackage.SCHEMA_NAME) {
      const validation = window.ShowduinoPackage.validateShdo(shdoDocument);
      if (!validation.valid) throw new Error(validation.errors[0] || 'SHDO validation failed.');
    }

    // W005: spaced and readable when it fits the P4's 48 KB Persist to SD limit, compact
    // when that is what makes it fit; anything the P4 would refuse is said here.
    const limits = window.ShowduinoFirmwareLimits;
    const output = limits ? limits.serialise(shdoDocument) : { text: JSON.stringify(shdoDocument, null, 2), compact: false };
    if (limits && shdoDocument.schema === window.ShowduinoPackage?.SCHEMA_NAME) {
      const report = limits.inspect(shdoDocument);
      if (output.compact && !report.problems.some((p) => p.field === 'fileBytes')) {
        notify(`Exported without spacing so the file (${(report.fileBytes / 1024).toFixed(1)} KB) fits the P4's ${limits.LIMITS.fileBytes / 1024} KB limit.`, 'INFO');
      }
      report.problems.slice(0, 3).forEach((p) => notify(`The P4 will refuse this file: ${p.item}: ${p.detail}`, 'WARN'));
      if (report.problems.length > 3) notify(`…and ${report.problems.length - 3} more P4 compatibility problems. See Diagnostics.`, 'WARN');
    }
    const blob = new Blob([output.text], { type: 'application/vnd.showduino.production+json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${project.project.name.replace(/[^a-z0-9-_]+/gi, '_') || 'showduino-project'}.shdo`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    notify(`Exported canonical SHDO v2 production: ${project.project.name}`, 'INFO');
    return shdoDocument;
  }

  function importProject(file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('Choose a .shdo or JSON project file.'));
      // W001: a show file is small; refuse oversized input before reading it.
      if (Number(file.size) > IMPORT_MAX_BYTES) return reject(new Error(`Project import failed: the file is larger than ${Math.round(IMPORT_MAX_BYTES / 1048576)} MB.`));
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const state = getState();
          const parsed = JSON.parse(String(reader.result));
          assertImportableShape(parsed);
          assertSafeIdentifiers(parsed, '', 0);
          validatePackage(parsed);
          const imported = window.ShowduinoPackage?.fromShdo ? window.ShowduinoPackage.fromShdo(parsed) : parsed;
          const copy = normaliseProject(imported);
          // The project ID is also the P4 production ID: the Show Engine stores each
          // production in a folder named after it, so a re-imported show must keep its
          // ID or every round trip would add a duplicate production to the SD card.
          // Only when that ID is already used by a saved show here (or in this
          // account's cloud library) is the import made a renamed copy with a new ID,
          // so nothing saved is ever overwritten (W5-10).
          const sourceId = String(copy.project.id || '');
          const taken = await projectIdInUse(sourceId);
          if (taken) {
            // A fresh random UUID cannot match a cloud show, so only local saves
            // are checked here (an unreadable cloud list must not loop forever).
            let newId;
            do {
              newId = createProjectId();
            } while (newId === sourceId || localProjectIdInUse(newId));
            copy.project.id = newId;
            copy.project.createdAt = new Date().toISOString();
            copy.project.name = copyName(copy.project.name);
          }
          state.project = copy;
          await saveCurrentProject();
          // AUD-L05: the 5 MB import cap is a parsing guard, not a promise
          // the show can deploy — the P4 Persist to SD limit is 48 KB.
          // Say so at import time, with the size, instead of letting a
          // successful import imply the show will deploy.
          const deployLimits = window.ShowduinoFirmwareLimits;
          if (deployLimits && window.ShowduinoPackage?.toShdo) {
            const exported = window.ShowduinoPackage.toShdo(copy);
            const report = deployLimits.inspect(exported);
            if (report.problems.some((p) => p.field === 'fileBytes')) {
              notify(`Imported, but this show is ${(report.fileBytes / 1024).toFixed(1)} KB — over the P4's ${deployLimits.LIMITS.fileBytes / 1024} KB deploy limit. Trim or split it before deploying.`, 'WARN');
            }
          }
          notify(taken
            ? `Imported as a new copy: ${state.project.project.name}. A saved show already uses this file's ID, so it was kept unchanged.`
            : `Imported Showduino production: ${state.project.project.name}`, 'INFO');
          resolve(state.project);
        } catch (error) {
          reject(new Error(`Project import failed: ${error.message}`));
        }
      };
      reader.onerror = () => reject(new Error('The project file could not be read.'));
      reader.readAsText(file);
    });
  }

  function listLocalProjects() { return readProjectIndex(); }

  function initialiseAuth() {
    if (!cloudEnabled()) {
      currentUser = null;
      return;
    }
    window.ShowduinoSupabase.onAuthChanged(async (user) => {
      currentUser = user;
      window.dispatchEvent(new CustomEvent('showduino:auth-changed', { detail: { user } }));
      notify(user ? `Showduino account connected: ${user.email || 'signed in'}` : 'Using local project saving only', user ? 'NET' : 'INFO');
      if (user) await openRequestedCloudProject();
    });
  }

  // W10/W14: the beforeunload/pagehide handlers are named so the wipe path
  // can rely on the pause flag instead of deregistering listeners mid-unload.
  function handlePagehideAutosave() { autosaveCurrentProject('pagehide'); }
  function handleBeforeUnloadAutosave() { autosaveCurrentProject('beforeunload'); }

  function startAutosave() {
    ShowduinoSettings.restartAutosave();

    window.addEventListener('pagehide', handlePagehideAutosave);
    window.addEventListener('beforeunload', handleBeforeUnloadAutosave);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') autosaveCurrentProject('hidden');
    });
    // W10: another tab writing the open show's key re-checks the revision on
    // the next tick instead of yanking the project out from under the user.
    // (A tab's own writes do not fire 'storage' in that tab, so no loop.)
    window.addEventListener('storage', (event) => {
      if (!event.key || !event.key.startsWith(PROJECT_DATA_PREFIX)) return;
      const state = getState();
      const id = state?.project?.project?.id;
      if (!id || event.key !== `${PROJECT_DATA_PREFIX}${id}`) return;
      autosaveCurrentProject('storage-event');
    });
  }

  function initialise() {
    const saveButton = document.querySelector('.save-icon');
    if (saveButton) {
      saveButton.type = 'button';
      saveButton.title = 'Save this show';
      saveButton.setAttribute('aria-label', 'Save this show');
      saveButton.addEventListener('click', () => saveCurrentProject().catch((error) => notify(error.message, 'ERR')));
    }

    const name = document.querySelector('.show-name');
    if (name) {
      name.title = 'Click to rename this show';
      name.tabIndex = 0;
      name.addEventListener('click', renameCurrentProject);
      name.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') renameCurrentProject();
      });
    }

    // W14: a wipe requested by "Clear All Data" survives the reload. The flag
    // lives in sessionStorage (localStorage.clear() would erase it). Skip the
    // restore, clear the flag, and start from a fresh project.
    if (sessionStorage.getItem(WIPE_PENDING_KEY)) {
      sessionStorage.removeItem(WIPE_PENDING_KEY);
      try {
        const project = ensureProject();
        persistLocal(project, false);
      } catch (error) {
        console.warn('[Studio Projects]', error);
      }
      initialiseAuth();
      startAutosave();
      return;
    }
    migrateLegacyProjectKeysOnce();
    // Restore synchronously before the phone builder's DOMContentLoaded handler
    // runs, so returning to Studio immediately shows the last working show.
    const restored = restoreLastLocalProject();
    if (!restored) {
      try {
        const project = ensureProject();
        persistLocal(project, false);
      } catch (error) {
        console.warn('[Studio Projects]', error);
      }
    }

    initialiseAuth();
    startAutosave();
  }


  // W34: the ONE Ctrl+S handler. Silent save; rename is a separate explicit
  // action via the show-name control, never a prompt inside Ctrl+S.
  // The Timeline's own Ctrl+S branch was removed (js/timeline.js) so this
  // cannot double-save. The input/textarea/select guard mirrors the
  // Timeline dispatcher: Ctrl+S inside a text field must not hijack typing.
  if (!window.__showduinoCtrlSInstalled) {
    window.__showduinoCtrlSInstalled = true;
    document.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        if (event.target && (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA' || event.target.tagName === 'SELECT')) return;
        event.preventDefault();
        saveCurrentProject({ silent: true }).catch((error) => notify(error.message, 'ERR'));
      }
    });
  }

  // W36: one-time migration. The canonical families (showduino_project_<id>,
  // showduino_local_projects, showduino_active_project_id) are already the
  // only writers (persistLocal/readProjectIndex, W09/W13) — no second
  // persistence module was added. This imports any orphan
  // showduino_project_<id> key never indexed, and removes legacy project_<id>
  // / showduino_current_project keys left by older builds.
  function migrateLegacyProjectKeysOnce() {
    try {
      if (localStorage.getItem('showduino_migrated_orphans_v1')) return;
      const index = readProjectIndex();
      const known = new Set(index.map((item) => String(item.id)));
      const doomed = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (!key) continue;
        if (key.startsWith(PROJECT_DATA_PREFIX)) {
          const id = key.slice(PROJECT_DATA_PREFIX.length);
          if (id && !known.has(id)) {
            let name = 'Untitled Show';
            try { name = JSON.parse(localStorage.getItem(key)).project?.name || name; } catch (_) {}
            index.push({ id, name, updatedAt: Date.now() });
          }
        } else if (key.startsWith('project_') || key === 'showduino_current_project') {
          doomed.push(key);
        }
      }
      writeProjectIndex(index);
      doomed.forEach((key) => { try { localStorage.removeItem(key); } catch (_) {} });
      localStorage.setItem('showduino_migrated_orphans_v1', '1');
    } catch (_) {}
  }

  window.ShowduinoProjects = Object.freeze({
    saveCurrentProject,
    autosaveCurrentProject,
    pauseAutosave,
    resumeAutosave,
    deleteLocalProject,
    restoreLastLocalProject,
    loadLocalProject,
    loadCloudProject,
    exportCurrentProject,
    importProject,
    listLocalProjects,
    renameCurrentProject,
    normaliseProject,
    validatePackage,
    cloudEnabled,
    getCurrentUser: () => currentUser
  });

  document.addEventListener('DOMContentLoaded', initialise);
})();

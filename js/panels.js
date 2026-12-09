// W002: escape untrusted text placed into HTML strings in this file.
function panelEsc(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
// W02: panel functions live here, at module scope — NOT inside the panel HTML
// strings. Scripts inserted via workspace.innerHTML never execute, so the six
// <script> blocks that used to define these functions were dead code and every
// button dispatching to them (via js/studio-actions.js) silently did nothing.
// studio.html loads js/panels.js before app.js, so these exist before any panel
// is opened. DOM wiring that must run AFTER a panel's HTML is injected lives in
// PanelManager.bindPanel() below, called from app.js loadPanel().
window._scanWifi = async () => {
  const el = document.getElementById('wifi-list');
  if (el) el.textContent = 'Scanning…';
  try {
    const result = await window.api?.getStatus();
    if (el) el.innerHTML = result ? '<span style="color:#00ffcc;">Scan not supported via /status. Use Showduino AP to configure WiFi.</span>' : '<span style="color:#ff4444;">Device not reachable.</span>';
  } catch (e) { if (el) el.innerHTML = '<span style="color:#ff4444;">Failed: ' + panelEsc(e.message) + '</span>'; }
};
window._connectWifi = async () => {
  const ssid = document.getElementById('wifi-ssid')?.value;
  const pass = document.getElementById('wifi-password')?.value;
  if (!ssid) { alert('Enter SSID'); return; }
  try {
    await window.api?.connectWiFi(ssid, pass);
    alert('Connect request sent. Device will reboot.');
  } catch (e) { alert('Failed: ' + e.message); }
};
window._setLEDLine = async (line) => {
  const col = document.getElementById('led'+line+'-color')?.value || '#ffffff';
  const bright = parseInt(document.getElementById('led'+line+'-brightness')?.value) || 255;
  const r = parseInt(col.slice(1,3),16), g = parseInt(col.slice(3,5),16), b = parseInt(col.slice(5,7),16);
  try { await window.api?.setLEDLine(line, r, g, b, bright); } catch(e) { console.warn(e); }
};
window._clearLEDLine = async (line) => {
  try { await window.api?.clearLEDLine(line); } catch(e) { console.warn(e); }
};
window._setRelay = async (out, state) => {
  try { await window.api?.setRelay(out, state); } catch(e) { console.warn(e); }
};
window._updateBPM = () => {
  const v = parseInt(document.getElementById('pb-bpm')?.value);
  if (v && window.state?.project?.project) {
    window.state.project.project.bpm = v;
    window.timelineEditor?._autosave();
  }
};
window._seekTo = () => {
  const min = parseInt(document.getElementById('pb-seek-min')?.value)||0;
  const sec = parseInt(document.getElementById('pb-seek-sec')?.value)||0;
  const ms  = parseInt(document.getElementById('pb-seek-ms')?.value)||0;
  window.timelineEditor?.seekTo(min*60000 + sec*1000 + ms);
};
window._clearPlaybackInterval = () => {
  if (window._playbackInterval) { clearInterval(window._playbackInterval); window._playbackInterval = null; }
};
window._refreshDevices = async () => {
  const list = document.getElementById('devices-list');
  if (list) list.innerHTML = '<div style="color:#888;font-size:12px;text-align:center;padding:20px;">Scanning…</div>';
  try {
    const res = await window.api?.getDevices();
    const devs = res?.devices || [];
    if (list) {
      if (!devs.length) {
        list.innerHTML = '<div style="color:#666;font-size:12px;text-align:center;padding:20px;">No devices found. Make sure you are connected to a Showduino.</div>';
        return;
      }
      list.innerHTML = '';
      devs.forEach(d => {
        const card = document.createElement('div');
        card.style.cssText = 'background:#222;border:1px solid #333;border-radius:6px;padding:12px;display:flex;align-items:center;gap:12px;';
        card.innerHTML = '<div style="width:12px;height:12px;border-radius:50%;background:#00ff88;flex-shrink:0;"></div>'
          + '<div style="flex:1;">'
          + '<div style="font-size:14px;color:#eee;font-weight:bold;">' + (d.name||'Showduino') + '</div>'
          + '<div style="font-size:11px;color:#666;">' + (d.ip||'') + ' · FW ' + (d.firmware||'?') + '</div>'
          + '</div>'
          + '<span style="font-size:11px;color:#00ff88;background:#004422;padding:2px 8px;border-radius:10px;">Online</span>';
        list.appendChild(card);
      });
    }
  } catch(e) {
    if (list) list.innerHTML = '<div style="color:#ff4444;font-size:12px;text-align:center;padding:20px;">Discovery failed: ' + panelEsc(e.message) + '</div>';
  }
};
window._loadCloudProjects = async () => {
  const list = document.getElementById('cloud-projects-list');
  if (list) list.textContent = 'Loading…';
  try {
    // W51: Supabase is the live cloud path (Firebase retired, W04).
    if (!window.ShowduinoSupabase?.enabled()) {
      if (list) list.textContent = 'Sign in to view cloud projects.';
      return;
    }
    const user = await window.ShowduinoSupabase.getCurrentUser();
    if (!user) {
      if (list) list.textContent = 'Sign in to view cloud projects.';
      return;
    }
    const projects = await window.ShowduinoSupabase.listProjects() || [];
    if (!projects.length) {
      if (list) list.innerHTML = '<span style="color:#666;">No cloud projects found.</span>';
      return;
    }
    if (list) {
      list.innerHTML = '';
      projects.forEach(p => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #222;';
        row.innerHTML = '<div style="flex:1;"><div style="color:#eee;font-size:13px;">'+panelEsc(p.project.name)+'</div>'
          +'<div style="color:#555;font-size:10px;">'+new Date(p.project.updatedAt).toLocaleString()+'</div></div>'
          +'<button class="btn-secondary" style="font-size:11px;padding:2px 8px;" data-sd-click="load-project-cloud" data-sd-arg="'+panelEsc(p.project.id)+'">Open</button>';
        list.appendChild(row);
      });
    }
  } catch(e) { if (list) list.innerHTML = '<span style="color:#ff4444;">'+panelEsc(e.message)+'</span>'; }
};
// W51: sign-in lives on the Account page (Supabase Auth). The HauntSync
// panel no longer renders a sign-in form, so these send the user there.
// Kept as functions: tests/studio-panels.test.cjs (W02) asserts they exist.
window._hsSignIn = () => { location.href = 'account.html'; };
window._hsSignUp = () => { location.href = 'account.html'; };
window._saveSettings = () => {
  // W32: persist every settings control, then apply them through their owners.
  // Autosave values are milliseconds (10000/30000/60000/0), matching the
  // select options — not the seconds the original patch assumed.
  const read = (id) => { const el = document.getElementById(id); return el ? el.value : null; };
  const settings = {
    theme: read('settings-theme') || 'dark',
    autosave: read('settings-autosave') || '30000',
    snap: read('settings-snap') || '1000',
    deployTarget: read('settings-showduino-target') || ''
  };
  const snap = parseInt(settings.snap, 10) || 1000;
  if (window.timelineEditor) {
    // W62: a snap change rewrites the meaning of existing undo steps, so
    // snapshot the pre-change project (with the old snap) before applying it.
    if (window.timelineEditor._snapMs !== snap && typeof window.timelineEditor._pushUndo === 'function') {
      window.timelineEditor._pushUndo();
    }
    if (typeof window.timelineEditor.setSnapMs === 'function') window.timelineEditor.setSnapMs(snap);
    else window.timelineEditor._snapMs = snap;
  }
  if (window.state?.project?.config) window.state.project.config.snapMs = snap;
  localStorage.setItem('showduino_settings', JSON.stringify(settings));
  // Apply theme + autosave interval through the single settings owner.
  if (window.ShowduinoSettings) window.ShowduinoSettings.apply(settings);
  else {
    document.body.classList.remove('theme-dark', 'theme-darker', 'theme-light');
    document.body.classList.add('theme-' + (settings.theme || 'dark'));
  }
  const targetInput = document.getElementById('settings-showduino-target');
  if (targetInput && window.ShowduinoDeploy?.setConfiguredTarget) {
    try {
      const target = window.ShowduinoDeploy.setConfiguredTarget(targetInput.value);
      if (window.api?.setBaseURL && target) window.api.setBaseURL(target);
    } catch (error) {
      alert(error.message);
      return;
    }
  }
  alert('Settings saved!');
};

window._loadSettings = () => {
  // W32: reflect stored settings in the controls when the panel opens.
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem('showduino_settings')) || {}; } catch (_) {}
  const set = (id, value) => { const el = document.getElementById(id); if (el && value != null) el.value = value; };
  set('settings-theme', stored.theme || 'dark');
  set('settings-autosave', stored.autosave || '30000');
  set('settings-snap', stored.snap || '1000');
};
window._testShowduinoTarget = async () => {
  const input = document.getElementById('settings-showduino-target');
  const status = document.getElementById('settings-showduino-target-status');
  if (!input || !status || !window.ShowduinoDeploy) return;
  try {
    const target = window.ShowduinoDeploy.normaliseTarget(input.value);
    if (input.value.trim() && !target) throw new Error('Enter a valid hostname or IP address.');
    window.ShowduinoDeploy.setConfiguredTarget(input.value);
    status.style.color = '#888';
    status.textContent = 'Looking for Showduino…';
    const found = await window.ShowduinoDeploy.findLocalShowduino();
    if (!found) throw new Error('No Showduino answered at that address.');
    if (window.api?.setBaseURL) window.api.setBaseURL(found.baseUrl);
    status.style.color = '#00ffcc';
    status.textContent = 'Connected: ' + found.baseUrl + (found.importCapable ? ' · P4 timeline ready' : ' · Showduino found');
  } catch (error) {
    status.style.color = '#ff6666';
    status.textContent = error.message;
  }
};
window._clearLogs = () => {
  if (window.state) window.state.logs = [];
  document.querySelector('.terminal-output').innerHTML = '';
  alert('Logs cleared.');
};
window._clearAutosave = () => {
  // W14: this removes all three local key families — the legacy Timeline
  // snapshot, saved local shows + index + active id, and timestamped
  // autosave snapshots — and says so. It is a destructive clear of local
  // saves, not just the autosave timer: confirm first, and export any show
  // you want to keep as a .shdo file first.
  if (!confirm('Clear autosave AND all shows saved on this device? Export any show you want to keep as a .shdo file first.')) return;
  if (window.ShowduinoProjects?.pauseAutosave) window.ShowduinoProjects.pauseAutosave();
  try { localStorage.removeItem('showduino_current_project'); } catch (_) {}
  const keys = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key && (key.startsWith('showduino_project_') || key.startsWith('autosave_'))) keys.push(key);
  }
  keys.forEach((key) => { try { localStorage.removeItem(key); } catch (_) {} });
  try {
    localStorage.removeItem('showduino_local_projects');
    localStorage.removeItem('showduino_active_project_id');
  } catch (_) {}
  if (window.ShowduinoProjects?.resumeAutosave) window.ShowduinoProjects.resumeAutosave();
  alert('Autosave and all shows saved on this device were cleared.');
};
window._clearAllData = () => {
  if (!confirm('Clear ALL local data? This cannot be undone.')) return;
  // W14: pause autosave BEFORE clearing, or the beforeunload autosave
  // re-persists the current project during the reload. The wipe flag is set
  // AFTER localStorage.clear() (which would erase it) in sessionStorage, so
  // initialise() does not resurrect the wiped show on next load.
  if (window.ShowduinoProjects?.pauseAutosave) window.ShowduinoProjects.pauseAutosave();
  localStorage.clear();
  try { sessionStorage.setItem('showduino_wipe_pending', '1'); } catch (_) {}
  alert('All local data cleared. Refreshing…');
  setTimeout(() => location.reload(), 500);
};

// PanelManager — Generates HTML for each sidebar panel in Showduino Studio

class PanelManager {
  constructor(api, state, log) {
    this._api   = api;
    this._state = state;
    this._log   = log || console.log;
  }

  membership() {
    return `<section class="control-section" id="studio-membership" aria-label="HauntSync membership">
      <h3>HauntSync membership</h3>
      <p><strong>Available now: free Showduino ID and community.</strong> HauntSync is a developing creative community and workspace for makers and attraction designers.</p>
      <p><strong>Planned, optional memberships: Starter / Pro / Studio.</strong> Features, prices and launch dates are not published. Paid memberships are not available to activate; billing and payments are not enabled.</p>
      <p>Hardware-owner entitlements are separate from optional membership. Owning or registering hardware here does not activate a paid plan or verify an entitlement. Details will be confirmed before launch.</p>
      <p>Your existing Studio tools remain available. <a href="hauntsync.html">Explore HauntSync</a> · <a href="account.html">Showduino ID / account</a> · <a href="support.html">Ask about hardware entitlements</a></p>
    </section>`;
  }

  /* ── Introduction ─────────────────────────────────────────────── */
  introduction() {
    const tier = 'Free Showduino ID / community';
    const tierBadge = { free: '#888', pro: '#00aaff', enterprise: '#ffcc00' }[tier] || '#888';
    return `
<div class="panel-introduction" style="max-width:800px;margin:0 auto;">
  <div style="text-align:center;padding:2rem 1rem;">
    <img src="showduino._logo.png" alt="Showduino" style="max-width:160px;margin-bottom:1rem;"/>
    <h1 style="color:var(--accent-color);margin:0 0 0.5rem;">Showduino Studio</h1>
    <p style="color:#888;font-size:14px;margin:0 0 1rem;">Professional Show Control Software</p>
    <span style="background:${tierBadge};color:#000;padding:3px 12px;border-radius:12px;font-size:12px;font-weight:bold;text-transform:uppercase;">${tier}</span>
  </div>

  <div class="control-grid" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:1rem;margin-bottom:2rem;">
    <div class="control-section" style="cursor:pointer;" data-sd-click="open-panel" data-sd-arg="timeline-editor">
      <h3>🎬 Timeline Editor</h3>
      <p style="font-size:12px;color:#888;">Full DAW-style show sequencer with clips, tracks, and effects.</p>
    </div>
    <div class="control-section" style="cursor:pointer;" data-sd-click="open-panel" data-sd-arg="live-control">
      <h3>🎛 Live Control</h3>
      <p style="font-size:12px;color:#888;">Control LEDs, relays, and audio in real-time.</p>
    </div>
    <div class="control-section" style="cursor:pointer;" data-sd-click="open-panel" data-sd-arg="connect">
      <h3>📡 Connect</h3>
      <p style="font-size:12px;color:#888;">Connect to your Showduino device via AP or LAN.</p>
    </div>
    <div class="control-section" style="cursor:pointer;" data-sd-click="open-panel" data-sd-arg="hauntsync">
      <h3>☁ HauntSync</h3>
      <p style="font-size:12px;color:#888;">Cloud sync, backup, and multi-device show management.</p>
    </div>
  </div>

  <div class="control-section">
    <h3>🚀 Quick Start</h3>
    <ol style="color:#ccc;font-size:13px;line-height:2;padding-left:1.4rem;margin:0;">
      <li>Click <strong style="color:var(--accent-color);">Timeline Editor</strong> in the left menu to create your show.</li>
      <li>Use <strong style="color:var(--accent-color);">Add Track</strong> buttons to add audio, lighting, relay, and more.</li>
      <li>Double-click a track lane to add a clip, or drag from the toolbar.</li>
      <li>Click a clip to edit its properties in the Inspector panel.</li>
      <li>Press <kbd style="background:#333;padding:1px 6px;border-radius:3px;font-size:11px;">Space</kbd> to play/pause. <kbd style="background:#333;padding:1px 6px;border-radius:3px;font-size:11px;">Ctrl+S</kbd> to save.</li>
      <li>Connect to your Showduino device and press Play to run the show!</li>
    </ol>
  </div>

  <div class="control-section" style="margin-top:1rem;">
    <h3>⌨ Keyboard Shortcuts</h3>
    <div class="control-grid" style="grid-template-columns:1fr 1fr;gap:0.5rem;">
      ${[
        ['Space','Play / Pause'],['Delete','Delete selected clip'],
        ['Ctrl+Z','Undo'],['Ctrl+Y','Redo'],
        ['Ctrl+S','Save project'],['Ctrl++','Zoom in'],
        ['Ctrl+-','Zoom out'],['Double-click lane','Add clip'],
      ].map(([k,v]) => `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #333;font-size:12px;">
        <span style="color:#888;">${v}</span>
        <kbd style="background:#333;padding:1px 8px;border-radius:3px;font-size:11px;color:#00ffcc;">${k}</kbd>
      </div>`).join('')}
    </div>
  </div>

  <div style="text-align:center;margin-top:1.5rem;">
    <button class="btn-primary" data-sd-click="open-panel" data-sd-arg="timeline-editor" style="font-size:14px;padding:10px 24px;">
      Open Timeline Editor →
    </button>
  </div>

  <div style="text-align:center;margin-top:2rem;padding-top:1rem;border-top:1px solid #333;font-size:11px;color:#555;">
    Showduino Studio v1.0 · &copy; ${new Date().getFullYear()} Showduino · <a href="https://show-duino.com" target="_blank" style="color:#555;">show-duino.com</a>
  </div>
</div>`;
  }

  /* ── Connect ──────────────────────────────────────────────────── */
  async connect() {
    let status = null;
    let mode = 'offline';
    try {
      if (window.connectionDetector) {
        mode = window.connectionDetector.mode;
      }
      status = await this._api.getStatus();
    } catch (_) {}

    const modeColor = { ap: '#00ff88', lan: '#00aaff', offline: '#ff4444' }[mode] || '#888';
    const modeLabel = { ap: 'AP Mode (Direct)', lan: 'LAN Mode', offline: 'Offline' }[mode] || mode;

    return `
<div class="panel-connect">
  <div class="control-section">
    <h3>📡 Connection Status</h3>
    <div class="control-grid">
      <div>
        <label style="font-size:12px;color:#888;">Mode</label>
        <div style="display:flex;align-items:center;gap:8px;margin-top:4px;">
          <div style="width:10px;height:10px;border-radius:50%;background:${modeColor};"></div>
          <span style="font-weight:bold;color:${modeColor};">${modeLabel}</span>
        </div>
      </div>
      <div>
        <label style="font-size:12px;color:#888;">Device IP</label>
        <div style="margin-top:4px;font-family:monospace;color:#eee;">${status?.ip || 'N/A'}</div>
      </div>
      <div>
        <label style="font-size:12px;color:#888;">Firmware</label>
        <div style="margin-top:4px;font-family:monospace;color:#eee;">${status?.firmware || 'N/A'}</div>
      </div>
      <div>
        <label style="font-size:12px;color:#888;">SD Card</label>
        <div style="margin-top:4px;">${status?.sd_card ? '✅ Inserted' : '❌ Not Found'}</div>
      </div>
    </div>
    <div style="margin-top:12px;display:flex;gap:8px;">
      <button class="btn-primary" data-sd-click="detect-mode">🔍 Detect Mode</button>
      <button class="btn-secondary" data-sd-click="reload">🔄 Refresh</button>
    </div>
  </div>

  <div class="control-section">
    <h3>📶 WiFi Networks</h3>
    <div id="wifi-list" style="min-height:60px;background:#111;border:1px solid #333;border-radius:4px;padding:8px;margin-bottom:8px;font-size:12px;color:#666;">
      Press "Scan" to discover networks…
    </div>
    <button class="btn-toolbar" data-sd-click="scan-wifi">📡 Scan Networks</button>
  </div>

  <div class="control-section">
    <h3>🔑 Manual Connect</h3>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <div>
        <label style="font-size:12px;color:#888;display:block;margin-bottom:4px;">SSID</label>
        <input id="wifi-ssid" type="text" placeholder="Network name" style="width:100%;background:#111;border:1px solid #555;color:#eee;padding:8px;box-sizing:border-box;border-radius:4px;font-size:13px;"/>
      </div>
      <div>
        <label style="font-size:12px;color:#888;display:block;margin-bottom:4px;">Password</label>
        <input id="wifi-password" type="password" placeholder="Password" style="width:100%;background:#111;border:1px solid #555;color:#eee;padding:8px;box-sizing:border-box;border-radius:4px;font-size:13px;"/>
      </div>
      <button class="btn-primary" data-sd-click="connect-wifi" style="align-self:flex-start;">Connect</button>
    </div>
  </div>
</div>

`;
  }

  /* ── Live Control ─────────────────────────────────────────────── */
  liveControl() {
    return `
<div class="panel-live-control">
  <div class="control-section">
    <h3>💡 LED Lines</h3>
    <div class="control-grid">
      ${[1, 2].map(line => `
      <div style="background:#222;border:1px solid #333;border-radius:6px;padding:12px;">
        <h4 style="margin:0 0 8px;font-size:13px;color:#00ffcc;">LED Line ${line}</h4>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
          <label style="font-size:12px;color:#888;">Color</label>
          <input type="color" id="led${line}-color" value="#00ffcc" style="width:50px;height:30px;background:#111;border:1px solid #555;cursor:pointer;border-radius:3px;"/>
        </div>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
          <label style="font-size:12px;color:#888;white-space:nowrap;">Brightness</label>
          <input type="range" id="led${line}-brightness" min="0" max="255" value="255" style="flex:1;"/>
          <span id="led${line}-bright-val" style="font-size:11px;color:#888;min-width:28px;">255</span>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn-primary" style="flex:1;font-size:12px;" data-sd-click="set-led-line" data-sd-arg="${line}">Set</button>
          <button class="btn-secondary" style="flex:1;font-size:12px;" data-sd-click="clear-led-line" data-sd-arg="${line}">Clear</button>
        </div>
      </div>`).join('')}
    </div>
  </div>

  <div class="control-section">
    <h3>⚡ Relay Controls</h3>
    <div class="control-grid">
      ${['out1', 'out2'].map((out, i) => `
      <div style="background:#222;border:1px solid #333;border-radius:6px;padding:12px;text-align:center;">
        <h4 style="margin:0 0 8px;font-size:13px;color:#ff8800;">OUT${i + 1}</h4>
        <div style="display:flex;gap:8px;justify-content:center;">
          <button class="btn-primary" style="flex:1;font-size:13px;" data-sd-click="set-relay" data-sd-arg="${panelEsc(out)}" data-sd-arg2="true">ON</button>
          <button class="btn-secondary" style="flex:1;font-size:13px;" data-sd-click="set-relay" data-sd-arg="${panelEsc(out)}" data-sd-arg2="false">OFF</button>
        </div>
      </div>`).join('')}
    </div>
  </div>

  <div class="control-section">
    <h3>🌟 Status LED</h3>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
      <div>
        <label style="font-size:12px;color:#888;display:block;margin-bottom:4px;">Color</label>
        <input type="color" id="status-led-color" value="#00ffcc" style="width:60px;height:36px;background:#111;border:1px solid #555;cursor:pointer;border-radius:3px;"/>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:flex-end;">
        <button class="btn-primary" style="font-size:12px;" data-sd-click="set-status-led">Set</button>
        <button class="btn-toolbar" style="font-size:12px;" data-sd-click="blink-status-led">Blink</button>
        <button class="btn-secondary" style="font-size:12px;" data-sd-click="status-led-off">Off</button>
      </div>
    </div>
  </div>

  <div class="control-section">
    <h3>🎵 Audio Controls</h3>
    <div style="display:flex;flex-direction:column;gap:10px;">
      <div>
        <label style="font-size:12px;color:#888;display:block;margin-bottom:4px;">File</label>
        <select id="audio-file-select" style="width:100%;background:#111;border:1px solid #555;color:#eee;padding:6px;border-radius:4px;font-size:13px;">
          <option value="">-- No file selected --</option>
        </select>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn-primary" style="font-size:12px;" data-sd-click="play-audio">▶ Play</button>
        <button class="btn-toolbar" style="font-size:12px;" data-sd-click="pause-audio">⏸ Pause</button>
        <button class="btn-toolbar" style="font-size:12px;" data-sd-click="stop-audio">⏹ Stop</button>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <label style="font-size:12px;color:#888;white-space:nowrap;">Volume</label>
        <input type="range" id="audio-volume" min="0" max="100" value="80" style="flex:1;" data-sd-input="audio-volume"/>
        <span id="audio-vol-val" style="font-size:11px;color:#888;min-width:30px;">80%</span>
      </div>
    </div>
  </div>
</div>

`;
  }

  /* ── Timeline Editor ──────────────────────────────────────────── */
  timelineEditor() {
    return `
<div class="timeline-editor" style="height:100%;min-height:0;display:flex;flex-direction:column;">
  <!-- TimelineEditor renders into this div via init() -->
</div>`;
  }

  /* ── Playback ─────────────────────────────────────────────────── */
  playback() {
    const sub = this._state.user?.subscription || 'free';
    const bpm  = this._state.project?.project?.bpm || 120;
    const name = this._state.project?.project?.name || 'Untitled Show';
    return `
<div class="panel-playback">
  <div class="control-section" style="text-align:center;">
    <h3>🎬 Transport</h3>
    <div style="font-size:32px;font-weight:bold;color:var(--accent-color);font-family:monospace;margin-bottom:16px;" id="pb-timecode">00:00.000</div>
    <div style="font-size:13px;color:#888;margin-bottom:16px;">
      Show: <strong style="color:#eee;">${name}</strong>
    </div>
    <div style="display:flex;justify-content:center;gap:12px;margin-bottom:16px;flex-wrap:wrap;">
      <button class="btn-primary" style="font-size:20px;width:56px;height:56px;border-radius:50%;" data-sd-click="preview-play" title="Play">▶</button>
      <button class="btn-toolbar" style="font-size:20px;width:56px;height:56px;border-radius:50%;" data-sd-click="preview-pause" title="Pause">⏸</button>
      <button class="btn-toolbar" style="font-size:20px;width:56px;height:56px;border-radius:50%;" data-sd-click="preview-stop" title="Stop">⏹</button>
      <button class="btn-secondary" style="font-size:20px;width:56px;height:56px;border-radius:50%;" data-sd-click="preview-rewind" title="Rewind">⏮</button>
    </div>
    <div style="display:flex;justify-content:center;gap:12px;flex-wrap:wrap;">
      <button id="pb-loop-btn" class="btn-toolbar" style="font-size:13px;" data-sd-click="preview-loop">🔁 Loop: OFF</button>
    </div>
  </div>

  <div class="control-section">
    <h3>📊 Show Info</h3>
    <div class="control-grid">
      <div>
        <label style="font-size:12px;color:#888;">BPM</label>
        <div style="display:flex;gap:6px;align-items:center;margin-top:4px;">
          <input type="number" id="pb-bpm" value="${bpm}" min="20" max="300" style="width:70px;background:#111;border:1px solid #555;color:#eee;padding:4px;font-size:14px;border-radius:3px;text-align:center;"/>
          <button class="btn-toolbar" style="font-size:11px;" data-sd-click="update-bpm">Set</button>
        </div>
      </div>
      <div>
        <label style="font-size:12px;color:#888;">Duration</label>
        <div id="pb-duration" style="margin-top:4px;color:#eee;font-family:monospace;">${this._formatMs((this._state.project?.project?.duration || 300000))}</div>
      </div>
    </div>
  </div>

  <div class="control-section">
    <h3>🎯 Jump to Time</h3>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
      <input type="number" id="pb-seek-min" min="0" max="99" value="0" placeholder="Min" style="width:60px;background:#111;border:1px solid #555;color:#eee;padding:6px;border-radius:4px;font-size:13px;text-align:center;"/>
      <span style="color:#888;">:</span>
      <input type="number" id="pb-seek-sec" min="0" max="59" value="0" placeholder="Sec" style="width:60px;background:#111;border:1px solid #555;color:#eee;padding:6px;border-radius:4px;font-size:13px;text-align:center;"/>
      <span style="color:#888;">.</span>
      <input type="number" id="pb-seek-ms" min="0" max="999" value="0" placeholder="Ms" style="width:65px;background:#111;border:1px solid #555;color:#eee;padding:6px;border-radius:4px;font-size:13px;text-align:center;"/>
      <button class="btn-primary" style="font-size:12px;" data-sd-click="seek-to">Go</button>
    </div>
  </div>

  <div class="control-section btn-panic" style="border-color:#ff2244;background:rgba(255,34,68,0.1);">
    <button class="btn-panic" style="width:100%;font-size:18px;padding:14px;" data-sd-click="preview-panic">
      🚨 PANIC STOP
    </button>
  </div>
</div>

`;
  }

  /* ── Audio Manager ────────────────────────────────────────────── */
  audioManager() {
    // Rendered by js/studio-sounds.js (local sound library + Audio Node SD list).
    return '<div class="panel-audio-manager" id="studio-sounds-root"><p class="sounds-help">Loading sounds…</p></div>';
  }


  /* ── Devices ──────────────────────────────────────────────────── */
  devices() {
    return `
<div class="panel-devices">
  <div class="control-section">
    <h3>🔍 Device Discovery</h3>
    <div style="display:flex;gap:8px;margin-bottom:12px;">
      <button class="btn-primary" style="font-size:12px;" data-sd-click="refresh-devices">🔄 Refresh Devices</button>
    </div>
    <div id="devices-list" style="display:flex;flex-direction:column;gap:8px;">
      <div style="color:#666;font-size:12px;text-align:center;padding:20px;">Scanning for devices…</div>
    </div>
  </div>
</div>

`;
  }

  /* ── Diagnostics ──────────────────────────────────────────────── */
  async diagnostics() {
    let status = null;
    try { status = await this._api.getStatus(); } catch (_) {}

    const rows = status ? [
      ['Firmware',  status.firmware || 'N/A'],
      ['IP Address',status.ip || 'N/A'],
      ['MAC',       status.mac || 'N/A'],
      ['Uptime',    status.uptime ? Math.round(status.uptime / 1000) + 's' : 'N/A'],
      ['Free Heap', status.heap ? (status.heap / 1024).toFixed(1) + ' KB' : 'N/A'],
      ['WiFi SSID', status.ssid || 'Not connected'],
      ['SD Card',   status.sd_card ? '✅ OK' : '❌ Not Found'],
    ] : [];

    return `
<div class="panel-diagnostics">
  <div class="control-section">
    <h3>🖥 System Status</h3>
    <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;">
      <button class="btn-primary" style="font-size:12px;" data-sd-click="reload">🔄 Refresh</button>
      <button class="btn-toolbar" style="font-size:12px;" data-sd-click="export-diagnostics">⬇ Export Report</button>
    </div>
    ${rows.length ? `
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      ${rows.map(([k,v]) => `
      <tr style="border-bottom:1px solid #333;">
        <td style="padding:6px 10px;color:#888;width:140px;">${k}</td>
        <td style="padding:6px 10px;color:#eee;font-family:monospace;">${v}</td>
      </tr>`).join('')}
    </table>` : `<p style="color:#ff4444;font-size:13px;">Device not reachable. Connect to your Showduino first.</p>`}
  </div>

  <div class="control-section">
    <h3>📋 App Diagnostics</h3>
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <tr style="border-bottom:1px solid #333;">
        <td style="padding:6px 10px;color:#888;">User Tier</td>
        <td style="padding:6px 10px;color:#eee;text-transform:uppercase;font-weight:bold;">Free Showduino ID / community</td>
      </tr>
      <tr style="border-bottom:1px solid #333;">
        <td style="padding:6px 10px;color:#888;">Connection Mode</td>
        <td style="padding:6px 10px;color:#eee;">${window.connectionDetector?.getModeLabel() || 'Unknown'}</td>
      </tr>
      <tr style="border-bottom:1px solid #333;">
        <td style="padding:6px 10px;color:#888;">Cloud Sync (Supabase)</td>
        <td style="padding:6px 10px;color:#eee;">${window.ShowduinoSupabase?.enabled() ? '✅ Enabled' : '❌ Disabled'}</td>
      </tr>
      <tr style="border-bottom:1px solid #333;">
        <td style="padding:6px 10px;color:#888;">Project</td>
        <td style="padding:6px 10px;color:#eee;">${this._state.project?.project?.name || 'None'}</td>
      </tr>
      <tr style="border-bottom:1px solid #333;">
        <td style="padding:6px 10px;color:#888;">Log Entries</td>
        <td style="padding:6px 10px;color:#eee;">${this._state.logs?.length || 0}</td>
      </tr>
    </table>
  </div>

  <div class="control-section">
    <h3>📜 Recent Logs</h3>
    <div style="background:#0a0a0a;border:1px solid #333;border-radius:4px;padding:8px;max-height:200px;overflow-y:auto;font-family:monospace;font-size:11px;color:#ccc;">
      ${(this._state.logs || []).slice(-20).reverse().map(l =>
        `<div style="color:${l.level==='ERR'?'#ff4444':l.level==='WARN'?'#ff8800':'#ccc'}">[${l.timestamp}] [${l.level}] ${l.message}</div>`
      ).join('') || '<span style="color:#555;">No logs yet.</span>'}
    </div>
  </div>
</div>`;
  }

  /* ── HauntSync ────────────────────────────────────────────────── */
  hauntsync() {
    return `
<div class="panel-hauntsync">
  <!-- Auth Section -->
  <div class="control-section" id="hauntsync-auth-section">
    <h3>🔐 Account</h3>
    <div id="hauntsync-auth-content">
      <p style="font-size:13px;color:#888;">Loading…</p>
    </div>
  </div>

  <!-- Online/Offline Sections -->
  <div class="hauntsync-online" style="display:none;">
    <div class="control-section">
      <h3>☁ Cloud Projects</h3>
      <div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
        <button class="btn-primary" style="font-size:12px;" data-sd-click="load-cloud-projects">🔄 Refresh</button>
        <button class="btn-toolbar" style="font-size:12px;" data-sd-click="save-project">⬆ Sync Current</button>
      </div>
      <div id="cloud-projects-list" style="min-height:60px;background:#111;border:1px solid #333;border-radius:4px;padding:8px;font-size:12px;color:#666;">
        Sign in to view cloud projects.
      </div>
    </div>
  </div>
  <div class="hauntsync-offline">
    <div class="control-section" style="border-color:#555;">
      <h3>📴 Offline Mode</h3>
      <p style="font-size:13px;color:#888;">HauntSync cloud features require an internet connection. Your projects are saved locally.</p>
    </div>
  </div>

  ${this.membership()}
</div>

`;
  }

  /* ── Settings ─────────────────────────────────────────────────── */
  settings() {
    const sub = this._state.user?.subscription || 'free';
    return `
<div class="panel-settings">
  <div class="control-section">
    <h3>⚙ App Settings</h3>
    <div style="display:flex;flex-direction:column;gap:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #333;padding-bottom:10px;">
        <div>
          <div style="font-size:13px;color:#eee;">Theme</div>
          <div style="font-size:11px;color:#666;">Application color theme</div>
        </div>
        <select id="settings-theme" style="background:#111;border:1px solid #555;color:#eee;padding:5px;border-radius:4px;font-size:12px;">
          <option value="dark" selected>Dark (Default)</option>
          <option value="darker">Darker</option>
          <option value="light" disabled>Light (Coming soon)</option>
        </select>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #333;padding-bottom:10px;">
        <div>
          <div style="font-size:13px;color:#eee;">Autosave Interval</div>
          <div style="font-size:11px;color:#666;">How often to auto-save locally</div>
        </div>
        <select id="settings-autosave" style="background:#111;border:1px solid #555;color:#eee;padding:5px;border-radius:4px;font-size:12px;">
          <option value="10000">10 seconds</option>
          <option value="30000" selected>30 seconds</option>
          <option value="60000">1 minute</option>
          <option value="0">Disabled</option>
        </select>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #333;padding-bottom:10px;">
        <div>
          <div style="font-size:13px;color:#eee;">Default Snap</div>
          <div style="font-size:11px;color:#666;">Clip snapping resolution</div>
        </div>
        <select id="settings-snap" style="background:#111;border:1px solid #555;color:#eee;padding:5px;border-radius:4px;font-size:12px;">
          <option value="250">250ms (1/4 beat)</option>
          <option value="500">500ms (1/2 beat)</option>
          <option value="1000" selected>1000ms (1 beat)</option>
          <option value="2000">2000ms (2 beats)</option>
        </select>
      </div>
    </div>
    <button class="btn-primary" style="margin-top:12px;font-size:12px;" data-sd-click="save-settings">Save Settings</button>
  </div>

  <div class="control-section">
    <h3>Showduino Connection</h3>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <div>
        <div style="font-size:13px;color:#eee;">Communications S3 address</div>
        <div style="font-size:11px;color:#666;margin-top:2px;">Optional LAN hostname or IP, for example showduino.local or 192.168.1.50. Leave blank for automatic discovery.</div>
      </div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <input id="settings-showduino-target" type="text" inputmode="url" autocomplete="off" placeholder="Automatic discovery" style="flex:1;min-width:220px;background:#111;border:1px solid #555;color:#eee;padding:7px;border-radius:4px;font-size:12px;">
        <button class="btn-secondary" type="button" style="font-size:12px;" data-sd-click="test-target">Test</button>
      </div>
      <div id="settings-showduino-target-status" style="font-size:11px;color:#888;min-height:16px;">Automatic discovery is enabled.</div>
    </div>
  </div>

  <div class="control-section">
    <h3>↩ Recovery</h3>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <p style="font-size:11px;color:#666;margin:0;">Restore an earlier autosave snapshot. Recovery lists the last 20 snapshots saved on this device.</p>
      <button class="btn-secondary" style="font-size:12px;text-align:left;" data-sd-click="show-recovery">↩ View autosave snapshots</button>
    </div>
  </div>

  <div class="control-section">
    <h3>🗑 Clear Data</h3>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <button class="btn-secondary" style="font-size:12px;text-align:left;" data-sd-click="clear-logs">🧹 Clear Logs</button>
      <button class="btn-secondary" style="font-size:12px;text-align:left;" data-sd-click="clear-autosave">🗑 Clear Autosave &amp; Local Saves</button>
      <button class="btn-secondary" style="font-size:12px;color:#ff4444;text-align:left;" data-sd-click="clear-all-data">⚠ Clear All Local Data</button>
    </div>
  </div>

  <div class="control-section">
    <h3>ℹ About</h3>
    ${this.membership()}
    <div style="font-size:13px;color:#888;line-height:1.8;">
      <div>Showduino Studio v1.0</div>

      <div>Membership: <strong>Free Showduino ID / community</strong></div>
      <div style="margin-top:8px;"><a href="https://show-duino.com" target="_blank" rel="noopener noreferrer" style="color:#00ffcc;display:inline-flex;align-items:center;min-height:24px;">show-duino.com</a></div>
    </div>
  </div>
</div>

`;
  }

  /* ── Help ─────────────────────────────────────────────────────── */
  help() {
    return `
<div class="panel-help" style="max-width:800px;">
  <div class="control-section">
    <h3>📚 Documentation</h3>
    <div style="display:flex;flex-direction:column;gap:8px;">
      ${[
        ['Getting Started',   'Learn the basics of Showduino Studio',   'https://show-duino.com/docs/start'],
        ['Timeline Editor',   'Full guide to the DAW timeline',          'https://show-duino.com/docs/timeline'],
        ['Device Setup',      'Connecting and configuring your Showduino','https://show-duino.com/docs/device'],
        ['HauntSync Cloud',   'Cloud sync and project management',       'https://show-duino.com/docs/cloud'],
        ['API Reference',     'HTTP API endpoint reference',             'https://show-duino.com/docs/api'],
      ].map(([title, desc, url]) => `
      <a href="${url}" target="_blank" style="background:#222;border:1px solid #333;border-radius:5px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center;text-decoration:none;">
        <div>
          <div style="font-size:13px;color:#eee;font-weight:bold;">${title}</div>
          <div style="font-size:11px;color:#666;margin-top:2px;">${desc}</div>
        </div>
        <span style="color:#00ffcc;font-size:16px;">→</span>
      </a>`).join('')}
    </div>
  </div>

  <div class="control-section">
    <h3>⌨ Keyboard Shortcuts</h3>
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      ${[
        ['Space',           'Play / Pause playback'],
        ['Delete',          'Delete selected clip'],
        ['Ctrl + Z',        'Undo'],
        ['Ctrl + Y',        'Redo'],
        ['Ctrl + S',        'Save project'],
        ['Ctrl + +',        'Zoom in on timeline'],
        ['Ctrl + -',        'Zoom out on timeline'],
        ['Double-click',    'Add clip to track at cursor'],
        ['Right-click clip','Context menu (split, duplicate, delete)'],
        ['Drag clip edge',  'Resize clip duration'],
        ['Drag clip body',  'Move clip along timeline'],
      ].map(([k,v]) => `
      <tr style="border-bottom:1px solid #333;">
        <td style="padding:6px 10px;"><kbd style="background:#333;padding:2px 8px;border-radius:3px;font-size:11px;color:#00ffcc;">${k}</kbd></td>
        <td style="padding:6px 10px;color:#ccc;">${v}</td>
      </tr>`).join('')}
    </table>
  </div>

  <div class="control-section">
    <h3>🔌 API Endpoints</h3>
    <table style="width:100%;border-collapse:collapse;font-size:12px;">
      ${[
        ['GET',  '/status',         'Device status JSON'],
        ['POST', '/led/set',        '{ line, r, g, b, brightness }'],
        ['POST', '/led/clear',      '{ line }'],
        ['POST', '/relay/set',      '{ out, state }'],
        ['GET',  '/api/system',    'P4 system incl. audioNode.inventory (Audio Node file list)'],
        ['POST', '/api/command',    '{ cmd: "AUDIO:NODE:PLAY:<file>" } — play on the Audio Node'],
        ['POST', '/api/command',    '{ cmd: "AUDIO:NODE:INVENTORY:<page>" } — page the Audio Node inventory'],
        ['POST', '/api/command',    '{ cmd: "AUDIO:NODE:STOP" } — stop Audio Node playback'],
        ['POST', '/wifi/connect',   '{ ssid, password }'],
        ['POST', '/project/save',   '{ filename, data }'],
        ['GET',  '/project/load',   '?file=filename.shdo'],
        ['GET',  '/devices',        'Returns { devices:[] }'],
      ].map(([m,p,d]) => `
      <tr style="border-bottom:1px solid #333;">
        <td style="padding:4px 8px;"><span style="background:${m==='GET'?'#004400':'#004488'};color:#fff;padding:1px 6px;border-radius:3px;font-family:monospace;font-size:10px;">${m}</span></td>
        <td style="padding:4px 8px;font-family:monospace;color:#00ffcc;">${p}</td>
        <td style="padding:4px 8px;color:#888;">${d}</td>
      </tr>`).join('')}
    </table>
  </div>

  <div class="control-section">
    <h3>💬 Support</h3>
    <div style="display:flex;flex-direction:column;gap:8px;font-size:13px;">
      <a href="https://show-duino.com/forum" target="_blank" style="color:#00ffcc;">💬 Community Forum</a>
      <a href="mailto:support@showduino.com" style="color:#00ffcc;">📧 support@showduino.com</a>
      <a href="https://github.com/showduino" target="_blank" style="color:#00ffcc;">🐙 GitHub</a>
    </div>
  </div>
</div>`;
  }

  // W02: per-panel DOM wiring, run AFTER loadPanel() injects the panel HTML.
  // This replaces the side-effects that used to run inside the embedded
  // <script> blocks (which never executed). It is idempotent per open: the
  // playback timecode interval is stored on the instance and cleared before
  // a new one is started, so reopening Playback does not stack intervals.
  bindPanel(panelName) {
    if (panelName === 'live-control') {
      [1, 2].forEach(line => {
        const el = document.getElementById('led'+line+'-brightness');
        const vl = document.getElementById('led'+line+'-bright-val');
        if (el && vl) { el.addEventListener('input', () => { vl.textContent = el.value; }); }
      });
      const volEl = document.getElementById('audio-volume');
      const volVal = document.getElementById('audio-vol-val');
      if (volEl && volVal) volEl.addEventListener('input', () => { volVal.textContent = volEl.value + '%'; });
      (async () => {
        try {
          const res = await window.api?.listAudioFiles();
          const files = res?.files || [];
          const sel = document.getElementById('audio-file-select');
          if (sel && files.length) {
            files.forEach(f => {
              const opt = document.createElement('option');
              opt.value = typeof f === 'string' ? f : f.name;
              opt.textContent = opt.value;
              sel.appendChild(opt);
            });
          }
        } catch(_) {}
      })();
    }
    if (panelName === 'playback') {
      // W65: the timecode timer is owned by window._playbackInterval and
      // cleared before a new one starts, so reopening Playback cannot leak
      // a 100 ms timer. _clearPlaybackInterval() (module scope) clears it.
      if (window._playbackInterval) { clearInterval(window._playbackInterval); window._playbackInterval = null; }
      window._playbackInterval = setInterval(() => {
        const ph = window.state?.playhead || 0;
        const el = document.getElementById('pb-timecode');
        if (el) {
          const min = Math.floor(ph/60000).toString().padStart(2,'0');
          const sec = Math.floor((ph%60000)/1000).toString().padStart(2,'0');
          const ms  = Math.floor(ph%1000).toString().padStart(3,'0');
          el.textContent = min + ':' + sec + '.' + ms;
        }
      }, 100);
    }
    if (panelName === 'devices') {
      window._refreshDevices();
    }
    if (panelName === 'hauntsync') {
      // W51: Supabase is the live auth/cloud path (Firebase retired, W04).
      // Sign-in lives on the Account page; the panel shows the signed-in
      // user (or that message) and the cloud list — never a Firebase form.
      const authSection = document.getElementById('hauntsync-auth-content');
      const onlineSection = document.querySelector('.hauntsync-online');
      const offlineSection = document.querySelector('.hauntsync-offline');
      const updateAuth = (user) => {
        if (!authSection) return;
        if (user) {
          authSection.innerHTML = '<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;"><div style="width:32px;height:32px;border-radius:50%;background:#444;display:flex;align-items:center;justify-content:center;font-size:16px;">👤</div><div><div style="color:#eee;font-size:13px;">'+panelEsc(user.user_metadata?.display_name || user.displayName || user.email || 'User')+'</div><div style="color:#666;font-size:11px;">'+panelEsc(user.email||'')+'</div></div></div>'
            +'<button class="btn-secondary" style="font-size:12px;" data-sd-click="supabase-sign-out">Sign Out</button>';
          if (navigator.onLine && onlineSection) onlineSection.style.display='block';
          if (offlineSection) offlineSection.style.display = navigator.onLine ? 'none' : 'block';
          window._loadCloudProjects();
        } else {
          authSection.innerHTML = '<p class="muted">Sign-in lives on the Account page (Supabase Auth). Firebase sign-in was removed — it is not configured on this site.</p>';
          if (onlineSection) onlineSection.style.display='none';
        }
      };
      if (window.ShowduinoSupabase) {
        window.ShowduinoSupabase.onAuthChanged(updateAuth);
        window.ShowduinoSupabase.getCurrentUser().then(updateAuth).catch(() => updateAuth(null));
      } else updateAuth(null);
    }
    if (panelName === 'settings') {
      setTimeout(() => {
        if (window._loadSettings) window._loadSettings();
        const input = document.getElementById('settings-showduino-target');
        const status = document.getElementById('settings-showduino-target-status');
        const target = window.ShowduinoDeploy?.getConfiguredTarget?.() || '';
        if (input) input.value = target;
        if (status && target) status.textContent = 'Saved target: ' + target;
      }, 0);
    }
  }

  /* ── Helpers ──────────────────────────────────────────────────── */
  _formatMs(ms) {
    const min = Math.floor(ms / 60000);
    const sec = Math.floor((ms % 60000) / 1000);
    return `${min}:${String(sec).padStart(2,'0')}`;
  }
}

window.PanelManager = PanelManager;

// Showduino Studio - Main Application
document.addEventListener('DOMContentLoaded', () => {
  // Global state
  const state = {
      connection: 'offline',
      project: null,
      scene: null,
      selection: null,
      transport: 'stopped', // stopped, playing, paused
      playhead: 0, // in milliseconds
      devices: [],
      logs: [],
      user: {
          hasShowduino: false,
          subscription: (localStorage.getItem('hauntsync_subscription') || 'free') // free | pro | enterprise
      },
      autosaveInterval: null,
      lastAutosave: null
  };

  // Initialize API client
  const api = new ShowduinoAPI();
  
  // Initialize Panel Manager
  const panelManager = new PanelManager(api, state, log);

  const workspace = document.querySelector('.workspace');
  const terminalOutput = document.querySelector('.terminal-output');
  const clockElement = document.querySelector('.clock');
  const playButton = document.getElementById('studio-preview-button') || document.querySelector('.transport-controls button:nth-child(1)');
  const stopButton = document.querySelector('.transport-controls button:nth-child(2)');

  let animationFrameId;

  let logFilter = 'ALL';

  // W002: escape untrusted text (project names, account names, file labels).
  function appEsc(value) {
      return String(value === undefined || value === null ? '' : value)
          .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function log(message, level = 'INFO') {
      const timestamp = new Date().toLocaleTimeString();
      const logEntry = document.createElement('div');
      logEntry.textContent = `[${timestamp}] [${level}] ${message}`;
      logEntry.dataset.level = level;
      logEntry.style.display = (logFilter === 'ALL' || logFilter === level) ? 'block' : 'none';
      terminalOutput.appendChild(logEntry);
      terminalOutput.scrollTop = terminalOutput.scrollHeight;
      
      // Store in state
      state.logs.push({ timestamp, level, message });
      if (state.logs.length > 500) {
          state.logs.shift();
      }
      refreshLogBadge();
  }

  // W005: project, deploy and P4-compatibility messages from the Studio modules
  // (studio-projects.js, studio-deploy.js, studio-sounds.js) call window.studioLog.
  // It was never defined, so those warnings only reached the browser console.
  window.studioLog = log;

  function refreshLogBadge() {
      const badge = document.getElementById('studio-log-counts');
      if (!badge) return;
      const warns = state.logs.filter((entry) => entry.level === 'WARN').length;
      const errs = state.logs.filter((entry) => entry.level === 'ERR').length;
      const parts = [];
      if (errs) parts.push(`${errs} ${errs === 1 ? 'error' : 'errors'}`);
      if (warns) parts.push(`${warns} ${warns === 1 ? 'warning' : 'warnings'}`);
      badge.textContent = parts.join(', ');
      badge.hidden = parts.length === 0;
  }
  
  // Terminal filter buttons
  document.querySelectorAll('.terminal-header .filters button').forEach(btn => {
      btn.addEventListener('click', () => {
          document.querySelectorAll('.terminal-header .filters button').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          logFilter = btn.textContent;
          
          // Update visibility
          document.querySelectorAll('.terminal-output div').forEach(entry => {
              const level = entry.dataset.level || 'INFO';
              entry.style.display = (logFilter === 'ALL' || logFilter === level) ? 'block' : 'none';
          });
      });
  });

  function updateClock() {
      clockElement.textContent = new Date().toLocaleTimeString();
  }

  function updateUIForTier() {
      // All creator panels are available while subscription billing is disabled.
      // Legacy free/pro localStorage values must not block working tools.
      if (!window.SHOWDUINO_CONFIG?.features?.subscriptions) {
          document.querySelectorAll('.sidebar-nav li').forEach((item) => {
              item.classList.remove('locked');
              item.removeAttribute('aria-disabled');
              item.title = '';
          });
          return;
      }
      const { subscription } = state.user;
      const sidebarItems = document.querySelectorAll('.sidebar-nav li');
      const permissions = {
          free: ['timeline-editor', 'playback', 'audio-manager', 'hauntsync', 'settings', 'help'],
          pro: ['connect', 'live-control', 'timeline-editor', 'playback', 'audio-manager', 'devices', 'diagnostics', 'hauntsync', 'settings', 'help'],
          enterprise: ['connect', 'live-control', 'timeline-editor', 'playback', 'audio-manager', 'devices', 'diagnostics', 'hauntsync', 'settings', 'help']
      };
      const allowedPanels = permissions[subscription] || permissions.free;
      sidebarItems.forEach(item => {
          const panelName = item.dataset.panel;
          if (panelName === 'introduction') return;
          if (allowedPanels.includes(panelName)) {
              item.classList.remove('locked');
              item.title = '';
          } else {
              item.classList.add('locked');
              item.title = 'This feature requires a different subscription tier.';
          }
      });
  }

  function updateHauntSyncPanel() {
      const { subscription } = state.user;
      const onlineContainer = document.querySelector('.hauntsync-online');
      const offlineContainer = document.querySelector('.hauntsync-offline');
      const isOnline = navigator.onLine;

      if (isOnline) {
          offlineContainer.style.display = 'none';
          onlineContainer.style.display = 'block';
          let content = '';
          switch(subscription) {
              case 'owner':
                  content = '<p>Your shows are being backed up to the cloud.</p>';
                  break;
              case 'creator':
                  content = '<p>You are using cloud-only projects. Export your .shdo files from here.</p>';
                  break;
              case 'pro':
                  content = '<p>Welcome to the HauntSync Pro dashboard. Manage your devices and shows.</p>';
                  break;
          }
          onlineContainer.innerHTML = content;
      } else {
          onlineContainer.style.display = 'none';
          offlineContainer.style.display = 'block';
      }
  }

  async function loadPanel(panelName) {
      const navItem = document.querySelector(`.sidebar-nav li[data-panel="${panelName}"]`);
      if (navItem && navItem.classList.contains('locked')) {
          log(`Access to ${panelName} is locked for your current subscription tier.`, 'WARN');
          return;
      }

      try {
          let html = '';
          if (panelName === 'connect') {
              html = await panelManager.connect();
          } else if (panelName === 'diagnostics') {
              html = await panelManager.diagnostics();
          } else if (panelName === 'introduction') {
              html = panelManager.introduction();
          } else if (panelName === 'live-control') {
              html = panelManager.liveControl();
          } else if (panelName === 'timeline-editor') {
              html = panelManager.timelineEditor();
          } else if (panelName === 'playback') {
              html = panelManager.playback();
          } else if (panelName === 'audio-manager') {
              html = panelManager.audioManager();
          } else if (panelName === 'devices') {
              html = panelManager.devices();
          } else if (panelName === 'hauntsync') {
              html = panelManager.hauntsync();
          } else if (panelName === 'settings') {
              html = panelManager.settings();
          } else if (panelName === 'help') {
              html = panelManager.help();
          }

          if (!html || !String(html).trim()) {
              throw new Error('This panel is unavailable in this Studio build.');
          }
          // W65: clear any owned Playback timecode interval before the panel
          // container is replaced, so reopening Playback cannot leak a timer.
          window._clearPlaybackInterval?.();
          workspace.innerHTML = html;
          // W02: run the per-panel DOM wiring that used to live in embedded
          // <script> blocks (which never executed under innerHTML).
          panelManager.bindPanel(panelName);
          log(`Loaded panel: ${panelName}`);

          // Initialize panel-specific functionality
          if (panelName === 'timeline-editor') {
              setTimeout(() => {
                  loadTimelineEditor();
                  initTimelineEditor();
              }, 100);
          }
          if (panelName === 'live-control') {
              setTimeout(() => initLiveControl(), 100);
          }
          if (panelName === 'audio-manager') {
              setTimeout(() => initAudioManager(), 100);
          }
          if (panelName === 'playback') {
              setTimeout(() => initPlayback(), 100);
          }
      } catch (error) {
          log(`Error loading panel ${panelName}: ${error.message}`, 'ERR');
          workspace.replaceChildren();
          const message = document.createElement('div');
          message.className = 'v4-rule warning';
          message.setAttribute('role', 'alert');
          message.textContent = `Couldn't open ${panelName}: ${error.message}`;
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.className = 'v4-btn';
          retry.textContent = 'Retry panel';
          retry.addEventListener('click', () => loadPanel(panelName));
          workspace.append(message, retry);
      }
  }

  let timelineEditor = null;
  let audioBrowser = null;
  let dmxEditor = null;
  let ledStudio = null;

  function initTimelineEditor() {
      if (!timelineEditor) {
          timelineEditor = new TimelineEditor(api, state, log);
          window.timelineEditor = timelineEditor;
      }
      if (!audioBrowser) {
          audioBrowser = new AudioBrowser(api, timelineEditor);
          window.audioBrowser = audioBrowser;
      }
      if (!dmxEditor) {
          dmxEditor = new DMXEditor(timelineEditor);
          window.dmxEditor = dmxEditor;
      }
      if (!ledStudio) {
          ledStudio = new LEDStudio(timelineEditor);
          window.ledStudio = ledStudio;
      }
      timelineEditor.init();
  }

  function loadTimelineEditor() {
      // This is now handled by TimelineEditor class
      // Legacy function kept for compatibility
  }

  function showClipInspector(clipData) {
      const inspector = document.querySelector('.inspector');
      if (!inspector) return;

      inspector.innerHTML = `
          <h3>Clip Inspector</h3>
          <div class="inspector-field">
              <label>ID:</label>
              <span>${appEsc(clipData.id)}</span>
          </div>
          <div class="inspector-field">
              <label>Label:</label>
              <input type="text" value="${appEsc(clipData.label || '')}" data-sd-change="clip-label" data-sd-arg="${appEsc(clipData.id)}">
          </div>
          <div class="inspector-field">
              <label>Start (ms):</label>
              <input type="number" value="${appEsc(clipData.startMs)}" data-sd-change="clip-start" data-sd-arg="${appEsc(clipData.id)}">
          </div>
          <div class="inspector-field">
              <label>Duration (ms):</label>
              <input type="number" value="${appEsc(clipData.durationMs)}" data-sd-change="clip-duration" data-sd-arg="${appEsc(clipData.id)}">
          </div>
          <div class="inspector-field">
              <label>Type:</label>
              <span>${appEsc(clipData.type)}</span>
          </div>
      `;
  }

  function makeDraggable(element) {
      let pos1 = 0, pos3 = 0;
      element.onmousedown = dragMouseDown;

      function dragMouseDown(e) {
          e = e || window.event;
          e.preventDefault();
          pos3 = e.clientX;
          document.onmouseup = closeDragElement;
          document.onmousemove = elementDrag;
      }

      function elementDrag(e) {
          e = e || window.event;
          e.preventDefault();
          pos1 = pos3 - e.clientX;
          pos3 = e.clientX;
          element.style.left = (element.offsetLeft - pos1) + "px";
      }

      function closeDragElement() {
          document.onmouseup = null;
          document.onmousemove = null;
      }
  }

  function updatePlayhead() {
      if (state.transport === 'playing') {
          state.playhead += 20; // Increment by 20ms
          const playheadElement = document.querySelector('.playhead');
          if (playheadElement) {
              playheadElement.style.left = `${state.playhead / 100}px`;
          }
          animationFrameId = requestAnimationFrame(updatePlayhead);
      }
  }

  function play() {
      if (state.transport !== 'playing') {
          state.transport = 'playing';
          log('Playback started');
          updatePlayhead();
      }
  }

  function stop() {
      if (state.transport !== 'stopped') {
          state.transport = 'stopped';
          state.playhead = 0;
          const playheadElement = document.querySelector('.playhead');
          if (playheadElement) {
              playheadElement.style.left = `0px`;
          }
          cancelAnimationFrame(animationFrameId);
          log('Playback stopped');
      }
  }

  // W33: panic() removed with its only caller. #studio-reset-preview-button
  // ("Reset the browser preview only") was its only wiring, and the button
  // is now handled solely by js/studio-creator-mode.js (stopPreview — no
  // hardware commands). There is no genuine hardware PANIC control in
  // studio.html; the header Preview actions use preview-panic instead
  // (js/studio-actions.js: editor stop + appStop).
  // Autosave system
  // W32: the interval follows the Settings panel (showduino_settings,
  // milliseconds); 0 disables. ShowduinoSettings lives in
  // js/studio-projects.js, which loads after app.js, so the stored setting
  // is read directly here and re-armed when settings are applied.
  // The 20 s timer is NOT deleted: it writes the timestamped autosave_
  // snapshots the Recovery panel lists — a different job from the canonical
  // autosave in studio-projects.js. Both now follow the same setting.
  function startAutosave() {
      if (state.autosaveInterval) return;

      const stored = (() => { try { return JSON.parse(localStorage.getItem('showduino_settings')) || {}; } catch (_) { return {}; } })();
      const ms = Number(stored.autosave);
      const intervalMs = Number.isFinite(ms) && ms > 0 ? ms : 20000;

      state.autosaveInterval = setInterval(() => {
          if (state.project) {
              autosave();
          }
      }, intervalMs);
      log('Autosave enabled');
  }

  function stopAutosave() {
      if (state.autosaveInterval) {
          clearInterval(state.autosaveInterval);
          state.autosaveInterval = null;
      }
  }

  // W32: re-arm the snapshot timer after a settings change.
  window._restartAppAutosave = () => { stopAutosave(); startAutosave(); };

  async function autosave() {
      if (!state.project) return;
      
      try {
          const snapshot = {
              ...state.project,
              project: {
                  ...state.project.project,
                  updatedAt: new Date().toISOString()
              },
              _autosave: true,
              _timestamp: Date.now()
          };
          
          // W13: prune BEFORE writing, so a quota-full browser can still
          // rotate snapshots. Keep the newest 19; this write is the 20th.
          const autosaveKeys = Object.keys(localStorage)
              .filter(k => k.startsWith('autosave_'))
              .sort()
              .reverse();
          autosaveKeys.slice(19).forEach(k => { try { localStorage.removeItem(k); } catch (_) {} });
          // Save to localStorage as backup
          const key = `autosave_${state.project.project.id}_${Date.now()}`;
          try {
              localStorage.setItem(key, JSON.stringify(snapshot));
          } catch (error) {
              log(`Autosave error: ${error.message}`, 'ERR');
              window.dispatchEvent(new CustomEvent('showduino:project-save-failed', {
                  detail: { error: String(error.message || error) }
              }));
              return;
          }
          
          
          state.lastAutosave = Date.now();
          // Only log autosave every 5 minutes to reduce noise
          if (!state.lastAutosaveLog || Date.now() - state.lastAutosaveLog > 300000) {
              log('Autosave completed', 'INFO');
              state.lastAutosaveLog = Date.now();
          }
      } catch (error) {
          log(`Autosave error: ${error.message}`, 'WARN');
      }
  }

  // Recovery system
  function getAutosaves() {
      const autosaveKeys = Object.keys(localStorage)
          .filter(k => k.startsWith('autosave_'))
          .map(key => {
              try {
                  const data = JSON.parse(localStorage.getItem(key));
                  return {
                      key,
                      timestamp: data._timestamp || 0,
                      projectName: data.project?.name || 'Unknown',
                      date: new Date(data._timestamp).toLocaleString()
                  };
              } catch (e) {
                  return null;
              }
          })
          .filter(item => item !== null)
          .sort((a, b) => b.timestamp - a.timestamp)
          .slice(0, 20);
      
      return autosaveKeys;
  }

  function restoreAutosave(key) {
      try {
          const data = JSON.parse(localStorage.getItem(key));
          delete data._autosave;
          delete data._timestamp;
          state.project = data;
          log(`Restored autosave: ${data.project?.name || 'Unknown'}`, 'INFO');
          
          // Reload timeline if active
          if (document.querySelector('.timeline-editor')) {
              loadTimelineEditor();
          }
          
          return true;
      } catch (error) {
          log(`Failed to restore autosave: ${error.message}`, 'ERR');
          return false;
      }
  }

  window.showRecovery = () => {
      const autosaves = getAutosaves();
      const recoveryHtml = `
          <div class="recovery-panel">
              <h2>Recovery - Autosave Snapshots</h2>
              <p>Restore from previous autosave snapshots:</p>
              <div class="autosave-list">
                  ${autosaves.length > 0 ? autosaves.map(autosave => `
                      <div class="autosave-item">
                          <div class="autosave-info">
                              <strong>${autosave.projectName}</strong>
                              <span class="autosave-date">${autosave.date}</span>
                          </div>
                          <button data-sd-click="restore-autosave" data-sd-arg="${appEsc(autosave.key)}">Restore</button>
                      </div>
                  `).join('') : '<p>No autosave snapshots found.</p>'}
              </div>
          </div>
      `;
      workspace.innerHTML = recoveryHtml;
  };

  window.restoreAutosave = (key) => {
      if (confirm('Restore this autosave? Current work will be replaced.')) {
          if (restoreAutosave(key)) {
              loadPanel('timeline-editor');
          }
      }
  };

  // Initialize panel-specific handlers
  function initLiveControl() {
      // LED controls
      window.setLEDLine = async (line) => {
          const colorEl = document.getElementById(`led${line}-color`);
          const briEl = document.getElementById(`led${line}-brightness`);
          if (colorEl && briEl) {
              const hex = colorEl.value;
              const r = parseInt(hex.substr(1, 2), 16);
              const g = parseInt(hex.substr(3, 2), 16);
              const b = parseInt(hex.substr(5, 2), 16);
              const brightness = parseInt(briEl.value);
              try {
                  await api.setLEDLine(line, r, g, b, brightness);
                  log(`LED Line ${line} set`, 'INFO');
              } catch (error) {
                  log(`Failed to set LED: ${error.message}`, 'ERR');
              }
          }
      };

      window.clearLEDLine = async (line) => {
          try {
              await api.clearLEDLine(line);
              log(`LED Line ${line} cleared`, 'INFO');
          } catch (error) {
              log(`Failed to clear LED: ${error.message}`, 'ERR');
          }
      };

      window.clearAllLEDs = async () => {
          try {
              await api.clearLEDLine(0);
              log('All LEDs cleared', 'INFO');
          } catch (error) {
              log(`Failed to clear all LEDs: ${error.message}`, 'ERR');
          }
      };
  }

  function initAudioManager() {
      const root = document.getElementById('studio-sounds-root');
      if (root && window.ShowduinoSounds) {
          window.ShowduinoSounds.render(root);
          return;
      }
      // Load audio files
      loadAudioFiles();
  }

  async function loadAudioFiles() {
      try {
          const files = await api.listAudioFiles();
          if (files && files.files) {
              const select = document.getElementById('audio-player-files');
              if (select) {
                  select.innerHTML = '<option value="">Select audio file...</option>';
                  files.files.forEach(file => {
                      const opt = document.createElement('option');
                      opt.value = file;
                      opt.textContent = file;
                      select.appendChild(opt);
                  });
              }
          }
      } catch (error) {
          log(`Failed to load audio files: ${error.message}`, 'WARN');
      }
  }
  
  // Audio player control functions
  window.playAudioPlayer = async () => {
      const select = document.getElementById('audio-player-files');
      if (select && select.value) {
          try {
              await api.playAudio(select.value);
              log(`Playing audio: ${select.value}`, 'INFO');
          } catch (error) {
              log(`Failed to play audio: ${error.message}`, 'ERR');
          }
      } else {
          log('Please select an audio file first', 'WARN');
      }
  };
  
  window.stopAudioPlayer = async () => {
      try {
          await api.stopAudio();
          log('Audio stopped', 'INFO');
      } catch (error) {
          log(`Failed to stop audio: ${error.message}`, 'ERR');
      }
  };
  
  window.pauseAudioPlayer = async () => {
      try {
          await api.pauseAudio();
          log('Audio paused', 'INFO');
      } catch (error) {
          log(`Failed to pause audio: ${error.message}`, 'ERR');
      }
  };
  
  window.resumeAudioPlayer = async () => {
      try {
          await api.resumeAudio();
          log('Audio resumed', 'INFO');
      } catch (error) {
          log(`Failed to resume audio: ${error.message}`, 'ERR');
      }
  };
  
  window.setAudioPlayerVolume = async (value) => {
      try {
          await api.setAudioVolume(parseInt(value));
          log(`Audio volume set to ${value}%`, 'INFO');
      } catch (error) {
          log(`Failed to set volume: ${error.message}`, 'ERR');
      }
  };
  
  window.refreshAudioLibrary = async () => {
      await loadAudioFiles();
      log('Audio library refreshed', 'INFO');
  };
  
  window.uploadAudio = async () => {
      const input = document.getElementById('audio-upload-input');
      if (input && input.files && input.files[0]) {
          try {
              await api.uploadAudioFile(input.files[0]);
              log(`Audio file uploaded: ${input.files[0].name}`, 'INFO');
              await loadAudioFiles();
              input.value = '';
          } catch (error) {
              log(`Failed to upload audio: ${error.message}`, 'ERR');
          }
      }
  };

  function initPlayback() {
      // Initialize playback panel
      updatePlaybackInfo();
  }

  // W51: removed — this injected a second Firebase auth section (sign-in
  // form + cloud list) into the HauntSync panel, duplicating js/panels.js.
  // Firebase Auth is retired (W04) and window.firebaseAuth was never defined,
  // so these paths were dead. Sign-in lives on the Account page (Supabase
  // Auth); the cloud project list is rendered by js/panels.js via
  // ShowduinoSupabase. window.loadCloudProject below is kept: it now loads
  // through window.loadProject ('cloud' -> Supabase).

  window.loadCloudProject = async (projectId) => {
      const success = await window.loadProject(projectId, 'cloud');
      if (success) {
          log(`Project loaded: ${state.project.project.name}`, 'INFO');
          // Reload timeline if active
          if (document.querySelector('.timeline-editor')) {
              if (window.timelineEditor) {
                  window.timelineEditor.init();
              }
          }
      } else {
          log('Failed to load project', 'ERR');
      }
  };

  function updatePlaybackInfo() {
      const timeEl = document.getElementById('playhead-time');
      const totalEl = document.getElementById('total-time');
      if (timeEl) {
          const minutes = Math.floor(state.playhead / 60000);
          const seconds = Math.floor((state.playhead % 60000) / 1000);
          const ms = state.playhead % 1000;
          timeEl.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
      }
  }

  // Update connection status
  async function updateConnectionStatus() {
      if (window.ShowduinoHardwareStatus) return window.ShowduinoHardwareStatus.refresh();
      // Use connection detector if available
      if (window.connectionDetector) {
          await window.connectionDetector.detectMode();
          const mode = window.connectionDetector.mode;
          
          if (window.connectionDetector.isAPMode()) {
              state.connection = 'ap';
          } else if (window.connectionDetector.isOffline()) {
              state.connection = 'offline';
          } else {
              state.connection = 'lan';
          }
          
          const statusEl = document.querySelector('.connection-status');
          if (statusEl) {
              if (mode === 'ap') {
                  statusEl.className = 'connection-status ap';
                  statusEl.textContent = 'AP MODE (OFFLINE)';
              } else if (mode === 'offline') {
                  statusEl.className = 'connection-status offline';
                  statusEl.textContent = 'OFFLINE';
              } else {
                  statusEl.className = 'connection-status lan';
                  statusEl.textContent = 'ONLINE';
              }
          }
          return;
      }
      
      // Fallback to API check
      try {
          const status = await api.getStatus();
          state.connection = status.wifi_connected ? 'lan' : 'ap';
          const statusEl = document.querySelector('.connection-status');
          if (statusEl) {
              statusEl.className = `connection-status ${state.connection}`;
              statusEl.textContent = state.connection.toUpperCase();
          }
      } catch (error) {
          state.connection = 'offline';
          const statusEl = document.querySelector('.connection-status');
          if (statusEl) {
              statusEl.className = 'connection-status offline';
              statusEl.textContent = 'OFFLINE';
          }
      }
  }

  if (playButton && playButton.id !== 'studio-preview-button') {
      playButton.addEventListener('click', play);
  }
  stopButton?.addEventListener('click', stop);

  document.querySelectorAll('.sidebar-nav li[data-panel]').forEach(item => {
      // List navigation works with keyboard, touch and mouse.
      item.setAttribute('role', 'button');
      item.setAttribute('tabindex', '0');
      item.addEventListener('click', () => {
          if (item.classList.contains('locked')) {
              log(`Access to ${item.dataset.panel} is locked for your current subscription tier.`, 'WARN');
              return;
          }
          document.querySelectorAll('.sidebar-nav li[data-panel]').forEach(i => {
              i.classList.remove('active');
              i.removeAttribute('aria-current');
          });
          item.classList.add('active');
          item.setAttribute('aria-current', 'page');
          loadPanel(item.dataset.panel);
      });
      item.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              item.click();
          }
      });
  });

  // Global window functions for panels
  window.loadPanel = loadPanel;
  window.appPlay = play;
  window.appStop = stop;
  window.appPause = () => {
      if (state.transport === 'playing') {
          state.transport = 'paused';
          cancelAnimationFrame(animationFrameId);
          log('Playback paused');
      }
  };
  window.api = api;
  window.state = state;
  
  // Timeline functions
  window.addTrack = (type, name) => {
      if (timelineEditor) {
          timelineEditor.addTrack(type, name);
          log(`Added ${type} track: ${name}`, 'INFO');
      }
  };
  
  window.openAudioBrowser = () => {
      if (audioBrowser) audioBrowser.open();
  };
  
  window.closeAudioBrowser = () => {
      if (audioBrowser) audioBrowser.close();
  };
  
  window.openDMXEditor = (clipId) => {
      if (dmxEditor) dmxEditor.open(clipId);
  };
  
  window.closeDMXEditor = () => {
      if (dmxEditor) dmxEditor.close();
  };
  
  window.openLEDStudio = (clipId) => {
      if (ledStudio) ledStudio.open(clipId);
  };
  
  window.closeLEDStudio = () => {
      if (ledStudio) ledStudio.close();
  };
  
  // WiFi connection helpers
  window.scanNetworks = async () => {
      log('Scanning WiFi networks...', 'NET');
      await loadPanel('connect');
  };
  
  window.connectToWiFi = async (ssid) => {
      const password = prompt(`Enter password for ${ssid}:`);
      if (password !== null) {
          try {
              await api.connectWiFi(ssid, password);
              log(`Connecting to ${ssid}...`, 'NET');
              setTimeout(() => updateConnectionStatus(), 3000);
          } catch (error) {
              log(`Failed to connect: ${error.message}`, 'ERR');
          }
      }
  };
  
  window.connectManual = async () => {
      const ssid = document.getElementById('manual-ssid')?.value;
      const password = document.getElementById('manual-password')?.value;
      if (ssid) {
          try {
              await api.connectWiFi(ssid, password);
              log(`Connecting to ${ssid}...`, 'NET');
              setTimeout(() => updateConnectionStatus(), 3000);
          } catch (error) {
              log(`Failed to connect: ${error.message}`, 'ERR');
          }
      }
  };
  
  window.checkDeviceStatus = async () => {
      try {
          const status = await api.getStatus();
          const display = document.getElementById('device-status-display');
          if (display) {
              display.innerHTML = `
                  <pre>${JSON.stringify(status, null, 2)}</pre>
              `;
          }
          log('Device status retrieved', 'NET');
      } catch (error) {
          log(`Failed to get status: ${error.message}`, 'ERR');
      }
  };
  
  // Toggle relay
  window.toggleRelay = async (out) => {
      try {
          const status = await api.getStatus();
          const currentState = status.relays?.[`out${out}`] || false;
          await api.setRelay(out, !currentState);
          const btn = document.getElementById(`relay${out}-btn`);
          if (btn) {
              btn.textContent = !currentState ? 'ON' : 'OFF';
          }
          log(`Relay OUT${out} ${!currentState ? 'ON' : 'OFF'}`, 'INFO');
      } catch (error) {
          log(`Failed to toggle relay: ${error.message}`, 'ERR');
      }
  };
  
  // Status LED helpers
  window.setStatusLED = async () => {
      const colorEl = document.getElementById('status-led-color');
      if (colorEl) {
          const hex = colorEl.value;
          const r = parseInt(hex.substr(1, 2), 16);
          const g = parseInt(hex.substr(3, 2), 16);
          const b = parseInt(hex.substr(5, 2), 16);
          try {
              await api.setStatusLED(r, g, b);
              log('Status LED color set', 'INFO');
          } catch (error) {
              log(`Failed to set status LED: ${error.message}`, 'ERR');
          }
      }
  };
  
  window.blinkStatusLED = async () => {
      const colorEl = document.getElementById('status-led-color');
      if (colorEl) {
          const hex = colorEl.value;
          const r = parseInt(hex.substr(1, 2), 16);
          const g = parseInt(hex.substr(3, 2), 16);
          const b = parseInt(hex.substr(5, 2), 16);
          try {
              await api.blinkStatusLED(r, g, b, 500);
              log('Status LED blinked', 'INFO');
          } catch (error) {
              log(`Failed to blink status LED: ${error.message}`, 'ERR');
          }
      }
  };
  
  window.statusLEDOff = async () => {
      try {
          await api.statusLEDOff();
          log('Status LED turned off', 'INFO');
      } catch (error) {
          log(`Failed to turn off status LED: ${error.message}`, 'ERR');
      }
  };
  
  // Audio helpers
  window.playAudio = async () => {
      const select = document.getElementById('audio-file-select');
      if (select && select.value) {
          try {
              await api.playAudio(select.value);
              log(`Playing audio: ${select.value}`, 'INFO');
          } catch (error) {
              log(`Failed to play audio: ${error.message}`, 'ERR');
          }
      }
  };
  
  window.stopAudio = async () => {
      try {
          await api.stopAudio();
          log('Audio stopped', 'INFO');
      } catch (error) {
          log(`Failed to stop audio: ${error.message}`, 'ERR');
      }
  };
  
  window.pauseAudio = async () => {
      try {
          await api.pauseAudio();
          log('Audio paused', 'INFO');
      } catch (error) {
          log(`Failed to pause audio: ${error.message}`, 'ERR');
      }
  };
  
  // Project save/load
  // W34: retired — Ctrl+S and all saves go through ShowduinoProjects (W36).
  // Kept as a delegating shim so old callers do not throw; remove once no
  // caller references window.saveProject.
  window.saveProject = async () => {
      if (window.ShowduinoProjects && ShowduinoProjects.saveCurrentProject) {
        return ShowduinoProjects.saveCurrentProject({ silent: true });
      }
      return null;
  };

  // Load project from cloud or local
  // W36/W51: the cloud path is Supabase (Firebase retired, W04); local reads
  // the canonical showduino_project_<id> key (W09/W13), never the retired
  // project_<id> family.
  window.loadProject = async (projectId, source = 'auto') => {
      // source: 'auto', 'cloud', 'local', 'sd'
      const loadLocal = () => {
          try {
              const raw = localStorage.getItem(`showduino_project_${projectId}`);
              if (!raw) return false;
              state.project = JSON.parse(raw);
              return true;
          } catch (_) { return false; }
      };
      const loadCloud = async () => {
          if (!window.ShowduinoSupabase?.enabled()) return false;
          try {
              const cloudProject = await window.ShowduinoSupabase.loadProject(projectId);
              if (!cloudProject) return false;
              state.project = cloudProject;
              return true;
          } catch (_) { return false; }
      };
      const loadSd = async () => {
          try {
              const sdProject = await api.loadProject(projectId + '.shdo');
              if (!sdProject) return false;
              state.project = sdProject;
              return true;
          } catch (error) {
              log(`SD load failed: ${error.message}`, 'WARN');
              return false;
          }
      };
      if (source === 'auto') {
          if (await loadCloud()) { log(`Project loaded from cloud: ${state.project.project.name}`, 'INFO'); return true; }
          if (loadLocal()) { log(`Project loaded from local storage: ${state.project.project.name}`, 'INFO'); return true; }
          if (await loadSd()) { log(`Project loaded from SD: ${state.project.project.name}`, 'INFO'); return true; }
          return false;
      } else if (source === 'cloud') {
          return loadCloud();
      } else if (source === 'local') {
          return loadLocal();
      } else if (source === 'sd') {
          return loadSd();
      }
      return false;
  };

  // Save button handler
  document.querySelector('.save-icon')?.addEventListener('click', window.saveProject);
  
  // Export diagnostics
  window.exportDiagnostics = async () => {
      try {
          const status = await api.getStatus();
          const report = {
              timestamp: new Date().toISOString(),
              diagnostics: status
          };
          const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `diagnostics_${Date.now()}.json`;
          a.click();
          URL.revokeObjectURL(url);
          log('Diagnostics report exported', 'INFO');
      } catch (error) {
          log(`Failed to export diagnostics: ${error.message}`, 'ERR');
      }
  };

  // Terminal toggle function
  window.toggleTerminal = () => {
      const dock = document.querySelector('.bottom-dock');
      if (!dock) return;
      dock.classList.toggle('collapsed');
      const collapsed = dock.classList.contains('collapsed');
      const chevron = document.querySelector('.toggle-terminal');
      if (chevron) chevron.textContent = collapsed ? '↑' : '↓';
      const toggle = document.querySelector('.studio-log-toggle');
      if (toggle) toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  };

  // Clip inspector update functions
  window.updateClipLabel = (clipId, value) => {
      if (state.project && state.project.clips) {
          const clip = state.project.clips.find(c => c.id === clipId);
          if (clip) {
              clip.label = value;
              const clipEl = document.querySelector(`[data-clip-id="${clipId}"]`);
              if (clipEl) {
                  clipEl.textContent = value || clip.type;
              }
              autosave();
              log(`Updated clip label: ${value}`, 'INFO');
          }
      }
  };

  window.updateClipStart = (clipId, value) => {
      if (state.project && state.project.clips) {
          const clip = state.project.clips.find(c => c.id === clipId);
          if (clip) {
              clip.startMs = value;
              const clipEl = document.querySelector(`[data-clip-id="${clipId}"]`);
              if (clipEl) {
                  clipEl.style.left = `${value / 10}px`;
              }
              autosave();
              log(`Updated clip start: ${value}ms`, 'INFO');
          }
      }
  };

  window.updateClipDuration = (clipId, value) => {
      if (state.project && state.project.clips) {
          const clip = state.project.clips.find(c => c.id === clipId);
          if (clip) {
              clip.durationMs = value;
              const clipEl = document.querySelector(`[data-clip-id="${clipId}"]`);
              if (clipEl) {
                  clipEl.style.width = `${value / 10}px`;
              }
              autosave();
              log(`Updated clip duration: ${value}ms`, 'INFO');
          }
      }
  };

  // Initial setup
  updateUIForTier();
  loadPanel('introduction');
  setInterval(updateClock, 1000);
  setInterval(updateConnectionStatus, 5000);
  startAutosave();
  
  log('Showduino Studio initialized');
  log(`User tier set to: ${state.user.subscription.toUpperCase()}`);
  
  // Sync subscription from localStorage if changed
  setInterval(() => {
      const currentSub = localStorage.getItem('hauntsync_subscription') || 'free';
      if (state.user.subscription !== currentSub) {
          state.user.subscription = currentSub;
          updateUIForTier();
          log(`Subscription updated to: ${currentSub.toUpperCase()}`);
      }
  }, 1000);
  
  // Initial connection check
  updateConnectionStatus();
});

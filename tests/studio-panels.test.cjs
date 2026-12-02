const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

// Load the real base manager and v4 registrations in Studio script order.
const context = vm.createContext({
  console,
  document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, getElementById() { return null; } },
  localStorage: { getItem() { return null; } },
  setTimeout() {}, clearInterval() {}, setInterval() { return 0; },
});
context.window = context;
context.addEventListener = () => {};
for (const path of ['js/panels.js', 'js/studio-v4.js']) {
  vm.runInContext(fs.readFileSync(path, 'utf8'), context, { filename: path });
}
const state = { user: { subscription: 'free' }, logs: [], devices: [] };
context.state = state;
context.panelManager = new context.PanelManager({}, state, () => {});
const messages = [];
context.log = (message, level) => messages.push({ message, level });
context.workspace = {
  innerHTML: '',
  replaceChildren() { this.innerHTML = ''; },
  append() { throw Error(messages.at(-1).message); },
};
context.document.createElement = () => ({ setAttribute() {}, addEventListener() {} });

// Exercise the production loader, including its sync/async dispatch and error path.
const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('  async function loadPanel(panelName) {');
const end = app.indexOf('\n  let timelineEditor = null;', start);
assert.ok(start >= 0 && end > start);
vm.runInContext(app.slice(start, end), context, { filename: 'app.js:loadPanel' });

(async () => {
  const studio = fs.readFileSync('studio.html', 'utf8');
  const panels = [...new Set([...studio.matchAll(/<li\b[^>]*data-panel="([^"]+)"/g)].map(m => m[1]))];
  assert.ok(panels.includes('help'));
  for (const panel of panels) {
    await context.loadPanel(panel);
    assert.match(context.workspace.innerHTML, /<div\b/, `${panel} should render HTML`);
    assert.equal(messages.at(-1).message, `Loaded panel: ${panel}`);
    // W02: no panel may ship an embedded <script> block — innerHTML never runs it.
    assert.doesNotMatch(context.workspace.innerHTML, /<script\b/, `${panel} must not contain an embedded <script> block`);
  }
  // W02: every panel function must exist at load time, before any panel opens.
  for (const name of ['_scanWifi', '_connectWifi', '_setLEDLine', '_clearLEDLine', '_setRelay', '_updateBPM', '_seekTo', '_clearPlaybackInterval', '_refreshDevices', '_loadCloudProjects', '_hsSignIn', '_hsSignUp', '_saveSettings', '_testShowduinoTarget', '_clearLogs', '_clearAutosave', '_clearAllData']) {
    assert.equal(typeof context.window[name], 'function', `window.${name} must be a function after panels.js loads`);
  }
  // W02 (report's named assertion): Save Settings must be callable after loadPanel().
  await context.loadPanel('settings');
  assert.equal(typeof context.window._saveSettings, 'function', 'window._saveSettings must be a function after loadPanel("settings")');
  // Repeat after switching away: registration must stay callable.
  await context.loadPanel('help');
  assert.match(context.workspace.innerHTML, /STUDIO QUICK GUIDE/);
  assert.match(context.workspace.innerHTML, /<code>\.shdo<\/code>/);
  assert.match(context.workspace.innerHTML, /Emergency/);
  assert.ok(!messages.some(entry => entry.level === 'ERR'));
  console.log(`Studio panels: Help and all ${panels.length} sidebar render paths passed.`);
})().catch(error => { console.error(error); process.exitCode = 1; });


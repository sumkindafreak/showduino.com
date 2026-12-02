// W03: reopening the Timeline must not stack global key handlers or autosave
// timers. Counts document.addEventListener('keydown') registrations and
// setInterval calls across repeated init() calls.
// Run: node tests/w03-timeline-reopen.test.cjs
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const timelineSrc = fs.readFileSync('js/timeline.js', 'utf8');
const fxDawSrc = fs.readFileSync('js/timeline-fx-daw.js', 'utf8');
const mixerSrc = fs.readFileSync('js/timeline-mixer.js', 'utf8');

// Static guards: exactly one document keydown registration point remains,
// in timeline.js; the other two files must not register their own.
assert.equal((timelineSrc.match(/document\.addEventListener\('keydown'/g) || []).length, 1,
  'timeline.js must install exactly one document keydown listener');
assert.equal((fxDawSrc.match(/document\.addEventListener\('keydown'/g) || []).length, 0,
  'timeline-fx-daw.js must not add its own document keydown listener');
assert.equal((mixerSrc.match(/document\.addEventListener\('keydown'/g) || []).length, 0,
  'timeline-mixer.js must not add its own document keydown listener');
assert.match(fxDawSrc, /window\.__timelineFxDawKeys =/, 'fx-daw must register its handler with the dispatcher');
assert.match(mixerSrc, /window\.__timelineMixerKeys =/, 'mixer must register its handler with the dispatcher');
assert.match(timelineSrc, /this\._globalKeysBound/, 'timeline must guard key binding with a flag');
assert.match(timelineSrc, /clearInterval\(this\._autosaveIntervalId\)/, 'timeline must clear the previous autosave interval on re-init');

// Behavioural check in a vm: init() three times, then count listeners/timers.
// NOTE (W32): the Timeline's own 30 s autosave timer was retired — the single
// settings-driven timer lives in ShowduinoSettings (js/studio-projects.js).
// _startAutosave() now only clears a previous interval, so the correct
// outcome here is ZERO intervals (stacking is impossible: no timer is created).
let keydownListeners = 0;
let intervals = [];
let clearedIntervals = [];
const context = vm.createContext({
  console,
  document: {
    addEventListener(type) { if (type === 'keydown') keydownListeners += 1; },
    removeEventListener(type) { if (type === 'keydown') keydownListeners -= 1; },
    querySelector() { return { innerHTML: '', style: {}, appendChild() {}, classList: { add() {} } }; },
    createElement() { return { style: {}, classList: { add() {} }, appendChild() {}, setAttribute() {}, addEventListener() {} }; },
    body: { contains() { return true; } },
  },
  window: {},
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  setInterval(fn) { const id = intervals.length + 1; intervals.push(id); return id; },
  clearInterval(id) { clearedIntervals.push(id); intervals = intervals.filter((x) => x !== id); },
  setTimeout(fn) { return 0; },
});
context.window = context;
context.SHDOModel = { validate: () => true, createProject: () => ({ project: { id: 'x', name: 't' }, tracks: [], clips: [] }), migrate: (p) => p };
vm.runInContext(timelineSrc, context, { filename: 'js/timeline.js' });
const editor = new context.TimelineEditor({}, { project: null }, () => {});
editor._render = () => {};
editor.init();
editor.init();
editor.init();
assert.equal(keydownListeners, 1, `exactly one keydown listener after 3 inits (got ${keydownListeners})`);
assert.equal(intervals.length, 0, `no autosave interval after 3 inits — the 30 s Timeline timer was retired under W32 (got ${intervals.length})`);
assert.equal(clearedIntervals.length, 0, 'no interval to clear across 3 inits (timer retired under W32)');
console.log('W03 timeline reopen: one keydown listener after 3 inits; no autosave interval (timer retired under W32).');

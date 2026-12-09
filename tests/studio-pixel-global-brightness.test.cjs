const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const { webcrypto } = require('crypto');

// AUD-M33: pixel global brightness is persistent (NVS key `bri`), it
// multiplies every segment, and Studio never showed it — so a previous
// show's dimming silently carried into the next one. Studio now
// surfaces the live value on every pixel output (P4 from /api/lighting
// showPixelsBrightness, Audio Node from /api/system
// audioNode.pixel.brightness, C3 nodes from /api/lighting
// pixelNodes[].brightness — the keepalive STATUS now carries B<0-255>;
// firmware: PixelProtocol.cpp, PixelNodeLink.cpp/h) and warns at
// authoring (validatePixelClip) and once per output at deploy when it
// is below full. api.js gains resetPixelGlobalBrightness(); the wire
// path already exists (PIXEL:BRIGHTNESS:255 for the P4 line,
// PIXEL:NODE:<id>:BRIGHTNESS:255 for a node line).

global.window = global;
global.crypto = webcrypto;
global.location = { protocol: 'http:', origin: 'http://192.168.4.1' };
global.document = {
  addEventListener() {},
  querySelector() { return null; },
  getElementById() { return null; },
  createElement() { return {}; },
  body: { appendChild() {} }
};
global.alert = () => {};
global.fetch = async () => { throw new Error('network not used by compiler test'); };
global.CustomEvent = class CustomEvent {
  constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
};
global.setTimeout = setTimeout;
global.clearTimeout = clearTimeout;

function load(path) {
  vm.runInThisContext(fs.readFileSync(path, 'utf8'), { filename: path });
}

load('js/showduino-pixel-authoring.js');
load('js/shdo_model.js');
load('js/studio-package.js');
load('js/studio-deploy.js');

// Live data: P4 dimmed to 128/255, Audio Node pixels to 200/255, the
// C3 node to 64/255. Shapes mirror /api/lighting + /api/system.
ShowduinoPixelAuthoring.ingestLivePayloads([
  {
    showPixelsReady: true, showPixelsMax: 1024, showPixelsConfiguredCount: 10,
    showPixelsBrightness: 128, showPixelPin: 23,
    pixelNodes: [{ id: 'LED-01', name: 'LED-01', online: true, initialised: true, pixelCount: 30, maxPixels: 512, segments: 0, state: 'ONLINE', brightness: 64 }]
  },
  {
    role: 'stage', p4Online: true,
    audioNode: { online: true, pixelCapable: true, pixel: { ready: true, configured: 10, count: 10, max: 512, pin: 22, brightness: 200 } }
  }
]);

const outputs = ShowduinoPixelAuthoring.listPixelOutputs();
const byId = {};
outputs.forEach((o) => { byId[o.logicalId] = o; });
assert.strictEqual(byId.p4?.globalBrightness, 128, 'P4 output shows its live global brightness');
assert.strictEqual(byId['audio-node']?.globalBrightness, 200, 'Audio Node pixel output shows its live global brightness');
assert.strictEqual(byId['LED-01']?.globalBrightness, 64, 'C3 node output shows its live global brightness');

// Authoring warning: a clip on the dimmed P4 line warns.
const clipCheck = ShowduinoPixelAuthoring.validatePixelClip(
  { name: 'Wash', params: { startPixel: 0, length: 10, effect: 'SOLID' }, routing: { nodeId: 'p4' } }, false);
assert.ok(clipCheck.warnings.some((w) => w.code === 'GLOBAL_BRIGHTNESS' && /128\/255/.test(w.message) && /about 50%/.test(w.message)),
  `validatePixelClip warns about the dimming: ${JSON.stringify(clipCheck.warnings)}`);

// Deploy warning: once per output, even with two clips on it.
function pixelShow() {
  return {
    schema: 'showduino-production-v2',
    devices: [{ id: 'p4-line', type: 'pixel', binding: { route: 'p4-show-pixels', pixelStart: 0, pixelCount: 100 } }],
    clips: [
      { id: 'a', name: 'Wash', type: 'pixel', targetDeviceId: 'p4-line', startMs: 0, durationMs: 5000, enabled: true, params: { effect: 'SOLID', startPixel: 0, length: 10, r: 255, g: 0, b: 0 } },
      { id: 'b', name: 'Wash 2', type: 'pixel', targetDeviceId: 'p4-line', startMs: 6000, durationMs: 5000, enabled: true, params: { effect: 'SOLID', startPixel: 0, length: 10, r: 0, g: 255, b: 0 } }
    ]
  };
}
const plan = ShowduinoDeploy.compileShdoForStage(pixelShow());
assert.ok(plan.ok, `dimmed show still compiles: ${plan.errors.join('; ')}`);
const dimWarnings = plan.warnings.filter((w) => /global brightness of 128\/255/.test(w));
assert.strictEqual(dimWarnings.length, 1, `deploy warns exactly once per dimmed output: ${plan.warnings.join(' | ')}`);
assert.ok(/about 50%/.test(dimWarnings[0]) && /PIXEL:BRIGHTNESS:255/.test(dimWarnings[0]), 'deploy warning names the reset command');

// Offline (no live data): no dimming warnings.
ShowduinoPixelAuthoring.resetLiveSnapshot();
const offlinePlan = ShowduinoDeploy.compileShdoForStage(pixelShow());
assert.ok(!offlinePlan.warnings.some((w) => /global brightness/.test(w)), 'offline deploy stays quiet about brightness');

console.log('AUD-M33: live global brightness is shown per output and warns at authoring + deploy when below full.');

// api.js reset: posts the right command for the P4 line and for a node.
const calls = [];
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  AbortController,
  fetch: async (url, opts = {}) => {
    calls.push({ url, body: opts.body || null });
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  },
  window: {
    location: { hostname: '192.168.4.1' },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  },
  FormData: class FormData { append() {} }
};
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync('js/api.js', 'utf8'), sandbox);
const API = sandbox.window.ShowduinoAPI;
const api = new API('http://192.168.4.1');

(async () => {
  await api.resetPixelGlobalBrightness('p4');
  assert.strictEqual(JSON.parse(calls.at(-1).body).cmd, 'PIXEL:BRIGHTNESS:255', 'P4 reset posts PIXEL:BRIGHTNESS:255');
  await api.resetPixelGlobalBrightness('LED-01');
  assert.strictEqual(JSON.parse(calls.at(-1).body).cmd, 'PIXEL:NODE:LED-01:BRIGHTNESS:255', 'node reset posts PIXEL:NODE:LED-01:BRIGHTNESS:255');
  await assert.rejects(() => api.resetPixelGlobalBrightness('LED-01;DROP'), /Invalid pixel node id/, 'a hostile node id is refused');
  console.log('AUD-M33: resetPixelGlobalBrightness posts the right command for the P4 line and for a node.');
})().catch((err) => { console.error(err); process.exit(1); });

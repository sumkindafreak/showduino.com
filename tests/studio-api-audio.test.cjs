const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// AUD-M03: the website API client used to call /audio/list, /audio/play and
// /audio/upload, which no firmware serves (docs/STUDIO_AUDIO_INTEGRATION.md
// §3 A1). It now uses the routes that do exist — GET /api/system (P4 system
// JSON, proxied by the S3, carrying audioNode.inventory) plus POST
// /api/command with AUDIO:NODE:* commands — the same pair the S3 Studio
// (web/studio-v4-overlay/js/api.js) already uses. There is still no upload
// route, so uploadAudioFile() must fail honestly instead of 404ing.

const calls = [];
let revision = 0;
let page = 0;
const pages = [['scream.wav'], ['effects/boom.wav']];

const systemJson = () => ({
  p4Online: true,
  audioNode: {
    online: true,
    inventoryRevision: revision,
    inventoryPageSize: 1,
    inventoryTotal: 2,
    inventoryPage: page,
    inventory: pages[page] || []
  }
});

const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  AbortController,
  fetch: async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body || null });
    if (url.endsWith('/api/system')) {
      return { ok: true, status: 200, json: async () => systemJson() };
    }
    if (url.endsWith('/api/command')) {
      const parsed = JSON.parse(opts.body);
      const match = /^AUDIO:NODE:INVENTORY:(\d+)$/.exec(parsed.cmd || '');
      if (match) {
        page = Number(match[1]);
        revision += 1;
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    throw new Error('unexpected fetch: ' + url);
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
assert.equal(typeof API, 'function', 'ShowduinoAPI is exposed on window');

(async () => {
  const api = new API('http://192.168.4.1');

  const listed = await api.listAudioFiles();
  assert.equal(JSON.stringify(listed.files), JSON.stringify(['scream.wav', 'effects/boom.wav']));
  assert.equal(listed.source, 'audio-node');
  assert.ok(calls.some((c) => c.url.endsWith('/api/system')), 'inventory read uses /api/system');
  assert.ok(calls.some((c) => c.body && c.body.includes('AUDIO:NODE:INVENTORY:0')), 'page 0 requested via /api/command');
  assert.ok(calls.some((c) => c.body && c.body.includes('AUDIO:NODE:INVENTORY:1')), 'page 1 requested via /api/command');
  assert.ok(!calls.some((c) => /\/audio\/(list|play|upload)/.test(c.url)), 'no request to the non-existent /audio/* routes');

  calls.length = 0;
  await api.playAudio('scream.wav');
  const play = calls.find((c) => c.url.endsWith('/api/command'));
  assert.ok(play, 'playAudio posts to /api/command');
  assert.equal(JSON.parse(play.body).cmd, 'AUDIO:NODE:PLAY:scream.wav');
  assert.ok(JSON.parse(play.body).requestId, 'playAudio sends a requestId');

  calls.length = 0;
  await api.stopAudio();
  assert.equal(JSON.parse(calls[0].body).cmd, 'AUDIO:NODE:STOP');
  await api.setAudioVolume(42);
  assert.equal(JSON.parse(calls[1].body).cmd, 'AUDIO:NODE:VOLUME:42');

  await assert.rejects(
    () => api.uploadAudioFile({ name: 'x.wav' }),
    /no audio upload route/i,
    'upload fails honestly instead of 404ing against a route that does not exist'
  );
  assert.ok(!calls.some((c) => /\/audio\/upload/.test(c.url)), 'upload makes no /audio/upload request');

  const mock = new API('http://192.168.4.1');
  mock.setMockMode(true);
  assert.equal(JSON.stringify(await mock.listAudioFiles()), JSON.stringify({ files: [], source: 'mock' }));

  console.log('AUD-M03: website API client lists/plays Audio Node files via /api/system + /api/command; upload fails honestly.');
})().catch((err) => { console.error(err); process.exit(1); });

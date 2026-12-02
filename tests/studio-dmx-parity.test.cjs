/* W67: DMX inspector <-> editor parity. The inspector must write the keys the
 * DMX consumer reads. Run: node tests/studio-dmx-parity.test.cjs
 * (Static text-level check: the inspector and DMX modules are browser
 * scripts; this test asserts their key usage agrees.)
 *
 * ADAPTED at apply time: the patch as authored asserted the deploy side
 * (js/studio-deploy.js) reads params.channels or dmxChannel/dmxValue, but on
 * the live branch deploy parks DMX out of scope ("DMX remains parked/out of
 * scope") and reads neither. The live DMX consumer is js/dmx_editor.js,
 * which reads clip.params.channels — so this test asserts the inspector and
 * the editor agree on p.channels, and reports the deploy-parked status
 * without failing on it. If deploy ever un-parks DMX, extend this test to
 * assert its key shape too. */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const inspector = readFileSync(path.join(root, 'js', 'timeline-professional-inspector.js'), 'utf8');
const editor = readFileSync(path.join(root, 'js', 'dmx_editor.js'), 'utf8');
const deploy = readFileSync(path.join(root, 'js', 'studio-deploy.js'), 'utf8');

// Inspector must write channel values into p.channels (the shape it renders).
assert.match(inspector, /p\.channels\[channel\]\s*=/, 'Inspector does not write p.channels[channel]');
assert.doesNotMatch(inspector, /bindNumber\(`dmx-ch-\$\{channel\}`, channel,/, 'Inspector still binds DMX channels to numeric params keys p[1]..p[8]');
// The DMX editor (the live consumer) must read the same shape.
assert.match(editor, /params\.channels/, 'DMX editor does not read params.channels');
// Deploy parks DMX out of scope on the live branch — report, do not fail.
const deployParked = /DMX remains parked\/out of scope/.test(deploy);
const deployReadsChannels = /params\.channels|p\.channels|\.channels\[/.test(deploy);
console.log(`dmx_editor reads params.channels: ${/params\.channels/.test(editor)}; deploy reads channels: ${deployReadsChannels}; deploy DMX parked/out of scope: ${deployParked}`);
console.log('PASS: DMX inspector/editor key parity holds (see log above; deploy DMX is parked).');
